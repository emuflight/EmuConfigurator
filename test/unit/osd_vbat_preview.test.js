'use strict';
// The OSD tab sample for the main battery voltage follows the firmware: 0.01V steps from API 1.55.5.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

function mainVoltageSample(apiVersion) {
    const ctx = createContext(
        ['libraries/semver.js', 'src/js/msp/MSPCodes.js', 'src/js/tabs/osd.js'],
        {
            CONFIG: { apiVersion },
            $: function () { return {}; },
            i18n: { getMessage: (key) => key },
            TABS: {},
            GUI: {},
            MSP: {},
            FC: {},
            chrome: {},
        });
    // FONT.symbol returns a marker so the numeric part can be compared alone.
    return run(ctx, `
        SYM.loadSymbols();
        OSD.loadDisplayFields();
        FONT.symbol = function (code) { return '<' + code + '>'; };
        OSD.ALL_DISPLAY_FIELDS.MAIN_BATT_VOLTAGE.preview();
    `);
}

function numericPart(sample) {
    return sample.replace(/<\d+>/g, '');
}

test('main battery voltage sample keeps one decimal before API 1.55.5', () => {
    assert.equal(numericPart(mainVoltageSample('1.55.4')), '16.8');
    assert.equal(numericPart(mainVoltageSample('1.52.0')), '16.8');
});

test('main battery voltage sample shows two decimals from API 1.55.5', () => {
    assert.equal(numericPart(mainVoltageSample('1.55.5')), '16.80');
    assert.equal(numericPart(mainVoltageSample('1.56.0')), '16.80');
});

test('main battery voltage sample keeps the battery and volt symbols', () => {
    const sample = mainVoltageSample('1.55.5');
    assert.match(sample, /^<\d+>16\.80<\d+>$/);
});
