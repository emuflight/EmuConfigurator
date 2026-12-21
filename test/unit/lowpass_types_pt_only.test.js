'use strict';
// From API 1.55.4 the low-pass type fields are 0 = PT1, 1 = PT2, 2 = PT3 (no SVF, no PT4).
// Older firmware keeps its lists and numbering.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT, createContext, run } = require('./harness');

function fcFor(apiVersion, flightControllerVersion) {
    const ctx = createContext(['libraries/semver.js', 'src/js/fc.js'], {});
    run(ctx, `CONFIG = { apiVersion: ${JSON.stringify(apiVersion)}, flightControllerVersion: ${JSON.stringify(flightControllerVersion || '0.5.0')} };`);
    return (code) => run(ctx, code);
}

test('API 1.55.4 lists PT1, PT2, PT3 only', () => {
    const ev = fcFor('1.55.4');
    assert.deepEqual(Array.from(ev('FC.lowpassTypeNames(CONFIG.flightControllerVersion)')), ['PT1', 'PT2', 'PT3']);
    assert.equal(ev('FC.lowpassTypesPtOnly()'), true);
});

test('API 1.55.3 keeps SVF and PT4 (firmware 0.5.0)', () => {
    const ev = fcFor('1.55.3', '0.5.0');
    assert.deepEqual(Array.from(ev('FC.lowpassTypeNames(CONFIG.flightControllerVersion)')), ['PT1', 'SVF', 'PT2', 'PT3', 'PT4']);
    assert.equal(ev('FC.lowpassTypesPtOnly()'), false);
});

test('older firmware names index 1 BIQUAD before 0.5.0 and lists KALMAN at API 1.41.0', () => {
    assert.deepEqual(Array.from(fcFor('1.51.0', '0.4.3')('FC.lowpassTypeNames(CONFIG.flightControllerVersion)')), ['PT1', 'BIQUAD', 'PT2', 'PT3', 'PT4']);
    assert.deepEqual(Array.from(fcFor('1.41.0', '0.3.0')('FC.lowpassTypeNames(CONFIG.flightControllerVersion)')), ['PT1', 'BIQUAD', 'KALMAN']);
});

test('presets pass unchanged to older firmware', () => {
    const ev = fcFor('1.55.3');
    for (const v of [0, 1, 2, 3, 4, 300]) {
        assert.equal(ev(`FC.presetLowpassType(${v})`), v);
    }
});

test('presets map old numbering to PT-only values from API 1.55.4', () => {
    const ev = fcFor('1.55.4');
    const map = { 0: 0, 1: 1, 2: 1, 3: 2, 4: 2 };
    for (const [from, to] of Object.entries(map)) {
        assert.equal(ev(`FC.presetLowpassType(${from})`), to);
    }
});

test('out-of-range and malformed preset types clamp or pass through on 1.55.4', () => {
    const ev = fcFor('1.55.4');
    assert.equal(ev('FC.presetLowpassType(300)'), 2);
    assert.equal(ev('FC.presetLowpassType(-1)'), 0);
    assert.equal(ev('FC.presetLowpassType("1")'), 1);
    assert.equal(ev('FC.presetLowpassType(undefined)'), undefined);
});

test('max_msp covers the PT-only API', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const ctx = createContext(['libraries/semver.js'], {});
    assert.equal(run(ctx, `semver.gte(${JSON.stringify(pkg.max_msp)}, "1.55.4")`), true);
});
