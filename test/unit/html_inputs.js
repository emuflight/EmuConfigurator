'use strict';
// Reads <input> tags from HTML text. Skips comments and script blocks, decodes
// numeric character references in attribute values (type="n&#117;mber"). Tolerates spaces around "=", single, double
// or no quotes, any attribute order and case, and tags that span several lines.
// Attribute names match whole: data-min is not min.

const TAG = /<input\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const ATTR = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

function decodeEntities(value) {
    return value.replace(/&#(x[0-9a-f]+|\d+);/gi, (all, code) => {
        const n = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : parseInt(code, 10);
        return n >= 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : all;
    });
}

function stripNonMarkup(html) {
    // one pass: the leftmost opener wins, so "<!--" inside a script string is not a comment
    return html.replace(/<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script\s*>/gi, '');
}

function parseAttributes(tag) {
    const attrs = {};
    const body = tag.replace(/^<input\b/i, '').replace(/\/?>$/, '');
    for (const m of body.matchAll(ATTR)) {
        const name = m[1].toLowerCase();
        if (!(name in attrs)) {
            const raw = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
            attrs[name] = decodeEntities(raw);
        }
    }
    return attrs;
}

// -> [{ name, min, max }] for every input of type number; absent attributes are null
function numberInputs(html) {
    const result = [];
    for (const m of stripNonMarkup(html).matchAll(TAG)) {
        const attrs = parseAttributes(m[0]);
        if (attrs.type === undefined || attrs.type.trim().toLowerCase() !== 'number') { continue; }
        const get = (n) => (n in attrs ? attrs[n] : null);
        result.push({ name: get('name') !== null ? get('name') : get('id'), min: get('min'), max: get('max') });
    }
    return result;
}

module.exports = { numberInputs, parseAttributes, stripNonMarkup, decodeEntities };
