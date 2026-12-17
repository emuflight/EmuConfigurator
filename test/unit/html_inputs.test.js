'use strict';
// The wire-width test relies on this parser to find every number input.
const test = require('node:test');
const assert = require('node:assert');
const { numberInputs } = require('./html_inputs');

test('plain type="number" tag', () => {
    assert.deepStrictEqual(numberInputs('<input type="number" name="a" min="0" max="255">'),
        [{ name: 'a', min: '0', max: '255' }]);
});

test('spaces around "=" are tolerated', () => {
    assert.deepStrictEqual(numberInputs('<input type = "number" name = "a" min = "1" max = "9" />'),
        [{ name: 'a', min: '1', max: '9' }]);
});

test('single quotes, unquoted values and upper case are tolerated', () => {
    assert.deepStrictEqual(numberInputs("<input type='number' name='a' min='1' max='9'>"),
        [{ name: 'a', min: '1', max: '9' }]);
    assert.deepStrictEqual(numberInputs('<input type=number name=b min=2 max=8>'),
        [{ name: 'b', min: '2', max: '8' }]);
    assert.deepStrictEqual(numberInputs('<INPUT TYPE="Number" NAME="c" MIN="3" MAX="7">'),
        [{ name: 'c', min: '3', max: '7' }]);
});

test('attributes on several lines and in any order', () => {
    assert.deepStrictEqual(numberInputs('<input\n  max="10"\n  name="a"\n  min="0"\n  type="number"\n>'),
        [{ name: 'a', min: '0', max: '10' }]);
});

test('name falls back to id; missing min and max are null', () => {
    assert.deepStrictEqual(numberInputs('<input type="number" id="x">'), [{ name: 'x', min: null, max: null }]);
});

test('adversarial: data-min, data-max and data-name are not min, max and name', () => {
    assert.deepStrictEqual(numberInputs('<input type="number" data-name="no" data-min="5" data-max="6" name="a">'),
        [{ name: 'a', min: null, max: null }]);
});

test('adversarial: a ">" inside a quoted value does not end the tag', () => {
    assert.deepStrictEqual(numberInputs('<input type="number" title="a > b" name="a" max="4">'),
        [{ name: 'a', min: null, max: '4' }]);
});

test('adversarial: other input types and a type text value "number" are skipped', () => {
    const html = '<input type="text" name="a" value="number"><input type="range" name="b"><input name="c">' +
        '<input type="numberx" name="d"><input type="number" name="e" max="1">';
    assert.deepStrictEqual(numberInputs(html), [{ name: 'e', min: null, max: '1' }]);
});

test('adversarial: numeric character reference in the type value is decoded', () => {
    assert.deepStrictEqual(numberInputs('<input type="n&#117;mber" name="a" max="2">'), [{ name: 'a', min: null, max: '2' }]);
    assert.deepStrictEqual(numberInputs('<input type="n&#x75;mber" name="b">'), [{ name: 'b', min: null, max: null }]);
});

test('adversarial: inputs inside comments and script blocks are ignored', () => {
    const html = '<!-- <input type="number" name="a"> --><script>var s = \'<input type="number" name="b">\';</script>' +
        '<input type="number" name="c">';
    assert.deepStrictEqual(numberInputs(html), [{ name: 'c', min: null, max: null }]);
});

test('adversarial: a quoted ">" before type does not hide the input', () => {
    assert.deepStrictEqual(numberInputs('<input title="a > b" type="number" name="a" max="4">'),
        [{ name: 'a', min: null, max: '4' }]);
});

test('adversarial: "<!--" inside a script string does not swallow the input after it', () => {
    const html = '<script>const marker = "<!--";</script>\n<input type="number" name="a" max="9">\n<!-- ordinary comment -->';
    assert.deepStrictEqual(numberInputs(html), [{ name: 'a', min: null, max: '9' }]);
});
