'use strict';
// API 1.55.5 adds 0.01V battery fields after the 0.1V legacy bytes. Older firmware must keep the old layout.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function context(apiVersion, extra) {
    return createContext(
        ['libraries/semver.js', 'src/js/injected_methods.js', 'src/js/msp/MSPCodes.js', 'src/js/msp/MSPHelper.js'],
        Object.assign({
            MSP: {},
            CONFIG: { apiVersion },
            ANALOG: { voltage: 0 },
            BATTERY_STATE: {},
            BATTERY_CONFIG: {
                vbatmincellvoltage: 3.45, vbatmaxcellvoltage: 4.35, vbatwarningcellvoltage: 3.5,
                capacity: 1500, voltageMeterSource: 1, currentMeterSource: 1,
            },
            RC_tuning: {},
        }, extra || {}));
}

function parse(apiVersion, code, bytes) {
    const ctx = context(apiVersion);
    run(ctx, `
        var h = new MspHelper();
        var view = new DataView(new Uint8Array(${JSON.stringify(bytes)}).buffer);
        view.offset = 0;
        view.readU8 = function () { return this.getUint8(this.offset++); };
        view.readU16 = function () { var v = this.getUint16(this.offset, true); this.offset += 2; return v; };
        view.read16 = function () { var v = this.getInt16(this.offset, true); this.offset += 2; return v; };
        h.process_data({ dataView: view, code: MSPCodes.${code}, crcError: false, unsupported: false, callbacks: [] });
    `);
    return ctx;
}

function encodeBatteryConfig(apiVersion, config) {
    const ctx = context(apiVersion);
    if (config) {
        run(ctx, `Object.assign(BATTERY_CONFIG, ${JSON.stringify(config)});`);
    }
    run(ctx, 'var h = new MspHelper(); var out = h.crunch(MSPCodes.MSP_SET_BATTERY_CONFIG);');
    return Array.from(run(ctx, 'Array.from(out)'));
}

const u16 = (v) => [v & 0xff, v >> 8];

test('API constant is 1.55.5', () => {
    assert.equal(run(context('1.55.5'), 'API_VERSION_VBAT_HUNDREDTHS'), '1.55.5');
});

test('MSP_ANALOG on 1.55.5 reads the trailing 0.01V voltage', () => {
    // u8 vbat 0.1V, u16 mAh, u16 rssi, i16 amperage, u16 vbat 0.01V
    const bytes = [168, ...u16(0), ...u16(512), ...u16(100), ...u16(1683)];
    assert.equal(run(parse('1.55.5', 'MSP_ANALOG', bytes), 'ANALOG.voltage'), 16.83);
});

test('MSP_ANALOG on 1.55.4 keeps the 0.1V byte and ignores trailing bytes', () => {
    const bytes = [168, ...u16(0), ...u16(512), ...u16(100), ...u16(1683)];
    assert.equal(run(parse('1.55.4', 'MSP_ANALOG', bytes), 'ANALOG.voltage'), 16.8);
});

test('MSP_BATTERY_STATE on 1.55.5 reads the 0.01V voltage after the state byte', () => {
    // u8 cells, u16 capacity, u8 vbat 0.1V, u16 mAh, u16 amperage, u8 state, u16 vbat 0.01V
    const bytes = [4, ...u16(1500), 168, ...u16(250), ...u16(1200), 0, ...u16(1683)];
    const ctx = parse('1.55.5', 'MSP_BATTERY_STATE', bytes);
    assert.equal(run(ctx, 'BATTERY_STATE.voltage'), 16.83);
    assert.equal(run(ctx, 'BATTERY_STATE.cellCount'), 4);
    assert.equal(run(ctx, 'BATTERY_STATE.amperage'), 12);
});

test('MSP_BATTERY_STATE on 1.55.4 keeps the 0.1V byte', () => {
    const bytes = [4, ...u16(1500), 168, ...u16(250), ...u16(1200), 0, ...u16(1683)];
    assert.equal(run(parse('1.55.4', 'MSP_BATTERY_STATE', bytes), 'BATTERY_STATE.voltage'), 16.8);
});

test('MSP_BATTERY_CONFIG on 1.55.5 takes the 0.01V cell limits over the rounded bytes', () => {
    // legacy 3.3 / 4.3 / 3.5 V, capacity, sources, then 3.31 / 4.29 / 3.49 V
    const bytes = [33, 43, 35, ...u16(1500), 1, 1, ...u16(331), ...u16(429), ...u16(349)];
    const ctx = parse('1.55.5', 'MSP_BATTERY_CONFIG', bytes);
    assert.equal(run(ctx, 'BATTERY_CONFIG.vbatmincellvoltage'), 3.31);
    assert.equal(run(ctx, 'BATTERY_CONFIG.vbatmaxcellvoltage'), 4.29);
    assert.equal(run(ctx, 'BATTERY_CONFIG.vbatwarningcellvoltage'), 3.49);
    assert.equal(run(ctx, 'BATTERY_CONFIG.capacity'), 1500);
});

test('MSP_BATTERY_CONFIG on 1.55.4 reads the 0.1V bytes only', () => {
    const bytes = [33, 43, 35, ...u16(1500), 1, 1, ...u16(331), ...u16(429), ...u16(349)];
    const ctx = parse('1.55.4', 'MSP_BATTERY_CONFIG', bytes);
    assert.equal(run(ctx, 'BATTERY_CONFIG.vbatmincellvoltage'), 3.3);
    assert.equal(run(ctx, 'BATTERY_CONFIG.vbatmaxcellvoltage'), 4.3);
});

test('MSP_SET_BATTERY_CONFIG on 1.55.5 sends rounded 0.1V bytes, then 0.01V words', () => {
    // 3.45 V rounds half up to 3.5 V (35); 4.35 V rounds to 4.4 V (44); 3.50 V is 35. Float products 434.99999 must still give 435.
    const expected = [35, 44, 35, ...u16(1500), 1, 1, ...u16(345), ...u16(435), ...u16(350)];
    assert.deepEqual(encodeBatteryConfig('1.55.5'), expected);
});

test('MSP_SET_BATTERY_CONFIG on 1.55.4 keeps the seven-byte layout', () => {
    assert.deepEqual(encodeBatteryConfig('1.55.4'), [35, 44, 35, ...u16(1500), 1, 1]);
});

test('0.1V rounding boundaries: x.x4 down, x.x5 up', () => {
    const out = encodeBatteryConfig('1.55.5', { vbatmincellvoltage: 3.44, vbatmaxcellvoltage: 4.05, vbatwarningcellvoltage: 3.04 });
    assert.deepEqual(out.slice(0, 3), [34, 41, 30]);
    assert.deepEqual(out.slice(-6), [...u16(344), ...u16(405), ...u16(304)]);
});

// 1 rates_type, 8 u8 rates, u16 breakpoint, 4 u8, 2 throttle limit, 4 vbat comp, 6 rate dynamics, 2 DAS = 29 bytes (+2)
const RC_TUNING_FIELDS = {
    rates_type: 3, RC_RATE: 1, RC_EXPO: 0.2, roll_rate: 0.7, pitch_rate: 0.7, yaw_rate: 0.7,
    dynamic_THR_PID_P: 0.1, throttle_MID: 0.5, throttle_EXPO: 0, dynamic_THR_breakpoint: 1500,
    RC_YAW_EXPO: 0.2, rcYawRate: 1, rcPitchRate: 1, RC_PITCH_EXPO: 0.2,
    throttle_limit_type: 0, throttle_limit_percent: 100,
    vbat_comp_type: 1, vbat_comp_ref: 37, vbat_comp_throttle_level: 100, vbat_comp_pid_level: 100,
    rateSensCenter: 1, rateSensEnd: 2, rateCorrectionCenter: 3, rateCorrectionEnd: 4, rateWeightCenter: 5, rateWeightEnd: 6,
    addRollToYawRc: 0, addYawToRollRc: 0,
    vbat_comp_ref_centivolts: 372,
};

test('MSP_SET_TUNING on 1.55.5 appends vbat_comp_ref in 0.01V; 1.55.4 does not', () => {
    const encode = (api) => {
        const ctx = context(api, { RC_tuning: RC_TUNING_FIELDS });
        run(ctx, 'var h = new MspHelper(); var out = h.crunch(MSPCodes.MSP_SET_RC_TUNING);');
        return Array.from(run(ctx, 'Array.from(out)'));
    };
    const old = encode('1.55.4');
    const next = encode('1.55.5');
    assert.equal(old.length, 29);
    assert.equal(next.length, 31);
    assert.deepEqual(next.slice(0, 29), old);
    assert.deepEqual(next.slice(29), u16(372));
});

test('MSP_RC_TUNING on 1.55.5 reads vbat_comp_ref in 0.01V after the 1.51 fields', () => {
    const bytes = [
        3, 100, 20, 70, 70, 70, 10, 50, 0, ...u16(1500), 20, 100, 100, 20,
        0, 100, 1, 37, 100, 100, 1, 2, 3, 4, 5, 6, 0, 0, ...u16(372),
    ];
    const ctx = parse('1.55.5', 'MSP_RC_TUNING', bytes);
    assert.equal(run(ctx, 'RC_tuning.vbat_comp_ref_centivolts'), 372);
    assert.equal(run(ctx, 'RC_tuning.vbat_comp_ref'), 37);
    assert.equal(run(ctx, 'RC_tuning.addYawToRollRc'), 0);
});
