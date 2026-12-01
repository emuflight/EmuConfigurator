'use strict';
// Reads <input> tags from HTML text. Tolerates spaces around "=", single, double
// or no quotes, any attribute order and case, and tags that span several lines.
// Attribute names match whole: data-min is not min.

const TAG = /<input\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const ATTR = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

function parseAttributes(tag) {
    const attrs = {};
    const body = tag.replace(/^<input\b/i, '').replace(/\/?>$/, '');
    for (const m of body.matchAll(ATTR)) {
        const name = m[1].toLowerCase();
        if (!(name in attrs)) {
            attrs[name] = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
        }
    }
    return attrs;
}

// -> [{ name, min, max }] for every input of type number; absent attributes are null
function numberInputs(html) {
    const result = [];
    for (const m of html.matchAll(TAG)) {
        const attrs = parseAttributes(m[0]);
        if (attrs.type === undefined || attrs.type.trim().toLowerCase() !== 'number') { continue; }
        const get = (n) => (n in attrs ? attrs[n] : null);
        result.push({ name: get('name') !== null ? get('name') : get('id'), min: get('min'), max: get('max') });
    }
    return result;
}

module.exports = { numberInputs, parseAttributes };
