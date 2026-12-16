'use strict';
// The GPS rescue ground speed input minimum is 0.30 m/s, and 2.00 m/s from API 1.55.1 (firmware limit 200 cm/s).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createContext, run } = require('./harness');

function min(apiVersion) {
    const ctx = createContext(['libraries/semver.js', 'src/js/msp/MSPCodes.js', 'src/js/tabs/failsafe.js'], { TABS: {} });
    return run(ctx, `TABS.failsafe.rescueGroundSpeedMin(${JSON.stringify(apiVersion)})`);
}

test('API 1.55.1 raises the minimum to 2.00 m/s', () => {
    assert.equal(min('1.55.1'), 2.00);
});

test('API 1.55.0 keeps the 0.30 m/s minimum', () => {
    assert.equal(min('1.55.0'), 0.30);
});

test('a newer API than 1.55.1 uses 2.00 m/s', () => {
    assert.equal(min('1.56.0'), 2.00);
});

test('an old API keeps 0.30 m/s', () => {
    assert.equal(min('1.40.0'), 0.30);
});

test('the HTML default minimum stays 0.30 for older firmware', () => {
    const html = fs.readFileSync(path.join(__dirname, '../../src/tabs/failsafe.html'), 'utf8');
    assert.match(html, /name="gps_rescue_ground_speed" min="0\.30" max="30\.00"/);
});

function fakeInput() {
    return { calls: [], attr(name, value) { this.calls.push([name, value]); return this; } };
}

function applied(apiVersion) {
    const ctx = createContext(['libraries/semver.js', 'src/js/msp/MSPCodes.js', 'src/js/tabs/failsafe.js'], { TABS: {} });
    ctx.fake = fakeInput();
    run(ctx, `TABS.failsafe.setRescueGroundSpeedMin(fake, ${JSON.stringify(apiVersion)})`);
    return ctx.fake.calls;
}

test('the input min attribute is set to 2.00 on API 1.55.1 and 0.30 on API 1.55.0', () => {
    assert.deepEqual(applied('1.55.1'), [['min', 2.00]]);
    assert.deepEqual(applied('1.55.0'), [['min', 0.30]]);
});

test('the tab applies the minimum to the ground speed input when it loads', () => {
    const js = fs.readFileSync(path.join(__dirname, '../../src/js/tabs/failsafe.js'), 'utf8');
    assert.match(js, /setRescueGroundSpeedMin\(\$\('input\[name="gps_rescue_ground_speed"\]'\), CONFIG\.apiVersion\)/);
});
