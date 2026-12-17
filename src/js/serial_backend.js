'use strict';
var mspHelper;

var connectionTimestamp;

// max_msp limits the full major.minor.patch: a patch bump adds features this build does not know
// and can change behavior, so firmware above max_msp is refused like a newer minor.
function apiVersionWithinMaxMsp() {
    if (!semver.parse(CONFIG.apiVersion)) {
        return false;
    }
    return semver.lte(CONFIG.apiVersion, CONFIGURATOR.max_msp);
}

function initializeSerialBackend() {

    GUI.updateManualPortVisibility = function(){
        var selected_port = $('div#port-picker #port option:selected');
        if (selected_port.data().isManual) {
            $('#port-override-option').show();
        }
        else {
            $('#port-override-option').hide();
        }
        if (selected_port.data().isDFU) {
            $('select#baud').hide();
        }
        else {
            $('select#baud').show();
        }
    };

    GUI.updateManualPortVisibility();

    $('#port-override').change(function () {
        ConfigStorage.set({'portOverride': $('#port-override').val()});
    });

    ConfigStorage.get('portOverride', function (data) {
        $('#port-override').val(data.portOverride);
    });

    $('div#port-picker #port').change(function (target) {
        GUI.updateManualPortVisibility();
    });

    $('div.connect_controls a.connect').click(function (event) {
        // A user click during the IMU-F commit would fake the reboot disconnect; programmatic clicks pass.
        const commitBlocksUser = !event.isTrigger && TABS.imuf_flashing && TABS.imuf_flashing._committing;
        if (GUI.connect_lock !== true && !commitBlocksUser) { // GUI control overrides the user control
            GUI.connect_click_deferred = false;

            var thisElement = $(this);
            var clicks = thisElement.data('clicks');

            var toggleStatus = function() {
                thisElement.data("clicks", !clicks);
            };

            GUI.configuration_loaded = false;

            var selected_baud = parseInt($('div#port-picker #baud').val());
            var selected_port = $('div#port-picker #port option:selected').data().isManual ?
                    $('#port-override').val() :
                    String($('div#port-picker #port').val());
            if (selected_port === 'DFU') {
                GUI.log(i18n.getMessage('dfu_connect_message'));
            }
            else if (selected_port !== '0') {
                if (!clicks) {
                    console.log('Connecting to: ' + selected_port);
                    GUI.connecting_to = selected_port;

                    // lock port select & baud while we are connecting / connected
                    $('div#port-picker #port, div#port-picker #baud, div#port-picker #delay').prop('disabled', true);
                    $('div.connect_controls a.connect_state').text(i18n.getMessage('connecting'));

                    serial.connect(selected_port, {bitrate: selected_baud}, onOpen);

                    toggleStatus();
                } else {
                    if ($('div#flashbutton a.flash_state').hasClass('active') && $('div#flashbutton a.flash').hasClass('active')) {
                        $('div#flashbutton a.flash_state').removeClass('active');
                        $('div#flashbutton a.flash').removeClass('active');
                    }
                    GUI.timeout_kill_all();
                    GUI.interval_kill_all();
                    GUI.tab_switch_cleanup();
                    GUI.tab_switch_in_progress = false;

                    function onFinishCallback() {
                        finishClose(toggleStatus);
                    }

                    // A tab-owned CLI session (imuf_flashing) routes MSP replies away from the MSP
                    // handler, so the arming request would never complete and stall the disconnect.
                    if (CONFIGURATOR.cliActive && CONFIGURATOR.cliActiveReader) {
                        onFinishCallback();
                    } else {
                        mspHelper.setArmingEnabled(true, false, onFinishCallback);
                    }
                }
            }
       } else {
            if (event.isTrigger) { // programmatic click (serial error): replay once the lock is released
                GUI.connect_click_deferred = true;
            } else {
                GUI.log(i18n.getMessage('tabSwitchWaitForOperation'));
            }
       }
    });

    $('div.open_firmware_flasher a.flash').click(function () {
        if ($('div#flashbutton a.flash_state').hasClass('active') && $('div#flashbutton a.flash').hasClass('active')) {
            $('div#flashbutton a.flash_state').removeClass('active');
            $('div#flashbutton a.flash').removeClass('active');
            $('#tabs ul.mode-disconnected .tab_landing a').click();
        } else {
            $('#tabs ul.mode-disconnected .tab_firmware_flasher a').click();
            $('div#flashbutton a.flash_state').addClass('active');
            $('div#flashbutton a.flash').addClass('active');
        }
    });

    // auto-connect
    ConfigStorage.get('auto_connect', function (result) {
        if (result.auto_connect === 'undefined' || result.auto_connect) {
            // default or enabled by user
            GUI.auto_connect = true;

            $('input.auto_connect').prop('checked', true);
            $('input.auto_connect, span.auto_connect').prop('title', i18n.getMessage('autoConnectEnabled'));

            $('select#baud').val(115200).prop('disabled', true);
        } else {
            // disabled by user
            GUI.auto_connect = false;

            $('input.auto_connect').prop('checked', false);
            $('input.auto_connect, span.auto_connect').prop('title', i18n.getMessage('autoConnectDisabled'));
        }

        // bind UI hook to auto-connect checkbos
        $('input.auto_connect').change(function () {
            GUI.auto_connect = $(this).is(':checked');

            // update title/tooltip
            if (GUI.auto_connect) {
                $('input.auto_connect, span.auto_connect').prop('title', i18n.getMessage('autoConnectEnabled'));

                $('select#baud').val(115200).prop('disabled', true);
            } else {
                $('input.auto_connect, span.auto_connect').prop('title', i18n.getMessage('autoConnectDisabled'));

                if (!GUI.connected_to && !GUI.connecting_to) { $('select#baud').prop('disabled', false); }
            }

            ConfigStorage.set({'auto_connect': GUI.auto_connect});
        });
    });

    PortHandler.initialize();
    PortUsage.initialize();
}

function finishClose(finishedCallback) {
    var wasConnected = CONFIGURATOR.connectionValid;
    if (connectionTimestamp) {
        var connectedTime = Date.now() - connectionTimestamp;
        connectedTime = undefined;
    }
    serial.disconnect(onClosed);

    MSP.disconnect_cleanup();
    PortUsage.reset();

    GUI.connected_to = false;
    GUI.allowedTabs = GUI.defaultAllowedTabsWhenDisconnected.slice();
    // Reset various UI elements
    $('span.i2c-error').text(0);
    $('span.cycle-time').text(0);
    $('span.cpu-load').text('');

    // unlock port select & baud
    $('div#port-picker #port').prop('disabled', false);
    if (!GUI.auto_connect) { $('div#port-picker #baud').prop('disabled', false); }

    // reset connect / disconnect button
    $('div.connect_controls a.connect').removeClass('active');
    $('div.connect_controls a.connect_state').text(i18n.getMessage('connect'));

    // reset active sensor indicators
    sensor_status(0);

    if (wasConnected) {
        // detach listeners and remove element data
        $('#content').empty();
    }

    // The IMU-F flasher holds tab_switch_lock until reconnect. The reboot disconnect arrives
    // inside that window, and the locked tab handler would drop the landing click, leaving an
    // empty content area when auto-connect is off. The pending reconnect hook stays set.
    if (typeof GUI.pendingAfterReconnect === 'function' && TABS.imuf_flashing &&
        !TABS.imuf_flashing.flashInProgress) {
        GUI.tab_switch_lock = false;
    }

    $('#tabs .tab_landing a').click();

    finishedCallback();
}


function onOpen(openInfo) {
    if (openInfo) {
        // update connected_to
        GUI.connected_to = GUI.connecting_to;

        // reset connecting_to
        GUI.connecting_to = false;

        GUI.log(i18n.getMessage('serialPortOpened', [openInfo.connectionId]));

        // save selected port with chrome.storage if the port differs
        ConfigStorage.get('last_used_port', function (result) {
            if (result.last_used_port) {
                if (result.last_used_port !== GUI.connected_to) {
                    // last used port doesn't match the one found in local db, we will store the new one
                    ConfigStorage.set({'last_used_port': GUI.connected_to});
                }
            } else {
                // variable isn't stored yet, saving
                ConfigStorage.set({'last_used_port': GUI.connected_to});
            }
        });

        serial.onReceive.addListener(read_serial);

        // disconnect after 15 seconds with error if we don't get IDENT data;
        // extended from 10s to give slow-boot boards (e.g. STM32F7 with long gyro cal) time to become MSP-ready
        GUI.timeout_add('connecting', function () {
            if (!CONFIGURATOR.connectionValid) {
                GUI.log(i18n.getMessage('noConfigurationReceived'));

                $('div.connect_controls a.connect').click(); // disconnect
            }
        }, 15000);

        FC.resetState();
        MSP.listen(update_packet_error);
        mspHelper = new MspHelper();
        MSP.listen(mspHelper.process_data.bind(mspHelper));

        // request configuration data
        MSP.send_message(MSPCodes.MSP_API_VERSION, false, false, function () {
            GUI.log(i18n.getMessage('apiVersionReceived', [CONFIG.apiVersion]));

            if (semver.parse(CONFIG.apiVersion) && semver.gte(CONFIG.apiVersion, CONFIGURATOR.apiVersionAccepted)) {

                MSP.send_message(MSPCodes.MSP_FC_VARIANT, false, false, function () {
                    if (CONFIG.flightControllerIdentifier === 'EMUF' && apiVersionWithinMaxMsp() ){
                        MSP.send_message(MSPCodes.MSP_FC_VERSION, false, false, function () {
                            GUI.log(i18n.getMessage('fcInfoReceived', [CONFIG.flightControllerIdentifier, CONFIG.flightControllerVersion]));
                            updateStatusBarVersion(CONFIG.flightControllerVersion, CONFIG.flightControllerIdentifier);
                            updateTopBarVersion(CONFIG.flightControllerVersion, CONFIG.flightControllerIdentifier);

                            MSP.send_message(MSPCodes.MSP_BUILD_INFO, false, false, function () {

                                GUI.log(i18n.getMessage('buildInfoReceived', [CONFIG.buildInfo]));

                                MSP.send_message(MSPCodes.MSP_BOARD_INFO, false, false, function () {
                                    GUI.log(i18n.getMessage('boardInfoReceived', [FC.getHardwareName(), CONFIG.boardVersion]));
                                    updateStatusBarVersion(CONFIG.flightControllerVersion, CONFIG.flightControllerIdentifier, FC.getHardwareName());
                                    updateTopBarVersion(CONFIG.flightControllerVersion, CONFIG.flightControllerIdentifier, FC.getHardwareName());

                                    function continueAfterBoardInfo() {
                                        MSP.send_message(MSPCodes.MSP_UID, false, false, function () {
                                            var uniqueDeviceIdentifier = CONFIG.uid[0].toString(16) + CONFIG.uid[1].toString(16) + CONFIG.uid[2].toString(16);
                                            connectionTimestamp = Date.now();
                                            GUI.log(i18n.getMessage('uniqueDeviceIdReceived', [uniqueDeviceIdentifier]));

                                            MSP.send_message(MSPCodes.MSP_NAME, false, false, function () {
                                                GUI.log(i18n.getMessage('craftNameReceived', [CONFIG.name]));

                                                CONFIG.armingDisabled = false;
                                                mspHelper.setArmingEnabled(false, false, setRtc);
                                            });
                                        });
                                    }

                                    // MSP_IMUF_INFO (added MSP 1.51) only responds on HESP/SX10/FLUX --
                                    // same gate pid_tuning.js already uses for this same request.
                                    if (semver.gte(CONFIG.apiVersion, "1.51.0") &&
                                        (CONFIG.boardIdentifier === "HESP" || CONFIG.boardIdentifier === "SX10" || CONFIG.boardIdentifier === "FLUX")) {
                                        // Optional request: the handshake must not wait on it, or a board that
                                        // never answers hits the 15s connect timeout.
                                        MSP.send_message(MSPCodes.MSP_IMUF_INFO, false, false, function () {
                                            GUI.log(i18n.getMessage('imufVersionReceived', [IMUF_FILTER_CONFIG.imufCurrentVersion]));
                                            if (GUI.active_tab === 'imuf_flashing') {
                                                TABS.imuf_flashing.showInstalledVersion();
                                            }
                                        });
                                    }
                                    continueAfterBoardInfo();
                                });
                            });
                        });
                    } else {
                        var dialog = $('.dialogConnectWarning')[0];

                        if (apiVersionWithinMaxMsp()) {
                            $('.dialogConnectWarning-content').html(i18n.getMessage('firmwareTypeNotSupported'));
                        } else {
                            $('.dialogConnectWarning-content').html(i18n.getMessage('firmwareMSPNotSupported'));
                        }

                        $('.dialogConnectWarning-closebtn').click(function() {
                            dialog.close();
                        });

                        dialog.showModal();

                        connectCli();
                    }
                });
            } else {
                var dialog = $('.dialogConnectWarning')[0];

                $('.dialogConnectWarning-content').html(i18n.getMessage('firmwareVersionNotSupported', [CONFIGURATOR.apiVersionAccepted]));

                $('.dialogConnectWarning-closebtn').click(function() {
                    dialog.close();
                });

                dialog.showModal();

                connectCli();
            }
        });
    } else {
        console.log('Failed to open serial port');
        GUI.log(i18n.getMessage('serialPortOpenFail'));

        // Without this, a failed/superseded open leaves connecting_to set forever,
        // permanently blocking PortHandler's auto-connect gate (!GUI.connecting_to).
        GUI.connecting_to = false;

        $('div#connectbutton a.connect_state').text(i18n.getMessage('connect'));
        $('div#connectbutton a.connect').removeClass('active');

        // unlock port select & baud
        $('div#port-picker #port, div#port-picker #baud, div#port-picker #delay').prop('disabled', false);

        // reset data
        $('div#connectbutton a.connect').data("clicks", false);
    }
}

function setRtc() {
    MSP.send_message(MSPCodes.MSP_SET_RTC, mspHelper.crunch(MSPCodes.MSP_SET_RTC), false, finishOpen);
}

function finishOpen() {
    CONFIGURATOR.connectionValid = true;
    GUI.allowedTabs = GUI.defaultAllowedFCTabsWhenConnected.slice();

    onConnect();

    // If cli.cleanup stored a pending tab-switch callback (because the CLI
    // 'exit' command causes an FC reboot and USB re-enumerate), invoke it here
    // exactly once now that the full MSP handshake is verified complete.
    // Skipping selectDefaultTabWhenConnected avoids a double tab-initialization
    // that would occur if both code paths tried to initialize the target tab.
    if (GUI.pendingAfterReconnect) {
        var pending = GUI.pendingAfterReconnect;
        GUI.pendingAfterReconnect = null;
        // Clear the cli.cleanup watchdog timeout since the callback is being invoked
        if (typeof TABS !== 'undefined' && TABS.cli && TABS.cli._pendingAfterReconnectTimeout) {
            clearTimeout(TABS.cli._pendingAfterReconnectTimeout);
            TABS.cli._pendingAfterReconnectTimeout = null;
        }
        console.log('[finishOpen] invoking pending CLI exit tab-switch callback');
        GUI.timeout_add('cli_exit_tab_switch', pending, 200);
    } else {
        GUI.selectDefaultTabWhenConnected();
    }
}

function connectCli() {
    CONFIGURATOR.connectionValid = true; // making it possible to open the CLI tab
    GUI.allowedTabs = ['cli'];
    onConnect();
    $('#tabs .tab_cli a').click();
}

function onConnect() {
    if ($('div#flashbutton a.flash_state').hasClass('active') && $('div#flashbutton a.flash').hasClass('active')) {
        $('div#flashbutton a.flash_state').removeClass('active');
        $('div#flashbutton a.flash').removeClass('active');
    }
    GUI.timeout_remove('connecting'); // kill connecting timer
    $('div#connectbutton a.connect_state').text(i18n.getMessage('disconnect')).addClass('active');
    $('div#connectbutton a.connect').addClass('active');

    $('#tabs ul.mode-disconnected').hide();
    $('#tabs ul.mode-connected-cli').show();


    // show only appropriate tabs
    $('#tabs ul.mode-connected li').hide();
    $('#tabs ul.mode-connected li').filter(function (index) {
        var classes = $(this).attr("class").split(/\s+/);
        var found = false;
        $.each(GUI.allowedTabs, function (index, value) {
            var tabName = "tab_" + value;
            if ($.inArray(tabName, classes) >= 0) {
                found = true;
            }
        });

        if (CONFIG.boardType === 0) {
            if (classes.indexOf("osd-required") >= 0) {
                found = false;
            }
        }

        return found;
    }).show();

    if (CONFIG.flightControllerVersion !== '') {
        FEATURE_CONFIG.features = new Features(CONFIG);
        BEEPER_CONFIG.beepers = new Beepers(CONFIG);
        BEEPER_CONFIG.dshotBeaconConditions = new Beepers(CONFIG, [ "RX_LOST", "RX_SET" ]);

        $('#tabs ul.mode-connected').show();

        MSP.send_message(MSPCodes.MSP_FEATURE_CONFIG, false, false);
        MSP.send_message(MSPCodes.MSP_BATTERY_CONFIG, false, false);
        MSP.send_message(MSPCodes.MSP_STATUS_EX, false, false);
        MSP.send_message(MSPCodes.MSP_DATAFLASH_SUMMARY, false, false);

        if (CONFIG.boardType === 0 || CONFIG.boardType === 2) {
            startLiveDataRefreshTimer();
        }
    }

    var sensor_state = $('#sensor-status');
    sensor_state.show();

    var port_picker = $('#portsinput');
    port_picker.hide();

    var dataflash = $('#dataflash_wrapper_global');
    dataflash.show();
}

function onClosed(result) {
    if (result) { // All went as expected
        GUI.log(i18n.getMessage('serialPortClosedOk'));
    } else { // Something went wrong
        GUI.log(i18n.getMessage('serialPortClosedFail'));
    }

    $('#tabs ul.mode-connected').hide();
    $('#tabs ul.mode-connected-cli').hide();
    $('#tabs ul.mode-disconnected').show();

    updateStatusBarVersion();
    updateTopBarVersion();

    var sensor_state = $('#sensor-status');
    sensor_state.hide();

    var port_picker = $('#portsinput');
    port_picker.show();

    var dataflash = $('#dataflash_wrapper_global');
    dataflash.hide();

    var battery = $('#quad-status_wrapper');
    battery.hide();

    MSP.clearListeners();

    CONFIGURATOR.connectionValid = false;
    CONFIGURATOR.cliValid = false;
    CONFIGURATOR.cliActive = false;
    CONFIGURATOR.cliActiveReader = null;

    // Clear any pending callback from CLI exit ONLY if it's not a callable pending callback.
    // If it IS a function, it's likely from a CLI reboot cycle and should be preserved
    // through this disconnect so finishOpen() can consume it on the next connection.
    if (typeof GUI.pendingAfterReconnect !== 'function') {
        GUI.pendingAfterReconnect = null;
        // Also clear the cli.cleanup watchdog timeout when clearing the callback
        if (typeof TABS !== 'undefined' && TABS.cli && TABS.cli._pendingAfterReconnectTimeout) {
            clearTimeout(TABS.cli._pendingAfterReconnectTimeout);
            TABS.cli._pendingAfterReconnectTimeout = null;
        }
    }

    // Clean up any active CLI state (e.g., if device was unplugged during CLI tab edit)
    // Without this, CliAutoComplete.builder.state remains in building state and
    // isBuilding() returns true even after disconnect.
    if (typeof CliAutoComplete !== 'undefined') {
        CliAutoComplete.cleanup();
    }
}

function read_serial(info) {
    if (!CONFIGURATOR.cliActive) {
        MSP.read(info);
    } else if (CONFIGURATOR.cliActiveReader) {
        // A tab other than the CLI tab is driving its own raw CLI session (e.g.
        // imuf_flashing) -- route to its own reader instead of the interactive CLI tab's,
        // which assumes its own DOM/CliAutoComplete setup ran.
        CONFIGURATOR.cliActiveReader.read(info);
    } else {
        TABS.cli.read(info);
    }
}

function sensor_status(sensors_detected) {
    // initialize variable (if it wasn't)
    if (!sensor_status.previous_sensors_detected) {
        sensor_status.previous_sensors_detected = -1; // Otherwise first iteration will not be run if sensors_detected == 0
    }

    // update UI (if necessary)
    if (sensor_status.previous_sensors_detected === sensors_detected) {
        return;
    }

    // set current value
    sensor_status.previous_sensors_detected = sensors_detected;

    var e_sensor_status = $('div#sensor-status');

    if (have_sensor(sensors_detected, 'acc')) {
        $('.accel', e_sensor_status).addClass('on');
        $('.accicon', e_sensor_status).addClass('active');

    } else {
        $('.accel', e_sensor_status).removeClass('on');
        $('.accicon', e_sensor_status).removeClass('active');
    }

    if ((CONFIG.boardType === 0 || CONFIG.boardType === 2) && have_sensor(sensors_detected, 'gyro')) {
        $('.gyro', e_sensor_status).addClass('on');
        $('.gyroicon', e_sensor_status).addClass('active');
    } else {
        $('.gyro', e_sensor_status).removeClass('on');
        $('.gyroicon', e_sensor_status).removeClass('active');
    }

    if (have_sensor(sensors_detected, 'baro')) {
        $('.baro', e_sensor_status).addClass('on');
        $('.baroicon', e_sensor_status).addClass('active');
    } else {
        $('.baro', e_sensor_status).removeClass('on');
        $('.baroicon', e_sensor_status).removeClass('active');
    }

    if (have_sensor(sensors_detected, 'mag')) {
        $('.mag', e_sensor_status).addClass('on');
        $('.magicon', e_sensor_status).addClass('active');
    } else {
        $('.mag', e_sensor_status).removeClass('on');
        $('.magicon', e_sensor_status).removeClass('active');
    }

    if (have_sensor(sensors_detected, 'gps')) {
        $('.gps', e_sensor_status).addClass('on');
    $('.gpsicon', e_sensor_status).addClass('active');
    } else {
        $('.gps', e_sensor_status).removeClass('on');
        $('.gpsicon', e_sensor_status).removeClass('active');
    }

    if (have_sensor(sensors_detected, 'sonar')) {
        $('.sonar', e_sensor_status).addClass('on');
        $('.sonaricon', e_sensor_status).addClass('active');
    } else {
        $('.sonar', e_sensor_status).removeClass('on');
        $('.sonaricon', e_sensor_status).removeClass('active');
    }
}

function have_sensor(sensors_detected, sensor_code) {
    switch(sensor_code) {
        case 'acc':
            return bit_check(sensors_detected, 0);
        case 'baro':
            return bit_check(sensors_detected, 1);
        case 'mag':
            return bit_check(sensors_detected, 2);
        case 'gps':
            return bit_check(sensors_detected, 3);
        case 'sonar':
            return bit_check(sensors_detected, 4);
        case 'gyro':
            return bit_check(sensors_detected, 5);
    }
    return false;
}

function startLiveDataRefreshTimer() {
    // live data refresh
    GUI.timeout_add('data_refresh', function () { update_live_status(); }, 100);
}

function update_live_status() {

    var statuswrapper = $('#quad-status_wrapper');

    $(".quad-status-contents").css({
       display: 'inline-block'
    });

    // CONFIGURATOR.cliActive covers any tab driving a raw CLI session (not just the CLI tab
    // itself, e.g. imuf_flashing) -- sending MSP requests while the FC is mid-CLI-command
    // corrupts both streams on the wire.
    if (GUI.active_tab !== 'cli' && !CONFIGURATOR.cliActive) {
        MSP.send_message(MSPCodes.MSP_BOXNAMES, false, false);
        MSP.send_message(MSPCodes.MSP_STATUS_EX, false, false);
        MSP.send_message(MSPCodes.MSP_ANALOG, false, false);
    }

    var active = ((Date.now() - ANALOG.last_received_timestamp) < 300);

    for (var i = 0; i < AUX_CONFIG.length; i++) {
       if (AUX_CONFIG[i] === 'ARM') {
               if (bit_check(CONFIG.mode, i)) {
                       $(".armedicon").css({
                               'background-image': 'url(images/icons/cf_icon_armed_active.svg)'
                           });
               } else {
                       $(".armedicon").css({
                               'background-image': 'url(images/icons/cf_icon_armed_grey.svg)'
                           });
               }
       }
       if (AUX_CONFIG[i] === 'FAILSAFE') {
               if (bit_check(CONFIG.mode, i)) {
                       $(".failsafeicon").css({
                               'background-image': 'url(images/icons/cf_icon_failsafe_active.svg)'
                           });
               } else {
                       $(".failsafeicon").css({
                               'background-image': 'url(images/icons/cf_icon_failsafe_grey.svg)'
                           });
               }
       }
    }
    if (ANALOG != null) {
    var nbCells = Math.floor(ANALOG.voltage / BATTERY_CONFIG.vbatmaxcellvoltage) + 1;
    if (ANALOG.voltage === 0) {
           nbCells = 1;
    }

       var min = BATTERY_CONFIG.vbatmincellvoltage * nbCells;
       var max = BATTERY_CONFIG.vbatmaxcellvoltage * nbCells;
       var warn = BATTERY_CONFIG.vbatwarningcellvoltage * nbCells;

       $(".battery-status").css({
          width: ((ANALOG.voltage - min) / (max - min) * 100) + "%",
          display: 'inline-block'
       });

       if (active) {
           $(".linkicon").css({
               'background-image': 'url(images/icons/cf_icon_link_active.svg)'
           });
       } else {
           $(".linkicon").css({
               'background-image': 'url(images/icons/cf_icon_link_grey.svg)'
           });
       }

       if (ANALOG.voltage < warn) {
           $(".battery-status").css('background-color', '#D42133');
       } else  {
           $(".battery-status").css('background-color', '#59AA29');
       }

       $(".battery-legend").text(ANALOG.voltage + " V");
    }

    statuswrapper.show();
    GUI.timeout_remove('data_refresh');
    startLiveDataRefreshTimer();
}

function specificByte(num, pos) {
    return 0x000000FF & (num >> (8 * pos));
}

function bit_check(num, bit) {
    return ((num >> bit) % 2 !== 0);
}

function bit_set(num, bit) {
    return num | 1 << bit;
}

function bit_clear(num, bit) {
    return num & ~(1 << bit);
}

function update_dataflash_global() {
    function formatFilesize(bytes) {
        if (bytes < 1024) {
            return bytes + "B";
        }
        var kilobytes = bytes / 1024;

        if (kilobytes < 1024) {
            return Math.round(kilobytes) + "kB";
        }

        var megabytes = kilobytes / 1024;

        return megabytes.toFixed(1) + "MB";
    }

    var supportsDataflash = DATAFLASH.totalSize > 0;

    if (supportsDataflash){
        $(".noflash_global").css({
           display: 'none'
        });

        $(".dataflash-contents_global").css({
           display: 'block'
        });

        $(".dataflash-free_global").css({
           width: (100-(DATAFLASH.totalSize - DATAFLASH.usedSize) / DATAFLASH.totalSize * 100) + "%",
           display: 'block'
        });
        $(".dataflash-free_global div").text('Dataflash: free ' + formatFilesize(DATAFLASH.totalSize - DATAFLASH.usedSize));
     } else {
        $(".noflash_global").css({
           display: 'block'
        });

        $(".dataflash-contents_global").css({
           display: 'none'
        });
     }
}

function reinitialiseConnection(originatorTab, callback) {
    GUI.log(i18n.getMessage('deviceRebooting'));

    if (FC.boardHasVcp()) {
        // VCP boards (virtually all modern USB FCs): the port disappears and
        // reappears after systemReset().  GUI.timeout_add timers are cleared on
        // disconnect so we must use a raw setInterval that survives the port
        // drop.  Poll until a NEW connection has completed its full MSP
        // handshake (connectionTimestamp is updated in finishOpen).
        var prevTs = connectionTimestamp;
        var attempts = 0;
        var poll = setInterval(function () {
            if (connectionTimestamp !== prevTs && CONFIGURATOR.connectionValid) {
                clearInterval(poll);
                // Successful reconnect: callback(true)
                if (callback) { callback(true); }
            } else if (++attempts > 100) { // 10 s hard timeout
                clearInterval(poll);
                // Timeout: callback(false)
                if (callback) { callback(false); }
            }
        }, 100);
    } else {
        GUI.timeout_add('waiting_for_bootup', function waiting_for_bootup() {
            // Non-VCP board: assume success after delay
            if (callback) {
                callback(true);
            }

            MSP.send_message(MSPCodes.MSP_STATUS, false, false, function() {
                GUI.log(i18n.getMessage('deviceReady'));
                originatorTab.initialize(false, $('#content').scrollTop());
            });
        }, 1500); // 1500 ms seems to be just the right amount of delay to prevent data request timeouts
    }
}
