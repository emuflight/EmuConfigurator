'use strict';
// Firmware 1.55.5 clamps the battery capacity to 20000 mAh. Older firmware keeps the 16-bit range.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function capacityMax(apiVersion) {
    const ctx = createContext(
        ['libraries/semver.js', 'src/js/msp/MSPCodes.js', 'src/js/tabs/power.js'],
        { CONFIG: { apiVersion }, TABS: {} });
    return run(ctx, 'TABS.power.capacityMax()');
}

test('capacity input keeps the 16-bit range before API 1.55.5', () => {
    assert.equal(capacityMax('1.55.4'), 65535);
    assert.equal(capacityMax('1.52.0'), 65535);
});

test('capacity input stops at 20000 mAh from API 1.55.5', () => {
    assert.equal(capacityMax('1.55.5'), 20000);
    assert.equal(capacityMax('1.56.0'), 20000);
});
