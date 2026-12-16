'use strict';

TABS.gps = {};

// The SBAS dropdown entries by option value, as locale message keys. "None" (value 5) exists from API 1.55.1; older firmware rejects it.
TABS.gps.sbasModes = function (apiVersion) {
    const modes = ['gpsSbasAutoDetect', 'gpsSbasEuropeanEGNOS', 'gpsSbasNorthAmericanWAAS', 'gpsSbasJapaneseMSAS', 'gpsSbasIndianGAGAN'];
    if (semver.gte(apiVersion, API_VERSION_GPS_PARITY)) {
        modes.push('gpsSbasNone');
    }
    return modes;
};

// More than 16 SV info entries means chn is a u-blox gnssId and 255 marks an unused entry;
// with 16 or fewer entries chn is a receiver channel or an index, so no constellation is shown.
TABS.gps.satelliteRows = function (gps, isNmea) {
    const GNSS_NAMES = ['GPS', 'SBAS', 'Galileo', 'BeiDou', 'IMES', 'QZSS', 'GLONASS'];
    // u-blox qualityInd: 0 no signal, 1 searching, 2 acquired, 3 unusable, 4 code locked, 5-7 code and carrier locked
    const QUALITY_KEYS = [null, 'gpsQualitySearching', 'gpsQualityAcquired', 'gpsQualityUnusable',
        'gpsQualityLocked', 'gpsQualityFullyLocked', 'gpsQualityFullyLocked', 'gpsQualityFullyLocked'];
    const count = gps.chn.length;
    const hasGnss = count > 16;
    const rows = [];

    for (let i = 0; i < count; i++) {
        if (hasGnss && gps.chn[i] === 255) {
            continue;
        }
        rows.push({
            // NMEA: the board stores GPS (GP talker) satellites only; u-blox with 16 or fewer entries has no constellation
            gnss: hasGnss ? (GNSS_NAMES[gps.chn[i]] || '?') : (isNmea ? 'GPS' : '-'),
            id: gps.svid[i],
            qualityKey: isNmea ? null : QUALITY_KEYS[gps.quality[i] & 0x07],
            cno: gps.cno[i]
        });
    }
    return rows;
};
// The board keeps the declination in tenths of a degree (-1.1 degrees is -11 in the CLI): the field rounds to one decimal.
TABS.gps.declinationTenths = function (degrees) {
    return isFinite(degrees) ? Math.sign(degrees) * Math.round(Math.abs(degrees) * 10) : NaN;
};
// Value sent on Save: rounded to one decimal and held to +-180 degrees; an empty or invalid field keeps the current value.
TABS.gps.declinationForSave = function (degrees, current) {
    const tenths = TABS.gps.declinationTenths(degrees);
    if (!isFinite(tenths)) {
        return current;
    }
    return Math.max(-1800, Math.min(1800, tenths)) / 10;
};
TABS.gps.initialize = function (callback) {
    var self = this;

    if (GUI.active_tab !== 'gps') {
        GUI.active_tab = 'gps';
    }

    function load_html() {
        $('#content').load("./tabs/gps.html", process_html);
    }

    function load_feature_config() {
        MSP.send_message(MSPCodes.MSP_FEATURE_CONFIG, false, false, load_compass_config);
    }

    function load_compass_config() {
        MSP.send_message(MSPCodes.MSP_COMPASS_CONFIG, false, false, load_gps_config);
    }

    function load_gps_config() {
        MSP.send_message(MSPCodes.MSP_GPS_CONFIG, false, false, load_html);
    }

    MSP.send_message(MSPCodes.MSP_STATUS, false, false, load_feature_config);

    // provider the FC booted with; NMEA sends no per-satellite quality
    var receiverIsNmea = false;

    function set_online(){
        $('#connect').hide();
        $('#waiting').show();
        $('#loadmap').hide();
    }
    
    function set_offline(){
        $('#connect').show();
        $('#waiting').hide();
        $('#loadmap').hide();
    }
    
    function setup_settings() {
        const GPS_PROVIDER_NMEA = 0;
        const GPS_PROVIDER_UBLOX = 1;
        // provider the FC booted with; selects the satellite row layout, and firmware below the GPS parity API keeps UBX-only output until the receiver loses power
        const savedProvider = GPS_CONFIG.provider;
        receiverIsNmea = savedProvider === GPS_PROVIDER_NMEA;

        function needsPowerCycle() {
            const legacyFirmware = !semver.gte(CONFIG.apiVersion, API_VERSION_GPS_PARITY);
            return legacyFirmware && savedProvider === GPS_PROVIDER_UBLOX && GPS_CONFIG.provider === GPS_PROVIDER_NMEA;
        }

        function checkUpdateGpsControls() {
            $('.tab-gps .gpsSettings').toggle(FEATURE_CONFIG.features.isEnabled('GPS'));
        }

        var features_e = $('.tab-gps .features');
        FEATURE_CONFIG.features.generateElements(features_e);

        $('input.feature', features_e).change(function () {
            FEATURE_CONFIG.features.updateData($(this));
            updateTabList(FEATURE_CONFIG.features);
            checkUpdateGpsControls();
        });

        // generate GPS
        var gpsProtocols = [
            'NMEA',
            'UBLOX'
        ];

        var gpsBaudRates = [
            '115200',
            '57600',
            '38400',
            '19200',
            '9600'
        ];

        var gpsSbas = TABS.gps.sbasModes(CONFIG.apiVersion);

        var gps_protocol_e = $('.tab-gps select.gps_protocol');
        for (var i = 0; i < gpsProtocols.length; i++) {
            gps_protocol_e.append('<option value="' + i + '">' + gpsProtocols[i] + '</option>');
        }

        // u-blox only: Galileo, SBAS and the ground assistance type configure the receiver over UBX
        function updateProviderControls() {
            const isUblox = GPS_CONFIG.provider === GPS_PROVIDER_UBLOX;
            const hasExtension = semver.gte(CONFIG.apiVersion, API_VERSION_GPS_PARITY);
            $('.tab-gps .select.gps_ublox_use_galileo').toggle(isUblox && hasExtension);
            $('.tab-gps .gps_power_cycle').toggle(!hasExtension);
            $('.tab-gps .gps_ubx_sbas').closest('.line').toggle(isUblox);
        }

        gps_protocol_e.change(function () {
            GPS_CONFIG.provider = parseInt($(this).val());
            // defaults for the selected protocol, visible before Save; the user can change them
            if (GPS_CONFIG.provider === GPS_PROVIDER_NMEA) {
                // an NMEA receiver keeps its own rate: let the board search for it
                $('.tab-gps input[name="gps_auto_baud"]').prop('checked', true).change(); // change() redraws the switch
            } else {
                // a u-blox receiver is found and configured by the board
                $('.tab-gps input[name="gps_auto_baud"]').prop('checked', false).change();
                $('.tab-gps input[name="gps_auto_config"]').prop('checked', true).change();
            }
            updateProviderControls();
        });

        gps_protocol_e.val(GPS_CONFIG.provider);

        $('input[name="gps_auto_baud"]').prop('checked', GPS_CONFIG.auto_baud === 1);
        $('input[name="gps_auto_config"]').prop('checked', GPS_CONFIG.auto_config === 1);
        $('.select.gps_auto_baud').show();
        $('.select.gps_auto_config').show();
        if (semver.gte(CONFIG.apiVersion, API_VERSION_GPS_PARITY)) {
            $('.tab-gps input[name="gps_set_home_point_once"]').prop('checked', GPS_CONFIG.home_point_once === 1);
            $('.tab-gps input[name="gps_ublox_use_galileo"]').prop('checked', GPS_CONFIG.ublox_use_galileo === 1);
            $('.select.gps_set_home_point_once').show();
        }
        updateProviderControls();

        var gps_baudrate_e = $('.tab-gps select.gps_baudrate');
        for (var i = 0; i < gpsBaudRates.length; i++) {
            gps_baudrate_e.append('<option value="' + gpsBaudRates[i] + '">' + gpsBaudRates[i] + '</option>');
        }

        gps_baudrate_e.prop("disabled", true);
        gps_baudrate_e.parent().hide();


        var gps_ubx_sbas_e = $('.tab-gps select.gps_ubx_sbas');
        for (var i = 0; i < gpsSbas.length; i++) {
            gps_ubx_sbas_e.append($('<option>').val(i).text(i18n.getMessage(gpsSbas[i])));
        }

        gps_ubx_sbas_e.change(function () {
            GPS_CONFIG.ublox_sbas = parseInt($(this).val());
        });

        gps_ubx_sbas_e.val(GPS_CONFIG.ublox_sbas);

        var mag_declination_e = $('.tab-gps input[name="mag_declination"]');
        mag_declination_e.val((TABS.gps.declinationTenths(COMPASS_CONFIG.mag_declination) / 10).toFixed(1));
        mag_declination_e.on('change', function () {
            // the board keeps tenths of a degree: show the rounded value before Save
            const tenths = TABS.gps.declinationTenths(parseFloat(mag_declination_e.val()));
            if (isFinite(tenths)) {
                mag_declination_e.val((tenths / 10).toFixed(1));
            }
        });
        checkUpdateGpsControls();

        $('.tab-gps a.save').click(function () {
            // keep the chain alive if the user switches tabs before EEPROM_WRITE completes
            var protectedSaveToken = MSP.beginProtectedSave();
            var powerCycle = needsPowerCycle();

            GPS_CONFIG.auto_baud = $('.tab-gps input[name="gps_auto_baud"]').is(':checked') ? 1 : 0;
            GPS_CONFIG.auto_config = $('.tab-gps input[name="gps_auto_config"]').is(':checked') ? 1 : 0;
            if (semver.gte(CONFIG.apiVersion, API_VERSION_GPS_PARITY)) {
                GPS_CONFIG.home_point_once = $('.tab-gps input[name="gps_set_home_point_once"]').is(':checked') ? 1 : 0;
                GPS_CONFIG.ublox_use_galileo = $('.tab-gps input[name="gps_ublox_use_galileo"]').is(':checked') ? 1 : 0;
            }
            COMPASS_CONFIG.mag_declination = TABS.gps.declinationForSave(parseFloat($('.tab-gps input[name="mag_declination"]').val()), COMPASS_CONFIG.mag_declination);

            function save_feature_config() {
                MSP.send_message(MSPCodes.MSP_SET_FEATURE_CONFIG, mspHelper.crunch(MSPCodes.MSP_SET_FEATURE_CONFIG), false, save_gps_config);
            }

            function save_gps_config() {
                MSP.send_message(MSPCodes.MSP_SET_GPS_CONFIG, mspHelper.crunch(MSPCodes.MSP_SET_GPS_CONFIG), false, save_compass_config);
            }

            function save_compass_config() {
                MSP.send_message(MSPCodes.MSP_SET_COMPASS_CONFIG, mspHelper.crunch(MSPCodes.MSP_SET_COMPASS_CONFIG), false, save_to_eeprom);
            }

            function save_to_eeprom() {
                MSP.send_message(MSPCodes.MSP_EEPROM_WRITE, false, false, reboot);
            }

            function reboot() {
                GUI.log(i18n.getMessage('configurationEepromSaved'));
                if (powerCycle) {
                    GUI.log(i18n.getMessage('gpsPowerCycleNote'));
                }

                GUI.tab_switch_cleanup(function() {
                    MSP.send_message(MSPCodes.MSP_SET_REBOOT, false, false);
                    reinitialiseConnection(self);
                });

                MSP.endProtectedSave(protectedSaveToken);
            }

            save_feature_config();
        });
    }

    function process_html() {
        // translate to user-selected languageconsole.log('Online');
        setup_settings();

        i18n.localizePage();

        function get_raw_gps_data() {
            MSP.send_message(MSPCodes.MSP_RAW_GPS, false, false, get_comp_gps_data);
        }

        function get_comp_gps_data() {
            MSP.send_message(MSPCodes.MSP_COMP_GPS, false, false, get_gpsvinfo_data);
        }

        function get_gpsvinfo_data() {
            MSP.send_message(MSPCodes.MSP_GPS_SV_INFO, false, false, update_ui);
        }

        // To not flicker the divs while the fix is unstable
        var gpsWasFixed = false;

        function update_ui() {
            var lat = GPS_DATA.lat / 10000000;
            var lon = GPS_DATA.lon / 10000000;
            var url = 'https://maps.google.com/?q=' + lat + ',' + lon;
            var alt = GPS_DATA.alt;

            $('.GPS_info td.fix').html((GPS_DATA.fix) ? i18n.getMessage('gpsFixTrue') : i18n.getMessage('gpsFixFalse'));
            $('.GPS_info td.alt').text(alt + ' m');
            $('.GPS_info td.lat a').prop('href', url).text(lat.toFixed(4) + ' deg');
            $('.GPS_info td.lon a').prop('href', url).text(lon.toFixed(4) + ' deg');
            $('.GPS_info td.speed').text(GPS_DATA.speed + ' cm/s');
            $('.GPS_info td.sats').text(GPS_DATA.numSat);
            $('.GPS_info td.distToHome').text(GPS_DATA.distanceToHome + ' m');

            // Update GPS Signal Strengths
            // one row per reported satellite: the firmware table size is not fixed (16 or more)
            var e_ss_container = $('div.GPS_signal_strength table');
            var sats = TABS.gps.satelliteRows(GPS_DATA, receiverIsNmea);
            var e_ss_table = e_ss_container.find('tr:not(.titles)');

            e_ss_table.slice(sats.length).remove();
            for (var r = e_ss_table.length; r < sats.length; r++) {
                e_ss_container.append('<tr><td></td><td></td><td></td><td><progress value="0" max="99"></progress></td></tr>');
            }
            e_ss_table = e_ss_container.find('tr:not(.titles)');

            for (var i = 0; i < sats.length; i++) {
                var row = e_ss_table.eq(i);

                $('td', row).eq(0).text(sats[i].gnss);
                $('td', row).eq(1).text(sats[i].id);
                $('td', row).eq(2).text(sats[i].qualityKey ? i18n.getMessage(sats[i].qualityKey) : '-');
                $('td', row).eq(3).find('progress').val(sats[i].cno);
            }

            var message = {
                action: 'center',
                lat: lat,
                lon: lon
            };

            var frame = document.getElementById('map');
            if (navigator.onLine) {
                $('#connect').hide();

                if (GPS_DATA.fix) {
                   gpsWasFixed = true;
                   frame.contentWindow.postMessage(message, '*');
                   $('#loadmap').show();
                   $('#waiting').hide();
                } else if (!gpsWasFixed) {
                   $('#loadmap').hide();
                   $('#waiting').show();
                } else {
                    message.action = 'nofix';
                    frame.contentWindow.postMessage(message, '*');
                }
            }else{
                gpsWasFixed = false;
                $('#connect').show();
                $('#waiting').hide(); 
                $('#loadmap').hide();
            }
        }

        // enable data pulling
        GUI.interval_add('gps_pull', function gps_update() {
            // avoid usage of the GPS commands until a GPS sensor is detected for targets that are compiled without GPS support.
            if (!have_sensor(CONFIG.activeSensors, 'gps')) {
                //return;
            }
            
            get_raw_gps_data();
        }, 75, true);

        // status data pulled via separate timer with static speed
        GUI.interval_add('status_pull', function status_pull() {
            MSP.send_message(MSPCodes.MSP_STATUS);
        }, 250, true);


        //check for internet connection on load
        if (navigator.onLine) {
            console.log('Online');
            set_online();
        } else {
            console.log('Offline');
            set_offline();
        }

        $("#check").on('click',function(){
            if (navigator.onLine) {
                console.log('Online');
                set_online();
            } else {
                console.log('Offline');
                set_offline();
            }
        });

        var frame = document.getElementById('map');

        $('#zoom_in').click(function() {
            console.log('zoom in');
            var message = {
                action: 'zoom_in'
            };
            frame.contentWindow.postMessage(message, '*');
        });
        
        $('#zoom_out').click(function() {
            console.log('zoom out');
            var message = {
                action: 'zoom_out'
            };
            frame.contentWindow.postMessage(message, '*');
        });
 
        GUI.content_ready(callback);
    }

};


 
TABS.gps.cleanup = function (callback) {
    if (callback) { callback(); }
};
