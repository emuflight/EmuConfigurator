'use strict';
// The SBAS dropdown has a "None" entry (option value 5) from API 1.55.1. Firmware before it has no mode 5.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function modes(apiVersion) {
    const ctx = createContext(['libraries/semver.js', 'src/js/msp/MSPCodes.js', 'src/js/tabs/gps.js'], { TABS: {} });
    return JSON.parse(run(ctx, `JSON.stringify(TABS.gps.sbasModes(${JSON.stringify(apiVersion)}))`));
}

test('API 1.55.1 lists None as option value 5', () => {
    const list = modes('1.55.1');
    assert.equal(list.length, 6);
    assert.equal(list[5], 'gpsSbasNone');
    assert.equal(list[0], 'gpsSbasAutoDetect');
});

test('API 1.55.0 keeps the five older entries', () => {
    const list = modes('1.55.0');
    assert.deepEqual(list, ['gpsSbasAutoDetect', 'gpsSbasEuropeanEGNOS', 'gpsSbasNorthAmericanWAAS', 'gpsSbasJapaneseMSAS', 'gpsSbasIndianGAGAN']);
});

test('a newer API than 1.55.1 lists None', () => {
    assert.equal(modes('1.56.0')[5], 'gpsSbasNone');
});

test('every SBAS dropdown key has an English message', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const messages = JSON.parse(fs.readFileSync(path.join(__dirname, '../../locales/en/messages.json'), 'utf8'));
    for (const key of modes('1.55.1')) {
        assert.ok(messages[key] && messages[key].message, key);
    }
});
