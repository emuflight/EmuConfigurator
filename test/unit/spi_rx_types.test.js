'use strict';
// rx_spi_protocol is an index into this list; EXPRESSLRS is index 15 from API 1.55.3.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function types(apiVersion) {
    const ctx = createContext(['libraries/semver.js', 'src/js/injected_methods.js', 'src/js/msp/MSPCodes.js', 'src/js/msp/MSPHelper.js', 'src/js/tabs/configuration.js'], { TABS: {}, MSP: {} });
    return run(ctx, `TABS.configuration.spiRxTypes(${JSON.stringify(apiVersion)})`);
}

test('API 1.55.3 lists EXPRESSLRS at index 15', () => {
    assert.equal(types('1.55.3')[15], 'EXPRESSLRS');
    assert.equal(types('1.55.3').length, 16);
});

test('API 1.55.2 stops at REDPINE (index 14)', () => {
    const t = types('1.55.2');
    assert.equal(t.length, 15);
    assert.equal(t[14], 'REDPINE');
});

test('API 1.43.0 lists no SFHSS or later entries', () => {
    assert.equal(types('1.43.0').length, 13);
});
