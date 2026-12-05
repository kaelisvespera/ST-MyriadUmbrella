import { getHost } from './host.js';

const promptGroups = ['prompts', 'prompts_unused'];
const searchablePromptFields = ['name', 'content'];

function presetView(raw) {
    const byId = new Map((raw.prompts ?? []).filter(p => typeof p?.identifier === 'string').map(p => [p.identifier, {
        id: p.identifier, name: p.name ?? '', content: p.content ?? '',
    }]));
    // OpenAI's native prompt manager uses the global dummy character 100001.
    const order = raw.prompt_order?.find(row => String(row?.character_id) === '100001')?.order ?? [];
    const prompts = [];
    for (const reference of order) {
        const entry = byId.get(reference?.identifier);
        if (entry) { prompts.push(entry); byId.delete(entry.id); }
    }
    return { prompts, prompts_unused: [...byId.values()] };
}

function promptChanges(before, after) {
    const changes = new Map();
    for (const group of promptGroups) {
        const edited = new Map(after[group].map(entry => [entry.id, entry]));
        for (const entry of before[group]) {
            const next = edited.get(entry.id);
            if (!next) throw new Error('预设条目已变化，请重新搜索。');
            for (const field of searchablePromptFields) {
                if (next[field] === entry[field]) continue;
                if (typeof next[field] !== 'string') throw new Error('预设条目文本无效。');
                if (!changes.has(entry.id)) changes.set(entry.id, []);
                changes.get(entry.id).push({ field, before: entry[field], after: next[field] });
            }
        }
    }
    return changes;
}

function patchPrompts(raw, changes) {
    const applied = new Set();
    const prompts = (raw.prompts ?? []).map(entry => {
        const fields = changes.get(entry?.identifier);
        if (!fields) return entry;
        if (applied.has(entry.identifier)) throw new Error('预设条目标识重复，请重新搜索。');
        applied.add(entry.identifier);
        const result = { ...entry };
        for (const { field, before, after } of fields) {
            const current = entry[field] ?? '';
            if (current !== before && current !== after) throw new Error('预设条目已变化，请重新搜索。');
            result[field] = after;
        }
        return result;
    });
    if (applied.size !== changes.size) throw new Error('预设条目已移除，请重新搜索。');
    return prompts;
}

export function createSearchSettingsAdapter(signal) {
    let worldModule, worldLoading;
    function checkActive() {
        if (signal?.aborted) throw new DOMException('搜索工具已关闭。', 'AbortError');
    }
    async function ready() {
        checkActive();
        worldLoading ??= import('/scripts/world-info.js').catch(error => { worldLoading = null; throw error; });
        worldModule = await worldLoading;
        checkActive();
    }
    function getPersonaIds() {
        const power = getHost().powerUserSettings;
        return [...new Set([...Object.keys(power.personas ?? {}), ...Object.keys(power.persona_descriptions ?? {})])];
    }
    function getPersona(id) {
        const power = getHost().powerUserSettings;
        const hasName = Object.hasOwn(power.personas ?? {}, id);
        const hasDescription = Object.hasOwn(power.persona_descriptions ?? {}, id);
        if (!hasName && !hasDescription) throw new Error('User 资料已移除，请重新搜索。');
        return { name: hasName ? power.personas[id] ?? '' : '',
            description: hasDescription ? power.persona_descriptions[id]?.description ?? '' : '' };
    }
    async function updatePersonaWith(id, update) {
        checkActive();
        const [personas, main] = await Promise.all([import('/scripts/personas.js'), import('/script.js')]);
        checkActive();
        const before = getPersona(id);
        const next = update({ ...before });
        const nameChanged = next.name !== before.name, descriptionChanged = next.description !== before.description;
        if (!nameChanged && !descriptionChanged) return;
        if (typeof next.name !== 'string' || typeof next.description !== 'string' || (nameChanged && !next.name.trim())) {
            throw new Error('User 名称不能为空，资料必须是文本。');
        }
        const ctx = getHost(), power = ctx.powerUserSettings;
        const isCurrent = (personas.user_avatar ?? main.user_avatar) === id;
        if (nameChanged) {
            power.personas[id] = next.name;
            if (isCurrent) main.setUserName(next.name, { toastPersonaNameChange: false });
        }
        if (descriptionChanged) {
            power.persona_descriptions ??= {};
            power.persona_descriptions[id] = { ...power.persona_descriptions[id], description: next.description };
            if (isCurrent) power.persona_description = next.description;
        }
        ctx.saveSettingsDebounced();
        if (isCurrent) personas.setPersonaDescription?.();
        if (nameChanged && ctx.eventTypes?.PERSONA_RENAMED) {
            await ctx.eventSource.emit(ctx.eventTypes.PERSONA_RENAMED, { avatarId: id, oldName: before.name, newName: next.name });
        }
        if (!signal?.aborted && personas.isPersonaPanelOpen?.()) await personas.getUserAvatars(true);
    }
    function getWorldbookNames() {
        return getHost().getWorldInfoNames?.() ?? [...(worldModule?.world_names ?? [])];
    }
    function getCharWorldbookNames() {
        const ctx = getHost(), card = ctx.characters?.[ctx.characterId];
        const file = card?.avatar?.replace(/\.[^/.]+$/, '');
        const extra = worldModule?.world_info?.charLore?.find(row => row.name === file)?.extraBooks;
        return { primary: card?.data?.extensions?.world ?? '', additional: [...(extra ?? [])] };
    }
    async function readWorld(name) {
        checkActive();
        const ctx = getHost();
        const data = await (ctx.loadWorldInfo ?? worldModule.loadWorldInfo)(name);
        checkActive();
        if (!data?.entries || typeof data.entries !== 'object') throw new Error('无法读取世界书：' + name);
        return data;
    }
    async function getWorldbook(name) {
        const data = await readWorld(name);
        return Object.entries(data.entries).map(([key, entry]) => ({
            uid: entry.uid ?? Number(key), name: entry.comment ?? '', content: entry.content ?? '',
        }));
    }
    function reloadEditor(name, force = true) {
        if (signal?.aborted) return;
        // An empty selection is Number('') === 0 in the native reload helper.
        const selector = globalThis.document?.getElementById('world_editor_select');
        if (!force && selector && (!selector.value || selector.selectedOptions[0]?.textContent !== name)) return;
        return (getHost().reloadWorldInfoEditor ?? worldModule.reloadEditor)(name, force);
    }
    function openWorldbookEntry(name, uid) {
        checkActive();
        return worldModule?.openWorldInfoEntry?.(name, uid) ?? null;
    }
    async function replaceWorldbook(name, entries, { original } = {}) {
        if (!Array.isArray(original)) throw new Error('缺少世界书搜索快照，请重新搜索。');
        const data = structuredClone(await readWorld(name));
        const originalById = new Map(original.map(entry => [String(entry.uid), entry]));
        const liveById = new Map(Object.entries(data.entries).map(([key, entry]) => [String(entry.uid ?? key), entry]));
        const originals = Array.isArray(data.originalData?.entries) ? data.originalData.entries : [];
        const mirrors = new Map(originals.map(entry => [String(entry.uid ?? entry.id), entry]));
        let changed = false;
        for (const next of entries) {
            const key = String(next.uid), before = originalById.get(key);
            if (!before) throw new Error('世界书条目已变化，请重新搜索。');
            for (const [field, native] of [['name', 'comment'], ['content', 'content']]) {
                if (next[field] === before[field]) continue;
                const live = liveById.get(key);
                if (!live || (live[native] ?? '') !== before[field] || typeof next[field] !== 'string') {
                    throw new Error('世界书条目已变化，请重新搜索：' + name);
                }
                live[native] = next[field];
                const mirror = mirrors.get(key);
                if (mirror) mirror[native] = next[field];
                changed = true;
            }
        }
        if (!changed) return;
        checkActive();
        if (!getWorldbookNames().includes(name)) throw new Error('世界书已移除，请重新搜索：' + name);
        const ctx = getHost();
        await (ctx.saveWorldInfo ?? worldModule.saveWorldInfo)(name, data, true);
        await reloadEditor(name, false);
    }
    const manager = () => getHost().getPresetManager('openai');
    const getLoadedPresetName = () => manager().getSelectedPresetName();
    function getPresetNames() {
        const names = manager().getPresetList().preset_names;
        return Array.isArray(names) ? [...names] : Object.keys(names);
    }
    function nativePreset(name) {
        const raw = name === 'in_use' ? getHost().chatCompletionSettings : manager().getCompletionPresetByName(name);
        if (!raw) throw new Error('找不到对话补全预设：' + name);
        return raw;
    }
    function getPreset(name) { return presetView(nativePreset(name)); }
    async function updatePresetWith(name, update) {
        checkActive();
        let promptManager;
        if (name === 'in_use') {
            promptManager = getHost().openai?.promptManager ?? (await import('/scripts/openai.js')).promptManager;
            checkActive();
        }
        const raw = nativePreset(name), original = presetView(raw);
        const changes = promptChanges(original, update(structuredClone(original)));
        if (!changes.size) return;
        const prompts = patchPrompts(raw, changes);
        if (name === 'in_use') {
            raw.prompts = prompts;
            getHost().saveSettingsDebounced();
            await promptManager?.render(false);
        } else {
            // The default updateList selects the saved preset and overwrites the editor.
            // Keep the saved list and the current working settings independent.
            const presets = manager();
            await presets.savePreset(name, { ...raw, prompts }, { skipUpdate: true });
            const saved = presets.getCompletionPresetByName(name);
            if (saved) saved.prompts = patchPrompts(saved, changes);
        }
    }
    return {
        ready, getPersonaIds, getPersona, updatePersonaWith,
        getWorldbookNames, getWorldbook, replaceWorldbook, reloadEditor, openWorldbookEntry, getCharWorldbookNames,
        getGlobalWorldbookNames: () => [...(worldModule?.selected_world_info ?? [])],
        getChatWorldbookName: () => getHost().chatMetadata?.world_info ?? '',
        getPresetNames, getLoadedPresetName, getPreset, updatePresetWith,
    };
}
