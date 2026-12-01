'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, run } = require('./harness');

// Loads the real gui.js with a minimal jQuery fake. Each element keeps an attribute map and a data map, the
// same two places jBox 1.3.3 uses: it moves the title attribute into data 'jBox-getContent' when it attaches.
function load(elements) {
    const ctx = createContext(['src/js/gui.js'], {
        console: { log() {}, warn() {}, error() {}, debug() {} },
        MSP: { callbacks_cleanup() {} },
        CONFIGURATOR: { connectionValid: false },
        navigator: { appVersion: 'Linux' },
        window: {},
        ELEMENTS: elements,
        $: function (arg) {
            const el = arg;
            if (typeof arg === 'string') {
                return {
                    each(fn) {
                        // only the selector under test: elements that still have a title attribute
                        assert.equal(arg, '.cf_tip[title]');
                        elements.filter((e) => e.attrs.title !== undefined).forEach((e) => fn.call(e));
                    },
                };
            }
            return {
                data(key, value) {
                    if (value === undefined) { return el.data[key]; }
                    el.data[key] = value;
                    return this;
                },
                attr(key) { return el.attrs[key]; },
                removeAttr(key) { delete el.attrs[key]; return this; },
            };
        },
    });
    return ctx;
}

const tip = (attrs, data) => ({ attrs: Object.assign({}, attrs), data: Object.assign({}, data) });

test('refreshTooltipText replaces the cached jBox text with the new title and removes the attribute', () => {
    const icon = tip({ title: 'Armado' }, { 'jBox-getContent': 'Armed' });
    const ctx = load([icon]);
    run(ctx, 'GUI.refreshTooltipText();');
    assert.equal(icon.data['jBox-getContent'], 'Armado');
    assert.equal(icon.attrs.title, undefined);
});

test('refreshTooltipText leaves an element without a jBox cache untouched', () => {
    const plain = tip({ title: 'Armado' }, {});
    const ctx = load([plain]);
    run(ctx, 'GUI.refreshTooltipText();');
    assert.equal(plain.attrs.title, 'Armado');
    assert.equal(plain.data['jBox-getContent'], undefined);
});

test('refreshTooltipText keeps the cache when no new title was written', () => {
    const icon = tip({}, { 'jBox-getContent': 'Armed' });
    const ctx = load([icon]);
    run(ctx, 'GUI.refreshTooltipText();');
    assert.equal(icon.data['jBox-getContent'], 'Armed');
});
