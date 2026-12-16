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
