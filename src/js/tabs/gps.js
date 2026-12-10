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

    MSP.send_message(MSPCodes.MSP_STATUS, false, false, load_html);
    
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
    
    function process_html() {
        // translate to user-selected languageconsole.log('Online');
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

            var count = GPS_DATA.chn.length;
            var rowCount = Math.max(count, 16);   // 16 rows are in gps.html

            // bounded: a late reply can arrive after the tab and its table are gone
            for (var n = e_ss_table.length; n > 0 && n < rowCount; n++) {
                var last = e_ss_table.last();
                last.after(last.clone());
                e_ss_table = $('div.GPS_signal_strength table tr:not(.titles)');
            }
            e_ss_table.removeClass('noboarder').eq(rowCount - 1).addClass('noboarder');

            for (var i = 0; i < e_ss_table.length; i++) {
                var row = e_ss_table.eq(i);
                var sat = TABS.gps.satelliteRow(GPS_DATA, i);

                row.toggle(i < rowCount);
                $('td', row).eq(0).text(sat.id);
                $('td', row).eq(1).text(sat.quality);
                $('td', row).eq(2).find('progress').val(sat.cno);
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

// More than 16 entries means chn is a u-blox gnssId (NAV-SAT), and unused entries hold 255.
// With 16 or fewer entries chn is a receiver channel or an index, so no constellation is shown.
TABS.gps.satelliteRow = function (gps, i) {
    var GNSS_LETTERS = ['G', 'S', 'E', 'B', 'I', 'Q', 'R'];

    if (i >= gps.chn.length) {
        return { id: 0, quality: 0, cno: 0 };
    }
    if (gps.chn.length <= 16) {
        return { id: gps.svid[i], quality: gps.quality[i], cno: gps.cno[i] };
    }
    if (gps.chn[i] >= GNSS_LETTERS.length) {
        return { id: '-', quality: '-', cno: 0 };
    }
    return { id: GNSS_LETTERS[gps.chn[i]] + gps.svid[i], quality: gps.quality[i], cno: gps.cno[i] };
};
