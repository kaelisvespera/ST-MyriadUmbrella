import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesSavedLorebook } from '../src/lorebook-embed.js';

test('accept only the refreshed embedded lorebook, not a stale or different saved book', () => {
    const saved = { entries: { 8: { uid: 8, content: 'current' }, 3: { uid: 3, content: 'new' } } };
    const embed = { name: 'book', entries: [{ id: 3, content: 'new' }, { id: 8, content: 'current' }] };
    assert.equal(matchesSavedLorebook(saved, embed, 'book'), true);
    assert.equal(matchesSavedLorebook(saved, embed, 'other'), false);
    assert.equal(matchesSavedLorebook(saved, { ...embed, entries: [{ id: 8, content: 'old' }] }, 'book'), false);
    assert.equal(matchesSavedLorebook({entries:{}}, {name:'book',entries:[]}, 'book'), true);
});
