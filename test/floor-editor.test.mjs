import assert from 'node:assert/strict';
import test from 'node:test';
import { mapRenderedMessageOffsetToRawOffset, estimateRawCaretOffsetByRenderedRatio } from '../src/baibai-floor-caret.js';

test('whole-message edit projects the caret past Markdown and raw HTML', () => {
    const raw = '**First sentence**' + '\n\n<details><summary>More context</summary>Second sentence</details>';
    const visible = 'First sentenceMore contextSecond sentence';
    const needle = 'sentence';
    const start = visible.lastIndexOf(needle);
    assert.equal(mapRenderedMessageOffsetToRawOffset(raw, visible, start), raw.lastIndexOf(needle));
});

test('caret approximation stays within the original message if formatting replaced the text', () => {
    assert.equal(estimateRawCaretOffsetByRenderedRatio('12345678', 'abcd', 2), 4);
});

test('plain text editing keeps the exact caret, including between spaces', () => {
    const text = 'Lorem  ipsum\n';
    assert.equal(mapRenderedMessageOffsetToRawOffset(text, text, 6), 6);
    assert.equal(mapRenderedMessageOffsetToRawOffset(text, text, 90), text.length);
});

test('formatting differences still choose the nearby occurrence in a long repeated message', () => {
    const segment = 'same sentence repeated over and over ';
    const raw = 'Hidden code. '.repeat(6) + segment.repeat(170);
    const rendered = segment.repeat(170);
    const clicked = segment.length * 111 + 15;
    const offset = mapRenderedMessageOffsetToRawOffset(raw, rendered, clicked);
    assert.equal(raw.slice(offset, offset + 7), rendered.slice(clicked, clicked + 7));
    assert.ok(Math.abs(offset - clicked) < 200);
});
