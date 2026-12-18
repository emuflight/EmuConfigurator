'use strict';
// MSP_RX_CONFIG gains the USB type and the 6-byte ExpressLRS UID in API 1.55.3. Older firmware keeps the old layout.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

const FIELDS = {
    serialrx_provider: 1, stick_max: 2000, stick_center: 1500, stick_min: 1000, spektrum_sat_bind: 0, cinematicYaw: 0,
    rx_min_usec: 885, rx_max_usec: 2115, rcInterpolation: 2, rcInterpolationInterval: 19, airModeActivateThreshold: 1250,
    rxSpiProtocol: 15, rxSpiId: 0, rxSpiRfChannelCount: 0, fpvCamAngleDegrees: 0, rcInterpolationChannels: 2,
    rcSmoothingType: 1, rcSmoothingInputCutoff: 0, rcSmoothingDerivativeCutoff: 0, rcSmoothingInputType: 0,
    rcSmoothingDerivativeType: 0, sbus_baud_fast: 0, usbDeviceType: 3, elrsUid: [79, 4, 253, 130, 33, 85],
};
const OLD_LENGTH = 31;

function context(apiVersion) {
    return createContext(
        ['libraries/semver.js', 'src/js/injected_methods.js', 'src/js/msp/MSPCodes.js', 'src/js/msp/MSPHelper.js'],
        { MSP: {}, CONFIG: { apiVersion }, RX_CONFIG: JSON.parse(JSON.stringify(FIELDS)) });
}

function encode(apiVersion) {
    const ctx = context(apiVersion);
    run(ctx, 'var h = new MspHelper(); var out = h.crunch(MSPCodes.MSP_SET_RX_CONFIG);');
    return Array.from(run(ctx, 'Array.from(out)'));
}

function decode(apiVersion, bytes) {
    const ctx = context(apiVersion);
    run(ctx, `
        RX_CONFIG.usbDeviceType = 0;
        RX_CONFIG.elrsUid = [0, 0, 0, 0, 0, 0];
        var h = new MspHelper();
        var view = new DataView(new Uint8Array(${JSON.stringify(bytes)}).buffer);
        view.offset = 0;
        view.readU8 = function () { return this.getUint8(this.offset++); };
        view.readU16 = function () { var v = this.getUint16(this.offset, true); this.offset += 2; return v; };
        view.readU32 = function () { var v = this.getUint32(this.offset, true); this.offset += 4; return v; };
        h.process_data({ dataView: view, code: MSPCodes.MSP_RX_CONFIG, crcError: false, unsupported: false, callbacks: [] });
    `);
    return ctx;
}

test('SET_RX_CONFIG on API 1.55.2 sends no USB type or UID', () => {
    assert.equal(encode('1.55.2').length, OLD_LENGTH);
});

test('SET_RX_CONFIG on API 1.55.3 appends the USB type then the UID', () => {
    const out = encode('1.55.3');
    assert.equal(out.length, OLD_LENGTH + 7);
    assert.deepEqual(out.slice(OLD_LENGTH), [3, 79, 4, 253, 130, 33, 85]);
});

test('RX_CONFIG reply on API 1.55.3 reads the USB type and the UID', () => {
    const bytes = new Array(OLD_LENGTH).fill(0).concat([2, 1, 2, 3, 4, 5, 6]);
    const ctx = decode('1.55.3', bytes);
    assert.equal(run(ctx, 'RX_CONFIG.usbDeviceType'), 2);
    assert.deepEqual(Array.from(run(ctx, 'RX_CONFIG.elrsUid')), [1, 2, 3, 4, 5, 6]);
});

test('RX_CONFIG reply on API 1.55.2 leaves the UID untouched', () => {
    const ctx = decode('1.55.2', new Array(OLD_LENGTH).fill(0));
    assert.deepEqual(Array.from(run(ctx, 'RX_CONFIG.elrsUid')), [0, 0, 0, 0, 0, 0]);
});
