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

// Serial upload end through upload_procedure(99): the callback passed to serial.disconnect
// must still reach the flasher callback when serial calls it unbound.
test('upload_procedure(99) ends a serial upload through the flash callback', () => {
    const ctx = createContext(['src/js/protocols/stm32.js'], {
        console: quiet,
        PortUsage: { reset() {} },
        GUI: { connect_lock: true, interval_remove() {} },
        $: () => ({ prop() {} }),
        serial: { connectionId: 7, disconnect(cb) { cb(true); } },
    });
    const out = run(ctx, `(function () {
        var called = 0;
        var p = { callback: function () { called++; }, upload_time_start: Date.now(),
                  cleanup: STM32_protocol.prototype.cleanup };
        STM32_protocol.prototype.upload_procedure.call(p, 99);
        return { called: called, locked: GUI.connect_lock };
    })()`);
    assert.equal(out.called, 1);
    assert.equal(out.locked, false);
});

// The real preload shim: a failure result from the main process must reach the caller as lastError.
function loadUsbShim(invokeResult) {
    const fs = require('node:fs');
    const path = require('node:path');
    const vm = require('node:vm');
    const { ROOT } = require('./harness');
    const file = path.join(ROOT, 'src/support/preload.js');
    const win = { addEventListener() {}, document: {} };
    const sandbox = {
        console: quiet,
        window: win,
        require: () => ({ ipcRenderer: { invoke: () => Promise.resolve(invokeResult) }, contextBridge: {}, webUtils: {} }),
        localStorage: {},
        process: { platform: 'linux' },
    };
    const ctx = vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
    return { usb: win.chrome.usb, runtime: win.chrome.runtime };
}

function seen(shim, call) {
    return new Promise((resolve) => {
        call(shim.usb, (arg) => resolve({ arg, error: shim.runtime.lastError && shim.runtime.lastError.message }));
    }).then((r) => ({ ...r, after: shim.runtime.lastError }));
}

test('preload: failed open reports lastError with no handle, then clears it', async () => {
    const shim = loadUsbShim({ success: false, error: 'LIBUSB_ERROR_ACCESS' });
    const r = await seen(shim, (usb, cb) => usb.openDevice({ device: 'k' }, cb));
    assert.equal(r.arg, undefined);
    assert.equal(r.error, 'LIBUSB_ERROR_ACCESS');
    assert.equal(r.after, null);
});

test('preload: successful open leaves lastError null', async () => {
    const shim = loadUsbShim({ success: true });
    const r = await seen(shim, (usb, cb) => usb.openDevice({ device: 'k' }, cb));
    assert.equal(r.error, null);
    assert.equal(r.arg.handle, 1);
});

test('preload: failed claim and configuration read report lastError', async () => {
    const opened = loadUsbShim({ success: false, error: 'claim denied', resultCode: 1 });
    const handle = { handle: 1 };
    opened.usb._openHandles[1] = { device: 'k' };
    const claim = await seen(opened, (usb, cb) => usb.claimInterface(handle, 0, cb));
    assert.equal(claim.error, 'claim denied');
    assert.equal(claim.after, null);
    const conf = await seen(opened, (usb, cb) => usb.getConfiguration(handle, cb));
    assert.ok(conf.error);
    assert.equal(conf.arg, undefined);
});
