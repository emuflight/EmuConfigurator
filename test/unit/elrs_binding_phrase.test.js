'use strict';
// The UID is the first 6 bytes of MD5('-DMY_BINDING_PHRASE="<phrase>"').
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function uid(phrase) {
    const ctx = createContext(['libraries/semver.js', 'src/js/tabs/configuration.js'], { TABS: {}, require });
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
