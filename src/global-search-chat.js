import { getHost } from './host.js';

const cardInputs = {
    description: 'description_textarea', personality: 'personality_textarea', scenario: 'scenario_pole',
    first_mes: 'firstmessage_textarea', mes_example: 'mes_example_textarea', creator_notes: 'creator_notes_textarea',
    system_prompt: 'system_prompt_textarea', post_history_instructions: 'post_history_instructions_textarea',
    alternate_greetings: null, tags: 'tags_textarea',
};

function isCurrent(source, host = getHost()) {
    const chatId = String(host.getCurrentChatId?.() ?? host.chatId ?? '').replace(/\.jsonl$/i, '');
    if (!source || !chatId || chatId !== source.chatId) return false;
    if (source.sourceType === 'group') return String(host.groupId ?? '') === String(source.groupId);
    return !host.groupId && host.characters?.[host.characterId]?.avatar === source.avatar;
}

function chatAddress(source, brief) {
    if (source.sourceType === 'group') return { id: source.chatId };
    return { file_name: source.chatId, avatar_url: source.avatar || brief?.avatar_url, ch_name: source.ownerName };
}

function cardValue(card, field) {
    if (field === 'creator_notes') return card.creatorcomment ?? card.data?.creator_notes ?? '';
    return card.data?.[field] ?? card[field] ?? '';
}

function updateCard(card, field, value) {
    card[field] = value;
    if (card.data) card.data[field] = value;
    if (field === 'creator_notes') card.creatorcomment = value;
}

function sameValue(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
}

// Editing text invalidates provider-specific continuation metadata, as in TT's native message editor.
function editedExtra(extra) {
    if (!extra || (!Object.hasOwn(extra, 'reasoning_signature') && !Object.hasOwn(extra, 'native'))) return extra;
    const copy = { ...extra };
    delete copy.reasoning_signature;
    delete copy.native;
    return copy;
}

function activeSwipe(message) {
    if (!Array.isArray(message.swipes)) return -1;
    if (Number.isInteger(message.swipe_id)) return message.swipe_id;
    return message.swipes.indexOf(message.mes);
}

export function createSearchChatAdapter(signal) {
    function check() {
        if (signal?.aborted) throw signal.reason ?? new DOMException('已取消', 'AbortError');
    }

    async function post(url, body, label, read = true) {
        check();
        const response = await fetch(url, {
            method: 'POST', headers: getHost().getRequestHeaders(), body: JSON.stringify(body), cache: 'no-cache', signal,
        });
        check();
        if (!response.ok) throw new Error(label + '失败（HTTP ' + response.status + '）');
        if (read) {
            const data = await response.json();
            check();
            return data;
        }
    }

    function getLastMessageId() {
        check();
        return getHost().chat.length - 1;
    }

    function getChatMessages(range, options = {}) {
        check();
        const chat = getHost().chat;
        const last = chat.length - 1;
        const rangeMatch = /^(-?\d+)(?:-(-?\d+))?$/.exec(String(range).replaceAll('{{lastMessageId}}', String(last)));
        if (!rangeMatch) throw new Error('聊天楼层范围无效。');
        const toIndex = raw => Number(raw) < 0 ? chat.length + Number(raw) : Number(raw);
        const from = Math.max(0, toIndex(rangeMatch[1]));
        const to = Math.min(last, toIndex(rangeMatch[2] ?? rangeMatch[1]));
        const messages = [];
        for (let id = from; id <= to; id++) {
            const item = chat[id];
            const result = {
                message_id: id, message: item.mes, name: item.name, send_date: item.send_date ?? item.extra?.send_date,
                role: item.is_user ? 'user' : item.is_system ? 'system' : 'assistant', swipe_id: item.swipe_id,
            };
            if (options.include_swipes) result.swipes = item.swipes?.slice();
            messages.push(result);
        }
        return messages;
    }

    async function setChatMessages(changes, options, source) {
        check();
        const tt = globalThis.__TAURITAVERN_HOST__ ? await import('/script.js') : null;
        check();
        const host = getHost();
        if (!isCurrent(source, host)) throw new Error('当前聊天已切换，请重新搜索。');
        if (tt?.isGenerating?.() || globalThis.document?.body.matches('[data-generating="true"],[data-swiping="true"]')) {
            throw new Error('请先结束生成或切换候选回复，再替换当前聊天。');
        }
        const staged = changes.map(change => {
            const id = change.message_id;
            const message = host.chat[id];
            if (!Number.isInteger(id) || !message || typeof change.original !== 'string'
                || typeof change.message !== 'string' || message.mes !== change.original
                || (message.swipe_id ?? null) !== (change.swipeId ?? null)) {
                throw new Error('第 ' + id + ' 层的文字或候选回复已改变，请重新搜索。');
            }
            return { id, message, change, swipe: activeSwipe(message), undo: [] };
        });
        if (!staged.length) return;
        const undoMetadata = [];
        function assign(target, key, value, undo) {
            if (target[key] === value) return;
            const original = target[key];
            const present = Object.hasOwn(target, key);
            undo.push(() => {
                if (target[key] !== value) return;
                if (present) target[key] = original;
                else delete target[key];
            });
            target[key] = value;
        }
        try {
            if (host.chatMetadata) assign(host.chatMetadata, 'tainted', true, undoMetadata);
            for (const { message, change, swipe, undo } of staged) {
                assign(message, 'mes', change.message, undo);
                assign(message, 'extra', editedExtra(message.extra), undo);
                if (swipe >= 0 && swipe < message.swipes.length) {
                    assign(message.swipes, swipe, change.message, undo);
                    const info = message.swipe_info?.[swipe];
                    if (info) assign(info, 'extra', editedExtra(info.extra), undo);
                }
            }
            await host.saveChat();
        } catch (error) {
            for (const { undo } of staged) for (const restore of undo.reverse()) restore();
            for (const restore of undoMetadata) restore();
            throw error;
        }
        for (const { id, message } of staged) {
            check();
            if (!isCurrent(source) || getHost().chat[id] !== message) break;
            if (host.eventTypes?.MESSAGE_EDITED) await host.eventSource?.emit(host.eventTypes.MESSAGE_EDITED, id);
            if (!isCurrent(source) || getHost().chat[id] !== message) break;
            if (options?.refresh !== 'none') host.updateMessageBlock?.(id, message);
            if (!host.eventTypes?.MESSAGE_UPDATED) continue;
            if (tt?.finalizeMessageContent) await tt.finalizeMessageContent(id, host.eventTypes.MESSAGE_UPDATED);
            else await host.eventSource?.emit(host.eventTypes.MESSAGE_UPDATED, id);
        }
    }

    async function getChatHistoryBrief(avatar) {
        const data = await post('/api/characters/chats', { avatar_url: avatar, simple: true }, '读取聊天列表');
        if (!data || typeof data !== 'object' || data.error) throw new Error('聊天列表格式无效。');
        return Object.values(data).filter(item => typeof item?.file_name === 'string');
    }

    async function getCharacter(avatar) {
        const card = await post('/api/characters/get', { avatar_url: avatar }, '读取角色卡');
        if (!card || card.avatar !== avatar) throw new Error('读取的角色卡已改变，请重新搜索。');
        return card;
    }

    async function fetchRawChat(source, brief) {
        const group = source.sourceType === 'group';
        const raw = await post(group ? '/api/chats/group/get' : '/api/chats/get', chatAddress(source, brief), '读取聊天');
        if (!Array.isArray(raw)) throw new Error('聊天记录格式无效。');
        return raw;
    }

    async function saveStoredChat(resource) {
        const { source, raw, original } = resource;
        const fresh = await fetchRawChat(source);
        check();
        const before = typeof original === 'string' ? JSON.parse(original) : original;
        if (isCurrent(source) || !Array.isArray(before) || original === raw || !Array.isArray(raw)
            || fresh.length !== before.length || raw.length !== before.length
            || fresh.some((record, index) => !sameValue(record, before[index]))) {
            throw new Error('聊天「' + source.chatId + '」已改变或已打开，请重新搜索。');
        }
        for (let index = 0; index < raw.length; index++) {
            const message = raw[index];
            if (fresh[index]?.mes === message.mes) continue;
            if (message.extra) message.extra = editedExtra(message.extra);
            const info = message.swipe_info?.[activeSwipe(message)];
            if (info?.extra) info.extra = editedExtra(info.extra);
        }
        const group = source.sourceType === 'group';
        await post(group ? '/api/chats/group/save' : '/api/chats/save',
            { ...chatAddress(source), chat: raw, force: false }, '保存聊天', false);
    }

    async function writeCardField(plan) {
        const { avatar, field, value, original } = plan;
        if (!Object.hasOwn(cardInputs, field)) throw new Error('该角色卡字段仅可搜索。');
        const fresh = await getCharacter(avatar);
        check();
        if (!sameValue(cardValue(fresh, field), original)) throw new Error('角色卡的' + plan.label + '已改变，请重新搜索。');
        const doc = globalThis.document;
        const formShowsCard = () => doc?.getElementById('avatar_url_pole')?.value === avatar;
        const input = formShowsCard() && cardInputs[field] && doc.getElementById(cardInputs[field]);
        const formValue = entry => Array.isArray(entry) ? entry.join(', ') : entry;
        if (input && input.value !== formValue(original)) throw new Error('角色卡编辑器中的' + plan.label + '已改变，请重新搜索。');
        const update = { avatar, [field]: value, data: { [field]: value } };
        if (field === 'creator_notes') update.creatorcomment = value;
        await post('/api/characters/merge-attributes', update, '保存角色卡', false);
        check();
        const cached = getHost().characters?.find(card => card.avatar === avatar);
        for (const target of new Set([plan.card, cached].filter(Boolean))) {
            updateCard(target, field, value);
            if (typeof target.json_data === 'string' && target.json_data) {
                const raw = JSON.parse(target.json_data);
                updateCard(raw, field, value);
                target.json_data = JSON.stringify(raw);
            }
        }
        if (input && formShowsCard() && input.value === formValue(original)) input.value = formValue(value);
        if (formShowsCard()) {
            const rawInput = doc.getElementById('character_json_data');
            if (rawInput?.value) {
                const formCard = JSON.parse(rawInput.value);
                updateCard(formCard, field, value);
                rawInput.value = JSON.stringify(formCard);
            }
        }
    }

    return { getLastMessageId, getChatMessages, setChatMessages, getChatHistoryBrief, getCharacter, fetchRawChat, saveStoredChat, writeCardField };
}
