import assert from 'node:assert/strict';
import test from 'node:test';
import { highlightSearchText, makeSearchSnippet } from '../src/global-search-highlight.js';

test('marks every literal hit without changing the full field or interpreting its HTML', () => {
    const text = '<title> A+B & a+b\n"tag" + foo Foo</title>';
    assert.equal(highlightSearchText(text, ['a+b', 'foo', '']),
        '&lt;title&gt; <mark>A+B</mark> &amp; <mark>a+b</mark>\n&quot;tag&quot; + <mark>foo</mark> <mark>Foo</mark>&lt;/title&gt;');
    assert.equal(highlightSearchText('<img onerror="x">', ['<img']),
        '<mark>&lt;img</mark> onerror=&quot;x&quot;&gt;');
    assert.equal(highlightSearchText('$& [x] 𐐀', ['$&', '[x]', '𐐨']),
        '<mark>$&amp;</mark> <mark>[x]</mark> <mark>𐐀</mark>');
});

test('overlapping and duplicate terms highlight all covered letters once', () => {
    assert.equal(highlightSearchText('banana/bcd/abab', ['ana', 'ANA', 'bc', 'cd', 'ab']),
        'b<mark>anana</mark>/<mark>bcd</mark>/<mark>ab</mark><mark>ab</mark>');
    assert.equal(highlightSearchText('İ xX', 'x'), 'İ <mark>x</mark><mark>X</mark>');
    assert.equal(highlightSearchText("quotes' & nothing", []), 'quotes&#039; &amp; nothing');
});

test('excerpt keeps the first hit in context and all exact hits in its visible fragment', () => {
    const text = '前'.repeat(250) + 'blue\nblue cat  cAt' + '后'.repeat(260);
    const excerpt = makeSearchSnippet(text, ['CAT', 'blue'], false);
    assert.equal(excerpt, '…' + '前'.repeat(75) + '<mark>blue</mark> <mark>blue</mark> <mark>cat</mark> <mark>cAt</mark>' + '后'.repeat(97) + '…');
    assert.equal(highlightSearchText('a\n\nb', ['a b']), 'a\n\nb');
    assert.equal(makeSearchSnippet('a\n\nb', ['a b'], true), 'a b');
    assert.equal(makeSearchSnippet('cot CAT catt', ['cat'], true), 'cot <mark>CAT</mark> <mark>cat</mark>t');
    assert.equal(makeSearchSnippet('cot', ['cat'], true), 'cot');
});

test('snippet boundaries preserve supplementary characters and skip whitespace runs', () => {
    const text = '戊'.repeat(220) + '😀' + '己'.repeat(74) + 'hit' + '庚'.repeat(109) + '😀' + '辛'.repeat(80);
    const result = makeSearchSnippet(text, 'hit', false);
    assert.ok(result.startsWith('…😀' + '己'.repeat(74) + '<mark>hit</mark>'));
    assert.ok(result.endsWith('庚'.repeat(109) + '😀…'));
    assert.equal(makeSearchSnippet('a' + ' '.repeat(600) + 'hit', ['hit']), 'a <mark>hit</mark>');
});
