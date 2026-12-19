'use strict';
// The UID is the first 6 bytes of MD5('-DMY_BINDING_PHRASE="<phrase>"').
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function uid(phrase) {
    const ctx = createContext(['libraries/semver.js', 'src/js/injected_methods.js', 'src/js/msp/MSPCodes.js', 'src/js/msp/MSPHelper.js', 'src/js/tabs/configuration.js'], { TABS: {}, MSP: {}, require });
    return Array.from(run(ctx, `TABS.configuration.elrsUidFromPhrase(${JSON.stringify(phrase)})`));
}

test('phrase "test" gives the known UID', () => {
    assert.deepEqual(uid('test'), [79, 4, 253, 130, 33, 85]);
});

test('different phrases give different UIDs', () => {
    assert.notDeepEqual(uid('alpha'), uid('beta'));
});

test('a phrase with a quote and non-ASCII text still gives 6 bytes', () => {
    assert.equal(uid('a"bé').length, 6);
});

test('a blank phrase returns a copy of the loaded UID', () => {
    const ctx = createContext(['libraries/semver.js', 'src/js/injected_methods.js', 'src/js/msp/MSPCodes.js', 'src/js/msp/MSPHelper.js', 'src/js/tabs/configuration.js'], { TABS: {}, MSP: {}, require });
    const out = run(ctx, "var loaded = [1, 2, 3, 4, 5, 6]; var r = TABS.configuration.elrsUidForPhrase('', loaded); r");
    assert.deepEqual(Array.from(out), [1, 2, 3, 4, 5, 6]);
    assert.notEqual(run(ctx, 'r === loaded'), true);
});

test('a non-blank phrase overrides the loaded UID', () => {
    const ctx = createContext(['libraries/semver.js', 'src/js/injected_methods.js', 'src/js/msp/MSPCodes.js', 'src/js/msp/MSPHelper.js', 'src/js/tabs/configuration.js'], { TABS: {}, MSP: {}, require });
    const out = run(ctx, "TABS.configuration.elrsUidForPhrase('test', [1, 2, 3, 4, 5, 6])");
    assert.deepEqual(Array.from(out), [79, 4, 253, 130, 33, 85]);
});
