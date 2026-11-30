import { getHost, notify } from './host.js';

// 世界书自动回写：原作日尧（首发尾巴镇）；经授权重新适配 TT。
export function matchesSavedLorebook(saved, embedded, name) {
    if (embedded?.name !== name || !Array.isArray(embedded.entries)
        || !saved?.entries || typeof saved.entries !== 'object') return false;
    const entries = Object.entries(saved.entries);
    if (entries.length !== embedded.entries.length) return false;
    const expected = new Map(entries.map(([key, item]) => [String(item?.uid ?? key), String(item?.content ?? '')]));
    return expected.size === entries.length && embedded.entries.every(item => {
        const id = String(item?.id);
        if (!expected.has(id) || expected.get(id) !== String(item?.content ?? '')) return false;
        expected.delete(id);
        return true;
    });
}

export function installLorebookEmbed() {
    if (!globalThis.__TAURITAVERN_HOST__) {
        notify('世界书自动回写目前仅支持 TauriTavern。', 'warning');
        return () => {};
    }
    const { eventSource, eventTypes } = getHost();
    const pending = new Map();
    let disposed = false;
    let timer;
    let inFlight = false;

    const current = () => {
        const context = getHost();
        const char = context.characters?.[context.characterId];
        const name = char?.data?.extensions?.world;
        return char?.avatar && name ? { avatar: char.avatar, name } : null;
    };
    const isCurrent = ({ avatar, name }) => {
        const active = current();
        return !disposed && active?.avatar === avatar && active.name === name;
    };
    async function request(path, body) {
        const response = await fetch(path, {
            method: 'POST', headers: getHost().getRequestHeaders(), body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error('酒馆返回 HTTP ' + response.status);
        return response.json();
    }
    function updateEmbeddedInMemory(avatar, name, book) {
        const context = getHost();
        const char = context.characters?.[context.characterId];
        if (char?.avatar !== avatar || char.data?.extensions?.world !== name) return;
        char.data.character_book = book;
        const embedIn = raw => {
            try {
                const card = JSON.parse(raw);
                if (card.data?.extensions?.world === name) {
                    card.data.character_book = book;
                    return JSON.stringify(card);
                }
            } catch { /* Leave unrelated or invalid form data untouched. */ }
            return raw;
        };
        const previous = char.json_data;
        if (typeof previous === 'string') char.json_data = embedIn(previous);
        const form = document.getElementById('form_create');
        const field = form?.querySelector('#character_json_data');
        const jq = window.jQuery ?? window.$;
        const editingId = jq?.('#set_character_world').data('chid');
        if (field?.value && form.getAttribute('actiontype') === 'editcharacter'
            && form.querySelector('#character_world')?.value === name
            && (field.value === previous || (editingId != null && String(editingId) === String(context.characterId)))) {
            field.value = embedIn(field.value);
        }
    }
    async function sync(manual = false) {
        if (inFlight) {
            if (manual) notify('正在回写，等这次完成后再试。');
            return;
        }
        const target = current();
        if (!target) {
            if (manual) notify('先打开已绑定世界书的角色卡。', 'warning');
            return;
        }
        let saved = pending.get(target.avatar);
        if (!manual && saved?.name !== target.name) return;
        inFlight = true;
        try {
            if (saved?.name !== target.name) {
                const data = await request('/api/worldinfo/get', { name: target.name });
                saved = { name: target.name, data };
            }
            if (!isCurrent(target)) return;
            const exported = await request('/api/characters/export', { avatar_url: target.avatar, format: 'json' });
            const data = exported?.data;
            const book = data?.character_book;
            if (!isCurrent(target)) return;
            if (data?.extensions?.world !== target.name || !matchesSavedLorebook(saved.data, book, target.name)) {
                throw new Error('未确认导出的世界书是最新版本，未覆盖角色卡。');
            }
            const result = await request('/api/characters/merge-attributes', { avatars: [target.avatar], data: { data: { character_book: book } } });
            if (!result.updated?.includes(target.avatar)) throw new Error('酒馆没有更新这张角色卡。');
            if (pending.get(target.avatar) === saved) pending.delete(target.avatar);
            if (isCurrent(target)) {
                updateEmbeddedInMemory(target.avatar, target.name, book);
                if (manual) notify('已更新角色卡内嵌的世界书。', 'success');
            }
        } catch (error) {
            console.error('[千机伞] 世界书回写失败', error);
            if (isCurrent(target)) notify(error.message, 'warning');
        } finally {
            inFlight = false;
            const active = current();
            const next = active && pending.get(active.avatar);
            if (!disposed && next && next !== saved && next.name === active.name) schedule();
        }
    }
    function schedule() {
        clearTimeout(timer);
        timer = setTimeout(() => void sync(), 500);
    }
    function worldUpdated(name, data) {
        if (!name || !data?.entries || typeof data.entries !== 'object') return;
        const saved = { name, data };
        for (const char of getHost().characters ?? []) {
            if (char?.avatar && char.data?.extensions?.world === name) pending.set(char.avatar, saved);
        }
        if (current()?.name === name) schedule();
    }
    const events = [[eventTypes.WORLDINFO_UPDATED, worldUpdated], [eventTypes.CHAT_CHANGED, schedule],
        [eventTypes.CHARACTER_EDITOR_OPENED, schedule]].filter(([event]) => Boolean(event));
    for (const [event, handler] of events) eventSource.on(event, handler);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'menu_button fa-solid fa-file-arrow-down';
    button.title = '立即把世界书回写到当前角色卡';
    button.setAttribute('aria-label', button.title);
    button.addEventListener('click', () => void sync(true));
    document.getElementById('world_popup_delete')?.after(button);
    return () => {
        disposed = true;
        clearTimeout(timer);
        pending.clear();
        for (const [event, handler] of events) eventSource.removeListener(event, handler);
        button.remove();
    };
}
