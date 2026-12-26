'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

const quiet = { log() {}, warn() {}, error() {}, debug() {} };

// A failed claim must end the flash through cleanup once and must not start the upload.
function claim(lastError) {
    const ctx = createContext(['src/js/protocols/stm32usbdfu.js'], {
        console: quiet,
        chrome: { runtime: { lastError }, usb: { claimInterface(_h, _n, cb) { cb(); } } },
        GUI: { operating_system: 'Linux' },
    });
    return run(ctx, `(function () {
        var steps = [];
        var p = { handle: {}, checkChromeError: STM32DFU_protocol.prototype.checkChromeError,
                  upload_procedure: function (s) { steps.push(s); } };
        STM32DFU_protocol.prototype.claimInterface.call(p, 0);
        return steps.join(',');
    })()`);
}

test('claim failure runs cleanup only', () => {
    assert.equal(claim({ message: 'busy' }), '99');
});

test('claim success starts the upload', () => {
    assert.equal(claim(null), '0');
});

// The serial upload end must unlock the UI and call the flasher callback.
test('serial cleanup calls the flash callback and releases the connect lock', () => {
    const ctx = createContext(['src/js/protocols/stm32.js'], {
        console: quiet,
        PortUsage: { reset() {} },
        GUI: { connect_lock: true },
        $: () => ({ prop() {} }),
    });
    const out = run(ctx, `(function () {
        var called = 0;
        var p = { callback: function () { called++; }, upload_time_start: Date.now() };
        STM32_protocol.prototype.cleanup.call(p);
        return { called: called, locked: GUI.connect_lock };
    })()`);
    assert.equal(out.called, 1);
    assert.equal(out.locked, false);
});
