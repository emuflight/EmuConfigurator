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

test('changing another beeper on API 1.55.0 keeps bit 23 in the mask', () => {
    for (const checked of [true, false]) {
        const ctx = createContext(['libraries/semver.js', 'src/js/injected_methods.js', 'src/js/Beepers.js'], {
            CONFIG: { apiVersion: '1.55.0' },
            checked,
        });
        run(ctx, 'var b = new Beepers(CONFIG); b.setMask(1 << 23); b.updateData({ attr: function () { return "checkbox"; }, data: function () { return 1; }, is: function () { return checked; } });');
        assert.equal(run(ctx, 'b.getMask()'), checked ? 1 << 23 : (1 << 23) | (1 << 1));
    }
});

test('ARMING_GPS_NO_FIX is a visible beeper at bit 23', () => {
    const ctx = createContext(['libraries/semver.js', 'src/js/Beepers.js'], { CONFIG: { apiVersion: '1.55.1' } });
    assert.equal(run(ctx, 'b = new Beepers(CONFIG); var e = b._beepers[b._beepers.length - 1]; [e.name, e.bit, e.visible].join()'),
        'ARMING_GPS_NO_FIX,23,true');
});
