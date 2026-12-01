
'use strict';

var TABS = {}; // filled by individual tab js file

var GUI_control = function () {
    this.auto_connect = false;
    this.connecting_to = false;
    this.connected_to = false;
    this.connect_lock = false;
    this.tab_switch_lock = false; // blocks tab switching only; connect_lock also blocks the Connect button
    this.connect_click_deferred = false; // a Connect click dropped by connect_lock, to replay once released
    this.active_tab;
    this.tab_switch_in_progress = false;
    this.operating_system;
    this.interval_array = [];
    this.timeout_array = [];
    this.tooltips = []; // jBox tooltip instances of the current tab content, made by initTooltips()
    this.statusTooltipsReady = false;

    this.defaultAllowedTabsWhenDisconnected = [
        'landing',
        'firmware_flasher',
        'privacy_policy',
        'help',
        'mixercalc'
    ];
    this.defaultAllowedFCTabsWhenConnected = [
        'setup',
        'failsafe',
        'transponder',
        'osd',
        'power',
        'adjustments',
        'auxiliary',
        'cli',
        'configuration',
        'gps',
        'led_strip',
        'logging',
        'onboard_logging',
        'imuf_flashing',
        'modes',
        'motors',
        'pid_tuning',
        'ports',
        'receiver',
        'sensors',
        'servos',
        'vtx'
    ];
    this.defaultAllowedOSDTabsWhenConnected = [
        'setup_osd',
        'osd',
        'power',
        'sensors',
        'transponder',
    ];
    this.allowedTabs = this.defaultAllowedTabsWhenDisconnected;

    // check which operating system is user running
    if (navigator.appVersion.indexOf("Win") !== -1)          { this.operating_system = "Windows"; }
    else if (navigator.appVersion.indexOf("Mac") !== -1)     { this.operating_system = "MacOS"; }
    else if (navigator.appVersion.indexOf("CrOS") !== -1)    { this.operating_system = "ChromeOS"; }
    else if (navigator.appVersion.indexOf("Linux") !== -1)   { this.operating_system = "Linux"; }
    else if (navigator.appVersion.indexOf("X11") !== -1)     { this.operating_system = "UNIX"; }
    else { this.operating_system = "Unknown"; }

    // Check the method of execution
    this.nwGui = null;
    try {
      this.nwGui = new nw.gui();
      this.Mode = GUI_Modes.NWJS;
    } catch (ex) {
      // Detect Electron before checking chrome APIs (preload injects chrome stubs)
      if (typeof process !== 'undefined' && process.versions && process.versions.electron) {
        this.Mode = GUI_Modes.Electron;
      } else if (window.chrome && chrome.storage && chrome.storage.local) {
        this.Mode = GUI_Modes.ChromeApp;
      } else {
        this.Mode = GUI_Modes.Other;
      }
    }
    console.log("GUI_Mode = ",this.Mode);
};

const GUI_Modes = {
  NWJS: "NW.js",
  ChromeApp: "Chrome",
  Electron: "Electron",
  Other: "Other"
}

// Timer managing methods

// name = string
// code = function reference (code to be executed)
// interval = time interval in miliseconds
// first = true/false if code should be ran initially before next timer interval hits
GUI_control.prototype.interval_add = function (name, code, interval, first) {
    var data = {'name': name, 'timer': null, 'code': code, 'interval': interval, 'fired': 0, 'paused': false};

    if (first === true) {
        code(); // execute code

        data.fired++; // increment counter
    }

    data.timer = setInterval(function() {
        code(); // execute code

        data.fired++; // increment counter
    }, interval);

    this.interval_array.push(data); // push to primary interval array

    return data;
};

// name = string
GUI_control.prototype.interval_remove = function (name) {
    for (var i = 0; i < this.interval_array.length; i++) {
        if (this.interval_array[i].name === name) {
            clearInterval(this.interval_array[i].timer); // stop timer

            this.interval_array.splice(i, 1); // remove element/object from array

            return true;
        }
    }

    return false;
};

// name = string
GUI_control.prototype.interval_pause = function (name) {
    for (var i = 0; i < this.interval_array.length; i++) {
        if (this.interval_array[i].name === name) {
            clearInterval(this.interval_array[i].timer);
            this.interval_array[i].paused = true;

            return true;
        }
    }

    return false;
};

// name = string
GUI_control.prototype.interval_resume = function (name) {
    for (var i = 0; i < this.interval_array.length; i++) {
        if (this.interval_array[i].name === name && this.interval_array[i].paused) {
            var obj = this.interval_array[i];

            obj.timer = setInterval(function() {
                obj.code(); // execute code

                obj.fired++; // increment counter
            }, obj.interval);

            obj.paused = false;

            return true;
        }
    }

    return false;
};

// input = array of timers thats meant to be kept, or nothing
// return = returns timers killed in last call
GUI_control.prototype.interval_kill_all = function (keep_array) {
    var self = this;
    var timers_killed = 0;

    for (var i = (this.interval_array.length - 1); i >= 0; i--) { // reverse iteration
        var keep = false;
        if (keep_array) { // only run through the array if it exists
            keep_array.forEach(function (name) {
                if (self.interval_array[i].name === name) {
                    keep = true;
                }
            });
        }

        if (!keep) {
            clearInterval(this.interval_array[i].timer); // stop timer

            this.interval_array.splice(i, 1); // remove element/object from array

            timers_killed++;
        }
    }

    return timers_killed;
};

// name = string
// code = function reference (code to be executed)
// timeout = timeout in miliseconds
GUI_control.prototype.timeout_add = function (name, code, timeout) {
    var self = this;
    var data = {'name': name, 'timer': null, 'timeout': timeout};

    // start timer with "cleaning" callback
    data.timer = setTimeout(function() {
        code(); // execute code

        // remove object from array
        var index = self.timeout_array.indexOf(data);
        if (index > -1) { self.timeout_array.splice(index, 1); }
    }, timeout);

    this.timeout_array.push(data); // push to primary timeout array

    return data;
};

// name = string
GUI_control.prototype.timeout_remove = function (name) {
    for (var i = 0; i < this.timeout_array.length; i++) {
        if (this.timeout_array[i].name === name) {
            clearTimeout(this.timeout_array[i].timer); // stop timer

            this.timeout_array.splice(i, 1); // remove element/object from array

            return true;
        }
    }

    return false;
};

// no input paremeters
// return = returns timers killed in last call
GUI_control.prototype.timeout_kill_all = function () {
    var timers_killed = 0;

    for (var i = 0; i < this.timeout_array.length; i++) {
        clearTimeout(this.timeout_array[i].timer); // stop timer

        timers_killed++;
    }

    this.timeout_array = []; // drop objects

    return timers_killed;
};

// message = string
GUI_control.prototype.log = function (message) {
    var command_log = $('div#log');
    var d = new Date();
    var year = d.getFullYear();
    var month = ((d.getMonth() < 9) ? '0' + (d.getMonth() + 1) : (d.getMonth() + 1));
    var date =  ((d.getDate() < 10) ? '0' + d.getDate() : d.getDate());
    var time = ((d.getHours() < 10) ? '0' + d.getHours(): d.getHours())
         + ':' + ((d.getMinutes() < 10) ? '0' + d.getMinutes(): d.getMinutes())
         + ':' + ((d.getSeconds() < 10) ? '0' + d.getSeconds(): d.getSeconds());

    var formattedDate = "{0}-{1}-{2} {3}".format(
                                year,
                                month,
                                date,
                                ' @ ' + time
                            );
    $('div.wrapper', command_log).append('<p>' + formattedDate + ' -- ' + message + '</p>');
    command_log.scrollTop($('div.wrapper', command_log).height());
};

// Method is called every time a valid tab change event is received
// callback = code to run when cleanup is finished
// default switch doesn't require callback to be set
GUI_control.prototype.tab_switch_cleanup = function (callback) {
    // we don't care about any old (non-save) data that might or might not arrive, so it's dropped, and any
    // MSP.promise() awaiting one of those requests is rejected instead of left hanging. Requests belonging
    // to an in-flight save (MSP.activeSaveCount > 0, see MSP.beginProtectedSave/endProtectedSave) are left
    // alone so the save completes instead of being abandoned by a tab switch (see issue #623).
    MSP.callbacks_cleanup();
    GUI.interval_kill_all(); // all intervals (mostly data pulling) needs to be removed on tab switch
    // jBox appends each tooltip popup to <body>, outside the tab markup. Replacing the tab content does not
    // remove it, so a popup open at that moment would stay on screen.
    this.destroyTooltips();

    if (this.active_tab && TABS[this.active_tab]) {
        TABS[this.active_tab].cleanup(callback);
    } else {
        callback();
    }
};

GUI_control.prototype.switchery = function() {
    $('.togglesmall').each(function(index, elem) {
        if(DarkTheme.configEnabled) {
            var switchery = new Switchery(elem, {
              size: 'small',
              color: '#2297eb',
              secondaryColor: '#858585'
            });
        } else {
            var switchery = new Switchery(elem, {
              size: 'small',
              color: '#2297eb',
              secondaryColor: '#c4c4c4'
            });
        }
        $(elem).on("change", function (_evt) {
            switchery.setPosition();
        });
        $(elem).removeClass('togglesmall');
    });

    $('.toggle').each(function(index, elem) {
        if(DarkTheme.configEnabled) {
            var switchery = new Switchery(elem, {
              color: '#2297eb',
              secondaryColor: '#858585'
            });
        } else {
            var switchery = new Switchery(elem, {
                color: '#2297eb',
                secondaryColor: '#c4c4c4'
            });
        }
        $(elem).on("change", function (_evt) {
            switchery.setPosition();
        });
        $(elem).removeClass('toggle');
    });

    $('.togglemedium').each(function(index, elem) {
        if(DarkTheme.configEnabled) {
            var switchery = new Switchery(elem, {
                className: 'switcherymid',
                color: '#2297eb',
                secondaryColor: '#858585'
             });
        } else {
            var switchery = new Switchery(elem, {
                className: 'switcherymid',
                color: '#2297eb',
                secondaryColor: '#c4c4c4'
             });
        }
         $(elem).on("change", function (_evt) {
             switchery.setPosition();
         });
         $(elem).removeClass('togglemedium');
    });
};

// #content's CSS height is a percentage minus fixed header sizes. When the header grows or wraps
// (narrow window, docked DevTools) or the log panel opens, #content runs past the status bar and
// the absolutely positioned bottom toolbar of every tab ends up off-screen. Size it from the real
// layout instead.
GUI_control.prototype.fitContentHeight = function () {
    const content_e = $('#content');
    const statusBar = $('#status-bar');
    if (!content_e.length || !statusBar.length) {
        return;
    }
    const available = window.innerHeight - content_e.offset().top - statusBar.outerHeight();
    content_e.css('height', `${Math.max(available, 0)}px`);
};

GUI_control.prototype.initContentHeightFit = function () {
    const self = this;
    $(window).off('resize.contentFit').on('resize.contentFit', () => self.fitContentHeight());
    if (typeof ResizeObserver !== 'undefined') {
        // The log panel animates its height without a window resize, which moves #content's top.
        const observer = new ResizeObserver(() => self.fitContentHeight());
        ['log', 'status-bar'].forEach(function (id) {
            const el = document.getElementById(id);
            if (el) {
                observer.observe(el);
            }
        });
        const header = document.querySelector('.headerbar');
        if (header) {
            observer.observe(header);
        }
    }
    self.fitContentHeight();
};

GUI_control.TOOLTIP_OPTIONS = {
    delayOpen: 100,
    delayClose: 100,
    position: {
        x: 'right',
        y: 'center'
    },
    outside: 'x'
};

// Creates a jBox tooltip on every ".cf_tip" element. Elements inside #content belong to the tab: the instances
// are kept so destroyTooltips() can remove them. The status bar icons outside #content stay for the whole
// session, so they get one instance, once. jBox's detach() does not remove its mouseleave handler, so
// attaching a new instance on every content load would pile up handlers on those icons.
GUI_control.prototype.initTooltips = function () {
    this.destroyTooltips(); // instances of a previous content load must not stay behind
    const self = this;
    $('#content .cf_tip').each(function () {
        self.tooltips.push($(this).jBox('Tooltip', GUI_control.TOOLTIP_OPTIONS));
    });
    if (!this.statusTooltipsReady) {
        $('.cf_tip').not('#content .cf_tip').each(function () {
            $(this).jBox('Tooltip', GUI_control.TOOLTIP_OPTIONS);
        });
        this.statusTooltipsReady = true;
    }
};

// jBox (getContent 'title') copies the title attribute into the element's jBox-getContent data when it attaches,
// removes the attribute, and shows the copy from then on. After a language change i18n.localizePage(true) writes
// the translated title back to the attribute, but the open popup keeps the old copy. Replace the copy for every
// element that already has a tooltip. Tab tooltips are rebuilt on each tab load; the status bar icons are not.
GUI_control.prototype.refreshTooltipText = function () {
    $('.cf_tip[title]').each(function () {
        const element = $(this);
        if (element.data('jBox-getContent') !== undefined) {
            element.data('jBox-getContent', element.attr('title')).removeAttr('title');
        }
    });
};

// Closes and destroys every tooltip made by initTooltips(), including a popup that is open or still waiting
// for its open delay. destroy() alone does not cancel a pending open timer.
GUI_control.prototype.destroyTooltips = function () {
    for (const tooltip of this.tooltips) {
        tooltip.close({ ignoreDelay: true });
        tooltip.destroy();
    }
    this.tooltips = [];
};

GUI_control.prototype.content_ready = function (callback) {

    this.fitContentHeight();

    this.switchery();

    if (CONFIGURATOR.connectionValid) {
        // Build link to in-use CF version documentation
        var documentationButton = $('div#content #button-documentation');
        documentationButton.html("Wiki");
        documentationButton.attr("href","https://github.com/emuflight/EmuFlight/wiki");
    }

    this.initTooltips();

    if (callback) { callback(); }
}

GUI_control.prototype.selectDefaultTabWhenConnected = function() {
    ConfigStorage.get(['rememberLastTab', 'lastTab'], function (result) {
        if (!(result.rememberLastTab
                && !!result.lastTab
                && result.lastTab.substring(4) !== "cli")) {
            $('#tabs ul.mode-connected .tab_setup a').click();
            return;
        }
        // A tab hidden for this board (e.g. imuf_flashing on a non-IMU-F board) falls back to Setup.
        const tab = $("#tabs ul.mode-connected ." + result.lastTab);
        if (!tab.length || tab.css('display') === 'none') {
            $('#tabs ul.mode-connected .tab_setup a').click();
            return;
        }
        tab.find('a').click();
    });
};

GUI_control.prototype.isChromeApp = function () {
  return this.Mode === GUI_Modes.ChromeApp;
}
GUI_control.prototype.isNWJS = function () {
  return this.Mode === GUI_Modes.NWJS;
}
GUI_control.prototype.isElectron = function () {
  return this.Mode === GUI_Modes.Electron;
}
GUI_control.prototype.isOther = function () {
  return this.Mode === GUI_Modes.Other;
}


// initialize object into GUI variable
var GUI = new GUI_control();
