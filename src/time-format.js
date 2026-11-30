// 《时间格式 1.0》，原作：奥西群岸（@kutey_.）；经授权移植。
export const parts = { year: '年', month: '月', day: '日', weekday: '星期', time: '时分' };
export const sampleDate = new Date(2026, 0, 2, 14, 5);
const defaultOptions = {
    lang: 'zh', useLunar: false, prefix: '', yearSuffix: false, monthPad: true, monthSuffix: false,
    dayPad: true, daySuffix: false, weekFull: false, enMonthShort: true, enDayMode: 'raw', enWeekShort: true,
    time12h: false, timePadHour: true,
};
const labels = Object.keys(parts);
const pad = n => String(n).padStart(2, '0');
const months = 'January February March April May June July August September October November December'.split(' ');
const weekdays = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
const cnDays = ['初一','初二','初三','初四','初五','初六','初七','初八','初九','初十','十一','十二','十三','十四','十五','十六','十七','十八','十九','二十','廿一','廿二','廿三','廿四','廿五','廿六','廿七','廿八','廿九','三十'];
const shi = '子丑寅卯辰巳午未申酉戌亥';
let lunar;

export function normalizeTimeFormat(source) {
    const raw = source && typeof source === 'object' ? source : {};
    const cfg = Object.fromEntries(Object.entries(defaultOptions).map(([key, value]) => [
        key, typeof raw[key] === typeof value ? raw[key] : value,
    ]));
    cfg.lang = cfg.lang === 'en' ? 'en' : 'zh';
    cfg.enDayMode = ['pad', 'ordinal'].includes(cfg.enDayMode) ? cfg.enDayMode : 'raw';
    cfg.prefix = cfg.prefix.slice(0, 80);
    const seen = new Set();
    cfg.items = [];
    for (const item of Array.isArray(raw.items) ? raw.items : []) {
        const key = item?.key;
        if (!labels.includes(key) || seen.has(key)) continue;
        seen.add(key);
        cfg.items.push({ key, on: item.on !== false });
    }
    for (const key of labels) if (!seen.has(key)) cfg.items.push({ key, on: true });
    cfg.joins = Array.from({ length: 4 }, (_, i) => typeof raw.joins?.[i] === 'string' ? raw.joins[i].slice(0, 24) : ' ');
    return cfg;
}

export function readTimePreferences(config, storage = globalThis.localStorage) {
    const read = key => { try { return JSON.parse(storage?.getItem(key)); } catch { return null; } };
    const stored = config.timestampFavorites ?? read('tsFavorites');
    return {
        format: normalizeTimeFormat(config.timestampFormat ?? read('tsDragCfgV11')),
        favorites: Array.isArray(stored) ? stored.filter(item => item?.cfg && item.isFav !== false)
            .map(item => ({ cfg: normalizeTimeFormat(item.cfg) })) : [],
    };
}

export function formatTimeParts(date, cfg, withTime = true) {
    if (!(date instanceof Date) || !Number.isFinite(date.valueOf())) return {};
    const y = date.getFullYear(), m = date.getMonth(), d = date.getDate(), week = date.getDay();
    const h = date.getHours(), minute = date.getMinutes();
    if (cfg.useLunar) {
        lunar ??= new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { year: 'numeric', month: 'long', day: 'numeric' });
        const fields = Object.fromEntries(lunar.formatToParts(date).map(p => [p.type, p.value]));
        return { year: fields.yearName && fields.yearName + '年', month: fields.month,
            day: cnDays[Number(fields.day) - 1],
            time: withTime ? shi[Math.floor((h + 1) / 2) % 12] + '时' + '一二三四五六七八'[Math.floor((h % 2 === 0 ? 60 + minute : minute) / 15)] + '刻' : '' };
    }
    const en = cfg.lang === 'en';
    const ordinal = d % 100 >= 11 && d % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[d % 10] ?? 'th');
    const hour = cfg.time12h ? h % 12 || 12 : h;
    const suffix = !cfg.time12h ? '' : ' ' + (en ? (h < 12 ? 'AM' : 'PM') : (h < 12 ? '上午' : '下午'));
    const monthNum = cfg.monthPad ? pad(m + 1) : String(m + 1);
    return {
        year: String(y) + (!en && cfg.yearSuffix ? '年' : ''),
        month: en ? (cfg.enMonthShort ? months[m].slice(0, 3) : months[m]) : monthNum + (cfg.monthSuffix ? '月' : ''),
        day: en ? (cfg.enDayMode === 'pad' ? pad(d) : String(d) + (cfg.enDayMode === 'ordinal' ? ordinal : ''))
            : (cfg.dayPad ? pad(d) : String(d)) + (cfg.daySuffix ? '日' : ''),
        weekday: en ? (cfg.enWeekShort ? weekdays[week].slice(0, 3) : weekdays[week]) : (cfg.weekFull ? '星期' : '周') + '日一二三四五六'[week],
        time: withTime ? (cfg.timePadHour ? pad(hour) : String(hour)) + ':' + pad(minute) + suffix : '',
    };
}

export function formatTimestamp(date, cfg, withTime = true) {
    const fields = formatTimeParts(date, cfg, withTime);
    const active = cfg.items.filter(item => item.on && fields[item.key]).map(item => fields[item.key]);
    if (!active.length) return '';
    return cfg.prefix + active.map((value, i) => (i ? cfg.joins[i - 1] ?? ' ' : '') + value).join('');
}

// Apply a sample using the preview's date pieces, so words in prefixes and separators are not stripped.
export function readTimeSample(example, cfg) {
    const fields = formatTimeParts(sampleDate, cfg);
    const active = cfg.items.filter(item => item.on && fields[item.key]).map(item => fields[item.key]);
    if (!active.length) return null;
    const joins = [...cfg.joins];
    let prefix, position = 0;
    for (const [index, token] of active.entries()) {
        const hit = example.indexOf(token, position);
        if (hit < 0) return null;
        const gap = example.slice(position, hit);
        if (index === 0) prefix = gap;
        else joins[index - 1] = gap;
        position = hit + token.length;
    }
    return example.slice(position).trim() ? null : normalizeTimeFormat({ ...cfg, prefix, joins });
}

export function installTimeFormat(initial, root = document.getElementById('chat'), host = () => globalThis.SillyTavern?.getContext?.(), loadParser = () => import(/* webpackIgnore: true */ '/scripts/utils.js').then(m => m.timestampToMoment)) {
    if (!root) return () => {};
    let format = readTimePreferences(initial).format;
    let parse, disposed = false, frame = 0;
    const originals = new WeakMap(), pending = new Set();
    const selector = '.mes[mesid] .ch_name .timestamp';
    function scan(el) {
        if (!el.matches(selector) || !root.contains(el)) return;
        const row = el.closest('.mes[mesid]');
        const message = host()?.chat?.[Number(row.getAttribute('mesid'))];
        const native = row.getAttribute('timestamp') ?? el.textContent;
        const old = originals.get(el);
        const original = el.textContent === old?.output && native === old.native ? old.text : native;
        let result = '';
        // A blank native timestamp represents a message without a valid date.
        if (original && message?.send_date != null && parse) {
            try {
                const time = parse(message.send_date);
                if (time?.isValid()) result = formatTimestamp(time.toDate(), format);
            } catch {}
        }
        const output = result || original;
        originals.set(el, { native, text: original, output });
        if (el.textContent !== output) el.textContent = output;
        el.classList.toggle('st-tools-formatted-time', !!result);
    }
    function flush() {
        frame = 0;
        for (const el of pending) scan(el);
        pending.clear();
    }
    const fullScan = () => root.querySelectorAll(selector).forEach(scan);
    const observer = new MutationObserver(records => {
        for (const record of records) {
            const node = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            if (!node) continue;
            const label = node.closest('.timestamp');
            if (label) {
                if (originals.get(label)?.output !== label.textContent) pending.add(label);
                continue;
            }
            if (record.type === 'attributes') {
                const timestamp = node.querySelector('.ch_name .timestamp');
                if (timestamp) pending.add(timestamp);
                continue;
            }
            for (const added of record.addedNodes) if (added.nodeType === 1) {
                if (added.matches('.timestamp')) pending.add(added);
                else if (added.matches('.mes,.ch_name') || !added.closest('.mes')) added.querySelectorAll('.timestamp').forEach(el => pending.add(el));
            }
        }
        if (pending.size && !frame) frame = requestAnimationFrame(flush);
    });
    observer.observe(root, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['timestamp'] });
    const style = root.ownerDocument.createElement('style');
    style.textContent = '#chat .st-tools-formatted-time{white-space:pre-wrap;overflow-wrap:anywhere}';
    root.ownerDocument.head.append(style);
    void loadParser().then(parser => {
        if (!disposed) { parse = parser; fullScan(); }
    }).catch(error => console.warn('[千机伞] 无法读取宿主时间戳格式', error));
    const stop = () => {
        disposed = true;
        observer.disconnect();
        cancelAnimationFrame(frame);
        pending.clear();
        for (const el of root.querySelectorAll('.st-tools-formatted-time')) {
            const original = originals.get(el);
            if (original && el.textContent === original.output) el.textContent = el.closest('.mes')?.getAttribute('timestamp') ?? original.text;
            el.classList.remove('st-tools-formatted-time');
        }
        style.remove();
    };
    stop.update = config => {
        const next = readTimePreferences(config).format;
        if (JSON.stringify(next) !== JSON.stringify(format)) { format = next; fullScan(); }
    };
    return stop;
}
