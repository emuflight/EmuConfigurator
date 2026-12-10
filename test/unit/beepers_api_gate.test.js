'use strict';
// The ARMING_GPS_NO_FIX beeper exists from API 1.55.1. Older firmware must not offer it, and its mask bit must survive.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function names(apiVersion) {
    const ctx = createContext(['libraries/semver.js', 'src/js/Beepers.js'], { CONFIG: { apiVersion } });
    run(ctx, 'var b = new Beepers(CONFIG); b.setMask(1 << 23);');
    return {
        list: run(ctx, 'b._beepers.map(function (x) { return x.name; }).join()').split(','),
        mask: run(ctx, 'b.getMask()'),
    };
}

test('API 1.55.0 hides ARMING_GPS_NO_FIX and keeps the mask bit', () => {
    const { list, mask } = names('1.55.0');
    assert.ok(!list.includes('ARMING_GPS_NO_FIX'));
    assert.equal(mask, 1 << 23);
});

test('API 1.55.1 lists ARMING_GPS_NO_FIX', () => {
    assert.ok(names('1.55.1').list.includes('ARMING_GPS_NO_FIX'));
});
