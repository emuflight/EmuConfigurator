'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function candidates(newPorts, portInfo) {
    const ctx = createContext(['src/js/port_handler.js'], {
        console: { log() {}, warn() {}, error() {}, debug() {} },
        $: function () { return { length: 0 }; },
    });
    ctx.newPorts = newPorts;
    ctx.portInfo = portInfo;
    return run(ctx, `(function () {
        PortHandler.port_info = portInfo;
        return PortHandler.resolve_fc_candidates(newPorts).slice();
    })()`);
}

const STM = { vendorId: '0483', productId: '5740' };
const OTHER_USB = { vendorId: '1234', productId: '5678' }; // a vendor that is not an FC MCU

test('a known FC vendor wins over another serial device in the same poll', () => {
    const out = candidates(['/dev/ttyACM0', '/dev/ttyACM1'], { '/dev/ttyACM0': OTHER_USB, '/dev/ttyACM1': STM });
    assert.deepEqual(out, ['/dev/ttyACM1']);
});

test('each listed MCU vendor qualifies, whatever the product ID, and the match ignores hex case', () => {
    ['0483', '28E9', '2e3c', '314B', '10C4'].forEach((vendorId) => {
        const out = candidates(['/dev/ttyACM0'], { '/dev/ttyACM0': { vendorId, productId: 'ffff' } });
        assert.deepEqual(out, ['/dev/ttyACM0'], vendorId);
    });
});

test('a USB device from an unlisted vendor is never a candidate, even as the only new port', () => {
    const out = candidates(['/dev/ttyACM0'], { '/dev/ttyACM0': OTHER_USB });
    assert.deepEqual(out, []);
});

test('an FTDI or CH340 adapter vendor is not a candidate', () => {
    ['0403', '1a86'].forEach((vendorId) => {
        const out = candidates(['/dev/ttyUSB0'], { '/dev/ttyUSB0': { vendorId, productId: '6001' } });
        assert.deepEqual(out, [], vendorId);
    });
});

test('two unlisted USB ports give no candidate', () => {
    const out = candidates(['/dev/ttyACM0', '/dev/ttyACM1'], { '/dev/ttyACM0': OTHER_USB, '/dev/ttyACM1': OTHER_USB });
    assert.deepEqual(out, []);
});

test('ports with no identity data behave as before', () => {
    assert.deepEqual(candidates(['COM3'], {}), ['COM3']);
});

test('a known FC wins over a port with no identity data', () => {
    const out = candidates(['/dev/ttyACM0', 'COM3'], { '/dev/ttyACM0': STM });
    assert.deepEqual(out, ['/dev/ttyACM0']);
});

test('Bluetooth RFCOMM stays excluded even with an FC vendor', () => {
    const out = candidates(['/dev/rfcomm0'], { '/dev/rfcomm0': STM });
    assert.deepEqual(out, []);
});

test('the serial vendor list and the DFU filters derive from one table', () => {
    const ctx = createContext(['src/js/port_handler.js'], {
        console: { log() {}, warn() {}, error() {}, debug() {} },
        $: function () { return { length: 0 }; },
    });
    const out = run(ctx, `JSON.stringify({ v: FC_SERIAL_VENDORS, d: usbDevices.filters })`);
    const parsed = JSON.parse(out);
    assert.deepEqual(parsed.v, ['0483', '28e9', '314b', '2e3c', '10c4']);
    assert.deepEqual(parsed.d, [
        { vendorId: 1155, productId: 57105 },
        { vendorId: 10473, productId: 393 },
        { vendorId: 12619, productId: 262 },
        { vendorId: 11836, productId: 57105 },
    ]);
});

// Runs PortHandler.check() once against a fake picker. Rebuilding the options resets the value to
// the first option, as a browser does. The fake visibility update throws on an empty selection,
// as the real one does.
function poll(initialPorts, selected, ports, portInfo) {
    const picker = { options: initialPorts ? initialPorts.slice() : [], value: selected };
    const fake$ = function (sel) {
        if (sel === 'div#port-picker #port') {
            return {
                val(v) {
                    if (v === undefined) { return picker.value; }
                    picker.value = picker.options.indexOf(v) === -1 ? null : v;
                    return this;
                },
                html() { picker.options = []; picker.value = null; return this; },
                append(o) {
                    if (o && o.opt !== undefined) { picker.options.push(o.opt); }
                    if (picker.value === null && picker.options.length === 1) { picker.value = picker.options[0]; }
                    return this;
                },
                length: 1,
            };
        }
        const inert = new Proxy({ length: 0 }, { get(target, key) {
            if (key in target) { return target[key]; }
            return function () { return key === 'val' ? '' : inert; };
        } });
        return inert;
    };
    const ctx = createContext(['src/js/port_handler.js'], {
        console: { log() {}, warn() {}, error() {}, debug() {} },
        setTimeout() { return 0; }, clearTimeout() {},
        $: function (a, b) {
            if (typeof a === 'string') { return fake$(a); }
            return { opt: b && b.value };
        },
    });
    ctx.picker = picker;
    ctx.initialPorts = initialPorts;
    ctx.ports = ports;
    ctx.portInfo = portInfo;
    return run(ctx, `(function () {
        $ = (function (orig) { return function (a, b) {
            if (typeof a === 'string' && a.indexOf('<option') === 0) { return { opt: b.value }; }
            return orig(a, b);
        }; })($);
        GUI = { connected_to: false, connecting_to: false, auto_connect: false, active_tab: 'x',
                timeout_add() {}, interval_remove() {},
                updateManualPortVisibility() { if (picker.value === null) { throw new TypeError('no selected option'); } } };
        i18n = { localizePage() {} };
        PortHandler.initial_ports = initialPorts ? initialPorts.slice() : false;
        PortHandler.port_removed_callbacks = [];
        PortHandler.port_detected_callbacks = [];
        serial = { getDevices(cb) { cb(ports, portInfo); } };
        PortHandler.check();
        var first = picker.value;
        PortHandler.check();
        return JSON.stringify({ first: first, second: picker.value, known: PortHandler.initial_ports.slice() });
    })()`);
}

const UNLISTED = { vendorId: '1234', productId: '5678' };
const FC = { vendorId: '0483', productId: '5740' };

test('a removal and an unlisted addition in one poll select manual entry, not the rejected port', () => {
    const r = JSON.parse(poll(['/dev/ttyACM0'], '/dev/ttyACM0', ['/dev/ttyUSB0'], { '/dev/ttyUSB0': UNLISTED }));
    assert.equal(r.first, 'manual');
    assert.equal(r.second, 'manual');
    assert.deepEqual(r.known, ['/dev/ttyUSB0']);
});

test('the fallback prefers the known FC over an unidentified port, whatever the order', () => {
    const r = JSON.parse(poll(['COM9', 'COM1', 'COM3'], 'COM9', ['COM1', 'COM3', 'COM7'], { COM3: FC, COM7: UNLISTED }));
    assert.equal(r.first, 'COM3');
});

test('the fallback picks manual entry when several known FC ports are ambiguous', () => {
    const r = JSON.parse(poll(['COM9', 'COM3', 'COM4'], 'COM9', ['COM3', 'COM4', 'COM7'], { COM3: FC, COM4: FC, COM7: UNLISTED }));
    assert.equal(r.first, 'manual');
});

test('a removal-only poll does not leave an unlisted port selected', () => {
    const r = JSON.parse(poll(['COM3', '/dev/ttyUSB0'], 'COM3', ['/dev/ttyUSB0'], { '/dev/ttyUSB0': UNLISTED }));
    assert.equal(r.first, 'manual');
});

test('the first poll does not select an unlisted port by browser default', () => {
    const r = JSON.parse(poll(false, undefined, ['/dev/ttyUSB0'], { '/dev/ttyUSB0': UNLISTED }));
    assert.equal(r.first, 'manual');
});

test('a still-present selection is kept when another port is removed', () => {
    const r = JSON.parse(poll(['COM3', 'COM4'], 'COM4', ['COM4'], { COM4: FC }));
    assert.equal(r.first, 'COM4');
});

test('the first poll replaces the manual-entry placeholder with a single known FC', () => {
    const r = JSON.parse(poll(false, 'manual', ['COM3'], { COM3: FC }));
    assert.equal(r.first, 'COM3');
});

test('the first poll keeps manual entry for an unlisted device and for an ambiguous set', () => {
    assert.equal(JSON.parse(poll(false, 'manual', ['COM7'], { COM7: UNLISTED })).first, 'manual');
    assert.equal(JSON.parse(poll(false, 'manual', ['COM3', 'COM4'], { COM3: FC, COM4: FC })).first, 'manual');
});

test('the first poll prefers the known FC over an unlisted device', () => {
    const r = JSON.parse(poll(false, 'manual', ['COM7', 'COM3'], { COM3: FC, COM7: UNLISTED }));
    assert.equal(r.first, 'COM3');
});
