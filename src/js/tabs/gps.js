'use strict';

TABS.gps = {};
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
        // provider the FC booted with; a u-blox receiver keeps UBX-only output until it loses power
        const savedProvider = GPS_CONFIG.provider;

        function needsPowerCycle() {
            return savedProvider === GPS_PROVIDER_UBLOX && GPS_CONFIG.provider === GPS_PROVIDER_NMEA;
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

        var gpsSbas = [
            'Auto-detect',
            'European EGNOS',
            'North American WAAS',
            'Japanese MSAS',
            'Indian GAGAN'
        ];

        var gps_protocol_e = $('.tab-gps select.gps_protocol');
        for (var i = 0; i < gpsProtocols.length; i++) {
            gps_protocol_e.append('<option value="' + i + '">' + gpsProtocols[i] + '</option>');
        }

        gps_protocol_e.change(function () {
            GPS_CONFIG.provider = parseInt($(this).val());
        });

        gps_protocol_e.val(GPS_CONFIG.provider);

        $('input[name="gps_auto_baud"]').prop('checked', GPS_CONFIG.auto_baud === 1);
        $('input[name="gps_auto_config"]').prop('checked', GPS_CONFIG.auto_config === 1);
        $('.select.gps_auto_baud').show();
        $('.select.gps_auto_config').show();

        var gps_baudrate_e = $('.tab-gps select.gps_baudrate');
        for (var i = 0; i < gpsBaudRates.length; i++) {
            gps_baudrate_e.append('<option value="' + gpsBaudRates[i] + '">' + gpsBaudRates[i] + '</option>');
        }

        gps_baudrate_e.prop("disabled", true);
        gps_baudrate_e.parent().hide();


        var gps_ubx_sbas_e = $('.tab-gps select.gps_ubx_sbas');
        for (var i = 0; i < gpsSbas.length; i++) {
            gps_ubx_sbas_e.append('<option value="' + i + '">' + gpsSbas[i] + '</option>');
        }

        gps_ubx_sbas_e.change(function () {
            GPS_CONFIG.ublox_sbas = parseInt($(this).val());
        });

        gps_ubx_sbas_e.val(GPS_CONFIG.ublox_sbas);

        $('.tab-gps input[name="mag_declination"]').val(COMPASS_CONFIG.mag_declination.toFixed(2));
        checkUpdateGpsControls();

        $('.tab-gps a.save').click(function () {
            // keep the chain alive if the user switches tabs before EEPROM_WRITE completes
            var protectedSaveToken = MSP.beginProtectedSave();
            var powerCycle = needsPowerCycle();

            GPS_CONFIG.auto_baud = $('.tab-gps input[name="gps_auto_baud"]').is(':checked') ? 1 : 0;
            GPS_CONFIG.auto_config = $('.tab-gps input[name="gps_auto_config"]').is(':checked') ? 1 : 0;
            COMPASS_CONFIG.mag_declination = parseFloat($('.tab-gps input[name="mag_declination"]').val());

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
            var e_ss_table = $('div.GPS_signal_strength table tr:not(.titles)');

            for (var i = 0; i < GPS_DATA.chn.length; i++) {
                var row = e_ss_table.eq(i);

                $('td', row).eq(0).text(GPS_DATA.svid[i]);
                $('td', row).eq(1).text(GPS_DATA.quality[i]);
                $('td', row).eq(2).find('progress').val(GPS_DATA.cno[i]);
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
