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
