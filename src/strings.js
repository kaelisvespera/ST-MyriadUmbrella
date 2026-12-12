const A = "etaly-xdbK9qBYS802zcTPAMIuHsJXi71CrQF6n4mgEvkL35_hZoNjURfWOGpwDV";
const K = 2862819151;
const B = [];
for (let i = 0; i < 64; i += 1) B[A.charCodeAt(i)] = i;
const cache = new Map();
const tpl = new Map();
function d(e) {
    const n = e.length;
    const units = Math.floor(n * 6 / 16);
    const codes = new Uint16Array(units);
    let s = (K ^ Math.imul(units, 0x9e3779b1)) >>> 0;
    if (!s) s = K;
    let acc = 0, bits = 0, low = -1, u = 0;
    for (let i = 0; i < n && u < units; i += 1) {
        acc = ((acc << 6) | B[e.charCodeAt(i)]) & 0xffffff;
        bits += 6;
        if (bits < 8) continue;
        bits -= 8;
        const byte = (acc >>> bits) & 255;
        if (low < 0) { low = byte; continue; }
        s = (s ^ (s << 13)) >>> 0; s = (s ^ (s >>> 17)) >>> 0; s = (s ^ (s << 5)) >>> 0;
        codes[u] = ((low | (byte << 8)) ^ s) & 0xffff;
        u += 1;
        low = -1;
    }
    let text = '';
    for (let k = 0; k < units; k += 8192) text += String.fromCharCode.apply(null, codes.subarray(k, k + 8192));
    return text;
}
export function T(e) {
    let v = cache.get(e);
    if (v === undefined) { v = d(e); cache.set(e, v); }
    return v;
}
export function R(e, flags) {
    return new RegExp(T(e), flags);
}
export function L(cooked, raw) {
    const key = cooked.map(x => x === null ? '!' : x).join(',') + '|' + raw.join(',');
    let v = tpl.get(key);
    if (!v) {
        v = cooked.map(x => x === null ? undefined : T(x));
        Object.defineProperty(v, 'raw', { value: Object.freeze(raw.map(T)) });
        Object.freeze(v);
        tpl.set(key, v);
    }
    return v;
}
