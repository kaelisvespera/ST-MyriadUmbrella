export function presetOrderIds(preset) {
    const orders = preset?.prompt_order;
    if (!orders || typeof orders !== 'object') return [];
    const buckets = Array.isArray(orders) ? orders : Object.values(orders);
    const global = buckets.find(bucket => String(bucket?.character_id) === '100001' && Array.isArray(bucket.order));
    const order = global?.order ?? buckets.find(bucket => Array.isArray(bucket?.order))?.order
        ?? (Array.isArray(orders) ? orders : orders['100001'] ?? buckets.find(Array.isArray));
    return Array.isArray(order) ? order.map(item => typeof item === 'string' ? item : item?.identifier).filter(id => typeof id === 'string' && id) : [];
}

export function groupZeroAdditions(state, before, after, zeroGroups = [], inherit = false) {
    const known = new Set(before);
    const added = new Set(after.filter(id => !known.has(id)));
    if (!added.size) return null;

    const groups = Array.isArray(state?.groups) ? state.groups.map(group => ({ ...group })) : [];
    const prompts = { ...state?.prompts };
    const byId = new Map(groups.map(group => [group.id, group]));
    const explicit = new Map();
    for (const group of Array.isArray(zeroGroups) ? zeroGroups : []) {
        if (!group?.name || !Array.isArray(group.ids)) continue;
        for (const id of group.ids) if (added.has(id)) explicit.set(id, group);
    }
    const groupFor = id => {
        const meta = Object.hasOwn(prompts, id) ? prompts[id] : null;
        return byId.get(meta?.groupId);
    };
    const ensure = (id, name, source) => {
        let group = byId.get(id) ?? groups.find(item => item.name === name);
        if (!group) {
            group = { id, name, order: groups.length, collapsed: Boolean(source?.col), enabled: source?.enabled !== false };
            groups.push(group);
            byId.set(id, group);
        }
        return group;
    };
    let previous;
    let changed = false;
    for (const id of after) {
        if (added.has(id) && !groupFor(id)) {
            const choice = explicit.get(id);
            const group = choice ? ensure(String(choice.id || 'zero:' + choice.name), choice.name, choice)
                : inherit ? groupFor(previous) : null;
            if (group) {
                Object.defineProperty(prompts, id, { value: { groupId: group.id }, enumerable: true, writable: true, configurable: true });
                changed = true;
            }
        }
        previous = id;
    }
    return changed ? { ...state, version: state?.version ?? 1, groups, prompts } : null;
}

// Zero does not provide a before-save event; its common save helper is the
// narrow entry point used by stitch, clone and its own editor.
export function isZeroPresetSave(stack) {
    return /savePresetWithoutRegexToast[^\n]*\/preset-manager\/utils\.js(?:[?:]|$)/i.test(stack ?? '');
}

export function installZeroPresetSaveBridge(manager, { getZeroState, getGroupState, setGroupState, afterSave }) {
    if (typeof manager?.savePreset !== 'function') return () => {};
    const prior = manager.savePreset;
    let active = true;
    const snapshots = new Map();
    const { presets, preset_names: names } = manager.getPresetList?.() ?? {};
    for (const name of Array.isArray(names) ? names : Object.keys(names ?? {})) {
        const at = Array.isArray(names) ? names.indexOf(name) : names[name];
        snapshots.set(name, presetOrderIds(presets?.[at]));
    }
    const save = async function (name, preset, ...args) {
        // Another extension may retain this wrapper after ours is switched off.
        if (!active) return prior.call(this, name, preset, ...args);
        const old = snapshots.get(name);
        const ids = presetOrderIds(preset);
        const zero = getZeroState();
        const stack = zero && preset ? new Error().stack : '';
        const isZero = isZeroPresetSave(stack);
        const inherits = /\b(?:performStitch|performSingleClone)\b[^\n]*\/preset-manager\/stitch\.js[?:]/i.test(stack ?? '');
        const groups = isZero && old
            ? groupZeroAdditions(getGroupState(preset), old, ids, Object.hasOwn(zero.groups ?? {}, name) ? zero.groups[name] : [], inherits)
            : null;
        const outgoing = groups ? setGroupState(preset, groups) : preset;
        const result = await prior.call(this, name, outgoing, ...args);
        if (active && preset?.prompt_order) snapshots.set(name, ids);
        if (isZero && active) {
            // TT's skipUpdate saves to disk without replacing the cached object.
            // Zero mutates that object, so keep its group payload in step too.
            if (groups) preset.extensions = outgoing.extensions;
            afterSave(name, groups ?? getGroupState(preset));
        }
        return result;
    };
    manager.savePreset = save;
    return () => {
        active = false;
        snapshots.clear();
        if (manager.savePreset === save) manager.savePreset = prior;
    };
}
