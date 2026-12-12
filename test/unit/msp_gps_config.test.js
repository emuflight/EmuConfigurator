'use strict';
// MSP_GPS_CONFIG and MSP_RAW_GPS grew two and one fields in API 1.55.1. A configurator talking to older firmware
// must read and write exactly the old layout.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function context(apiVersion) {
    return createContext(
        ['libraries/semver.js', 'src/js/injected_methods.js', 'src/js/msp/MSPCodes.js', 'src/js/msp/MSPHelper.js'],
        {
            MSP: {},
            CONFIG: { apiVersion },
            GPS_CONFIG: { provider: 1, ublox_sbas: 2, auto_config: 1, auto_baud: 0, home_point_once: 1, ublox_use_galileo: 0 },
            GPS_DATA: { fix: 0, numSat: 0, lat: 0, lon: 0, alt: 0, speed: 0, ground_course: 0, dop: 0 },
        });
}

function encode(apiVersion) {
    const ctx = context(apiVersion);
    run(ctx, 'var h = new MspHelper(); var out = h.crunch(MSPCodes.MSP_SET_GPS_CONFIG);');
    return Array.from(run(ctx, 'Array.from(out)'));
}

function parse(apiVersion, code, bytes) {
    const ctx = context(apiVersion);
    run(ctx, `
        var h = new MspHelper();
        var view = new DataView(new Uint8Array(${JSON.stringify(bytes)}).buffer);
        view.offset = 0;
        view.readU8 = function () { return this.getUint8(this.offset++); };
        view.readU16 = function () { var v = this.getUint16(this.offset, true); this.offset += 2; return v; };
        view.read32 = function () { var v = this.getInt32(this.offset, true); this.offset += 4; return v; };
        h.process_data({ dataView: view, code: MSPCodes.${code}, crcError: false, unsupported: false, callbacks: [] });
    `);
    return ctx;
}

test('SET_GPS_CONFIG on API 1.55.0 sends the four original bytes', () => {
    assert.deepEqual(encode('1.55.0'), [1, 2, 1, 0]);
});

test('SET_GPS_CONFIG on API 1.55.1 appends home-once and Galileo', () => {
    assert.deepEqual(encode('1.55.1'), [1, 2, 1, 0, 1, 0]);
});

test('GPS_CONFIG reply of four bytes on API 1.55.0 leaves the new fields untouched', () => {
    const ctx = parse('1.55.0', 'MSP_GPS_CONFIG', [1, 2, 1, 1]);
    assert.equal(run(ctx, 'GPS_CONFIG.auto_baud'), 1);
    assert.equal(run(ctx, 'GPS_CONFIG.home_point_once'), 1);      // unchanged initial value
    assert.equal(run(ctx, 'GPS_CONFIG.ublox_use_galileo'), 0);      // unchanged initial value
});

test('GPS_CONFIG reply of six bytes on API 1.55.1 reads home-once then Galileo', () => {
    const ctx = parse('1.55.1', 'MSP_GPS_CONFIG', [1, 2, 1, 0, 0, 1]);
    assert.equal(run(ctx, 'GPS_CONFIG.home_point_once'), 0);
    assert.equal(run(ctx, 'GPS_CONFIG.ublox_use_galileo'), 1);
});

test('RAW_GPS reads the DOP only on API 1.55.1 and later', () => {
    const frame = [1, 7, 0, 0, 0, 0, 0, 0, 0, 0, 10, 0, 20, 0, 30, 0, 0xF4, 0x01];
    assert.equal(run(parse('1.55.1', 'MSP_RAW_GPS', frame), 'GPS_DATA.dop'), 500);
    assert.equal(run(parse('1.55.0', 'MSP_RAW_GPS', frame.slice(0, 16)), 'GPS_DATA.dop'), 0);
    assert.equal(run(parse('1.55.0', 'MSP_RAW_GPS', frame.slice(0, 16)), 'GPS_DATA.ground_course'), 30);
});
