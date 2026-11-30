import assert from 'node:assert/strict';
import test from 'node:test';
import { formatTimestamp, normalizeTimeFormat, readTimePreferences, readTimeSample, sampleDate } from '../src/time-format.js';

test('keeps custom order, symbols and a prefix without converting it to HTML', () => {
    const cfg = normalizeTimeFormat({ prefix: '<Today> ', joins: [' / ', ': '], items: [
        {key:'time'}, {key:'weekday'}, {key:'year'}, {key:'month', on:false}, {key:'day', on:false},
    ] });
    assert.equal(formatTimestamp(sampleDate, cfg), '<Today> 14:05 / 周五: 2026');
    assert.equal(formatTimestamp(sampleDate, cfg, false), '<Today> 周五 / 2026');
});

test('sample extraction preserves English words and separators', () => {
    const cfg = normalizeTimeFormat({lang:'en', enDayMode:'ordinal'});
    const actual = 'At 2026 · Jan the 2nd / Fri @ 14:05';
    assert.equal(formatTimestamp(sampleDate, readTimeSample(actual, cfg)), actual);
    assert.equal(readTimeSample('bad', cfg), null);
});

test('lunar new year and leap month, with traditional hours around midnight', () => {
    const cfg = normalizeTimeFormat({useLunar:true, prefix:'农历：'});
    assert.equal(formatTimestamp(new Date(2026,1,17,0,5),cfg), '农历：丙午年 正月 初一 子时五刻');
    assert.equal(formatTimestamp(new Date(2023,2,22,23,55),cfg), '农历：癸卯年 闰二月 初一 子时四刻');
});

test('keeps saved favorites and format from the old script without overwriting storage', () => {
    const storage = { getItem(key) { return key === 'tsDragCfgV11' ? '{"lang":"en"}' : '[{"cfg":{"prefix":"saved "},"isFav":true},{"cfg":{},"isFav":false}]'; } };
    const legacy = readTimePreferences({},storage);
    assert.equal(legacy.format.lang,'en');
    assert.equal(legacy.favorites[0].cfg.prefix,'saved ');
    assert.equal(legacy.favorites.length,1);
    assert.equal(readTimePreferences({timestampFormat:{lang:'zh'},timestampFavorites:[]},storage).format.lang,'zh');
});
