const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };

export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => entities[character]);
}

function literalPattern(terms) {
    const words = [...new Set(Array.isArray(terms) ? terms : [terms])]
        .filter(word => typeof word === 'string' && word.trim())
        .sort((a, b) => b.length - a.length);
    if (!words.length) return null;
    const alternatives = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    // The longest match at each starting position covers shorter prefixes.
    // A lookahead also finds overlapping hits, e.g. both occurrences of "ana" in "banana".
    return new RegExp('(?=(' + alternatives.join('|') + '))', 'giu');
}

function markText(text, pattern) {
    if (!pattern) return escapeHtml(text);
    let html = '', start = -1, end = 0;
    for (const match of text.matchAll(pattern)) {
        const nextEnd = match.index + match[1].length;
        if (match.index < end) {
            end = Math.max(end, nextEnd);
            continue;
        }
        if (start >= 0) html += '<mark>' + escapeHtml(text.slice(start, end)) + '</mark>';
        html += escapeHtml(text.slice(end, match.index));
        start = match.index;
        end = nextEnd;
    }
    if (start >= 0) html += '<mark>' + escapeHtml(text.slice(start, end)) + '</mark>';
    return html + escapeHtml(text.slice(end));
}

export function highlightSearchText(value, terms) {
    return markText(String(value ?? ''), literalPattern(terms));
}

// Count whitespace runs once, as they appear in the excerpt, while keeping
// offsets in the original text. Move the cut outward if it would split a surrogate pair.
function contextEdge(text, index, count, direction) {
    let wasSpace = false;
    while (count > 0 && (direction > 0 ? index < text.length : index > 0)) {
        const unit = text[direction > 0 ? index : index - 1];
        index += direction;
        const space = /\s/u.test(unit);
        if (!space || !wasSpace) count--;
        wasSpace = space;
    }
    if (/[\uD800-\uDBFF]/u.test(text.charAt(index - 1)) && /[\uDC00-\uDFFF]/u.test(text.charAt(index))) index += direction;
    return index;
}

// Fuzzy scores have no literal source range. In either mode, mark only the
// words actually present and use the opening excerpt if none match.
export function makeSearchSnippet(value, terms) {
    const text = String(value ?? '').trim();
    const pattern = literalPattern(terms);
    const first = pattern?.exec(text);
    if (pattern) pattern.lastIndex = 0;
    const start = first ? contextEdge(text, first.index, 75, -1) : 0;
    const opening = contextEdge(text, 0, 220, 1);
    const end = first ? Math.max(opening, contextEdge(text, first.index + first[1].length, 110, 1)) : opening;
    const html = markText(text.slice(start, end), pattern).replace(/\s+/gu, ' ');
    return (start ? '…' : '') + html + (end < text.length ? '…' : '');
}
