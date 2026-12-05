import { getHost, notify } from './host.js';
import { navigateToChatFloor, scrollToChatBottom } from './chat-navigation.js';
import { createSearchChatAdapter } from './global-search-chat.js';
import { createSearchSettingsAdapter } from './global-search-settings.js';
import { readPanelViewport } from './viewport.js';
import { bindOutsideClose } from './home-window.js';
import { globalSearchCss } from './global-search-style.js';
import { escapeHtml, highlightSearchText, makeSearchSnippet } from './global-search-highlight.js';

// Adapted with permission from the supplied 全局搜索与替换 script.
const SCRIPT_KEY = 'qjs-global-search';
const PANEL_ID = SCRIPT_KEY + '-panel';
const DETAIL_ID = SCRIPT_KEY + '-detail';
const STYLE_ID = SCRIPT_KEY + '-style';
const RESULT_LIMIT_STEP = 40;

export function installGlobalSearch() {
  const hostDocument = document, $ = window.jQuery;
  const $host = selector => $(selector, hostDocument);
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const { getLastMessageId, getChatMessages, setChatMessages, getChatHistoryBrief, getCharacter,
    fetchRawChat: readStoredChat, saveStoredChat, writeCardField } = createSearchChatAdapter(signal);
  const { ready, getPersonaIds, getPersona, updatePersonaWith, getWorldbookNames, getWorldbook,
    getCharWorldbookNames, getChatWorldbookName, getGlobalWorldbookNames, replaceWorldbook, getPresetNames,
    getLoadedPresetName, getPreset, updatePresetWith, reloadEditor, openWorldbookEntry } = createSearchSettingsAdapter(signal);
  const state = { busy: false, displayLimit: RESULT_LIMIT_STEP, results: [], lastSearch: null, cache: new Map() };
  let viewportListeners, releaseBackdrop, returnFocus, cacheChat, detailTrigger, listScroll = 0;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const getContext = getHost;

  const stripJsonl = fileName => String(fileName ?? '').replace(/\.jsonl$/i, '');
  const normalizeText = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();

  function boundedLevenshtein(left, right, maximum) {
    if (Math.abs(left.length - right.length) > maximum) return maximum + 1;
    const tooFar = maximum + 1;
    let previous = Array.from({ length: right.length + 1 }, (_, index) => Math.min(index, tooFar));
    let current = new Array(right.length + 1).fill(tooFar);
    for (let row = 1; row <= left.length; row += 1) {
      const first = Math.max(1, row - maximum), last = Math.min(right.length, row + maximum);
      current[first - 1] = first === 1 ? row : tooFar;
      if (last < right.length) current[last + 1] = tooFar;
      let rowMinimum = current[first - 1];
      for (let column = first; column <= last; column += 1) {
        const substitutionCost = left[row - 1] === right[column - 1] ? 0 : 1;
        const value = Math.min(current[column - 1] + 1, previous[column] + 1, previous[column - 1] + substitutionCost);
        current[column] = value;
        rowMinimum = Math.min(rowMinimum, value);
      }
      if (rowMinimum > maximum) return maximum + 1;
      [previous, current] = [current, previous];
    }
    return previous[right.length];
  }

  function fuzzyScore(haystack, needle) {
    if (!needle || !haystack) return null;
    if (haystack.includes(needle)) return 1;
    if (needle.length < 2) return null;
    const maximumDistance = needle.length <= 3 ? 1 : needle.length <= 7 ? 2 : Math.min(6, Math.ceil(needle.length * 0.25));
    const minimumScore = needle.length <= 3 ? 0.5 : 0.65;
    const candidates = new Set();
    const anchors = [...new Set([0, Math.floor((needle.length - 1) / 2), needle.length - 1])]
      .sort((a, b) => haystack.split(needle[a]).length - haystack.split(needle[b]).length);
    for (const needlePosition of anchors) {
      let foundAt = haystack.indexOf(needle[needlePosition]);
      let matches = 0;
      while (foundAt !== -1 && matches < 150 && candidates.size < 600) {
        const expectedStart = foundAt - needlePosition;
        for (let offset = -maximumDistance; offset <= maximumDistance; offset += 1) {
          const start = expectedStart + offset;
          if (start >= 0 && start < haystack.length) candidates.add(start);
        }
        matches += 1;
        foundAt = haystack.indexOf(needle[needlePosition], foundAt + 1);
      }
    }
    if (!candidates.size && haystack.length <= 500) {
      for (let start = 0; start < haystack.length && candidates.size < 450; start += 1) candidates.add(start);
    }
    let bestScore = 0;
    for (const start of candidates) {
      for (let delta = -maximumDistance; delta <= maximumDistance; delta += 1) {
        const length = needle.length + delta;
        if (length < 1 || start + length > haystack.length) continue;
        const candidate = haystack.slice(start, start + length);
        const distance = boundedLevenshtein(needle, candidate, maximumDistance);
        if (distance <= maximumDistance) bestScore = Math.max(bestScore, 1 - distance / Math.max(needle.length, candidate.length));
      }
    }
    return bestScore >= minimumScore ? bestScore : null;
  }

  function exactScore(haystack, needle) {
    return needle && haystack.includes(needle) ? 1 : null;
  }

  function roleLabel(message) {
    if (message?.role === 'user' || message?.is_user === true) return '用户';
    if (message?.role === 'system' || message?.is_system === true) return '系统';
    return '角色';
  }

  function currentSource() {
    const context = getContext();
    const chatId = stripJsonl(context.getCurrentChatId?.() ?? context.chatId ?? '');
    if (context.groupId) {
      const group = (context.groups ?? []).find(item => String(item.id) === String(context.groupId));
      return { sourceType: 'group', groupId: String(context.groupId), avatar: '', ownerName: String(group?.name ?? '群聊'), chatId, chatName: chatId };
    }
    const character = context.characters?.[Number(context.characterId)];
    return { sourceType: 'character-chat', groupId: '', avatar: String(character?.avatar ?? ''), ownerName: String(character?.name ?? context.name2 ?? '当前角色'), chatId, chatName: chatId };
  }

  function chatRecord(message, messageId, source, resource, rawIndex = null) {
    const actualId = Number(message?.message_id ?? messageId);
    return {
      ...source, recordType: 'chat', text: String(message?.message ?? message?.mes ?? ''), messageId: actualId,
      swipeId: message?.swipe_id,
      speaker: String(message?.name ?? roleLabel(message)), role: roleLabel(message), date: message?.send_date ?? message?.extra?.send_date ?? '',
      resource, rawIndex, key: `chat:${source.sourceType}:${source.groupId || source.avatar}:${source.chatId}:${actualId}`,
    };
  }

  function isCurrentChat(source) {
    const current = currentSource();
    return current.sourceType === source.sourceType
      && (source.sourceType === 'group' ? current.groupId === source.groupId : current.avatar === source.avatar)
      && current.chatId === source.chatId;
  }

  async function loadCurrentChatRecords() {
    const source = currentSource();
    if (getLastMessageId() < 0) return [];
    const resource = { kind: 'live-chat', source };
    return getChatMessages('0-{{lastMessageId}}', { include_swipes: false }).map((message, index) => chatRecord(message, index, source, resource));
  }

  async function fetchRawChat(source, brief = {}) {
    const raw = await readStoredChat(source, brief);
    if (!Array.isArray(raw)) return [];
    const resource = { kind: 'stored-chat', source, raw };
    // Both hosts reserve the first JSONL record for chat metadata.
    return raw.slice(1).map((message, index) => chatRecord(message, index, source, resource, index + 1));
  }

  async function mapWithConcurrency(items, concurrency, worker) {
    const output = new Array(items.length);
    let cursor = 0, failure;
    async function runWorker() {
      while (cursor < items.length && !failure && !signal.aborted) {
        const index = cursor++;
        try { output[index] = await worker(items[index], index); }
        catch (error) { failure ??= error; }
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => runWorker()));
    signal.throwIfAborted();
    if (failure) throw failure;
    return output;
  }

  async function loadCharacterChats(character, progress) {
    const briefs = (await getChatHistoryBrief(character.avatar || character.name)) ?? [];
    progress?.(`正在读取「${character.name}」的 ${briefs.length} 个聊天…`);
    const chunks = await mapWithConcurrency(briefs, 2, async brief => {
      const chatId = stripJsonl(brief.file_name);
      const source = { sourceType: 'character-chat', groupId: '', avatar: String(character.avatar ?? ''), ownerName: String(character.name ?? brief.ch_name ?? '未知角色'), chatId, chatName: chatId };
      return isCurrentChat(source) ? [] : fetchRawChat(source, brief);
    });
    return chunks.flat();
  }

  async function loadCurrentCharacterChats(progress) {
    const context = getContext();
    if (context.groupId) throw new Error('当前打开的是群聊，无法确定“当前角色”');
    const character = context.characters?.[Number(context.characterId)];
    if (!character) throw new Error('当前没有选中角色卡');
    return loadCharacterChats({ name: String(character.name), avatar: String(character.avatar) }, progress);
  }

  async function loadGroupChats(group, progress) {
    const chatIds = [...new Set(Array.isArray(group.chats) ? group.chats.map(stripJsonl) : [])];
    progress?.(`正在读取群聊「${group.name ?? group.id}」的 ${chatIds.length} 个聊天…`);
    const chunks = await mapWithConcurrency(chatIds, 2, async chatId => {
      const source = { sourceType: 'group', groupId: String(group.id), avatar: '', ownerName: String(group.name ?? '未知群聊'), chatId, chatName: chatId };
      return isCurrentChat(source) ? [] : fetchRawChat(source);
    });
    return chunks.flat();
  }

  async function loadAllChats(progress) {
    const context = getContext();
    const characters = (context.characters ?? []).filter(item => item?.name && item?.avatar).map(item => ({ name: String(item.name), avatar: String(item.avatar) }));
    const groups = (context.groups ?? []).filter(item => item?.id && Array.isArray(item.chats));
    const items = [...characters.map(value => ({ kind: 'character', value })), ...groups.map(value => ({ kind: 'group', value }))];
    let completed = 0;
    const chunks = await mapWithConcurrency(items, 2, async item => {
      const records = item.kind === 'character' ? await loadCharacterChats(item.value, progress) : await loadGroupChats(item.value, progress);
      completed += 1;
      progress?.(`已读取 ${completed}/${items.length} 个角色或群聊…`);
      return records;
    });
    return chunks.flat();
  }

  const CARD_FIELDS = [
    ['name', '角色名称', false], ['description', '角色描述', true], ['personality', '性格', true],
    ['scenario', '场景', true], ['first_mes', '第一条消息', true], ['mes_example', '示例对话', true],
    ['creator_notes', '创作者注释', true], ['system_prompt', '系统提示词', true],
    ['post_history_instructions', '历史后指令', true], ['alternate_greetings', '备选开场白', true], ['tags', '标签', true],
  ];

  function effectiveCardField(card, field) {
    if (field === 'creator_notes') return card.creatorcomment ?? card.data?.creator_notes ?? '';
    return card.data?.[field] ?? card[field] ?? '';
  }

  function cardSummaries() {
    return (getContext().characters ?? []).filter(item => item?.name && item?.avatar)
      .map(item => ({ name: String(item.name), avatar: String(item.avatar) }));
  }

  async function loadCharacterCards(progress, selected = null) {
    const summaries = cardSummaries().filter(card => !selected || selected.has(card.avatar));
    const chunks = await mapWithConcurrency(summaries, 4, async (summary, index) => {
      progress?.(`正在读取角色卡 ${index + 1}/${summaries.length}：${summary.name}`);
      const card = await getCharacter(summary.avatar);
      const records = [];
      for (const [field, label, replaceable] of CARD_FIELDS) {
        const value = effectiveCardField(card, field);
        const values = Array.isArray(value) ? value : [value];
        values.forEach((text, fieldIndex) => {
          if (text === null || text === undefined || String(text) === '') return;
          records.push({
            recordType: 'character-card', sourceType: 'character-card', ownerName: String(card.name ?? summary.name), chatName: '角色卡',
            avatar: summary.avatar, field, fieldIndex, fieldLabel: label, speaker: label, role: replaceable ? '可替换' : '仅搜索',
            date: '', text: String(text), replaceable, card, key: `card:${summary.avatar}:${field}:${fieldIndex}`,
          });
        });
      }
      return records;
    });
    return chunks.flat();
  }

  function currentWorldbookNames() {
    const names = new Set();
    const $selected = $host('#world_editor_select option:selected');
    const selected = String($selected.text() || '').trim();
    if (String($selected.val() ?? '') !== '' && selected) names.add(selected);
    try { const chatBook = getChatWorldbookName('current'); if (chatBook) names.add(chatBook); } catch { /* 无当前聊天 */ }
    try {
      const books = getCharWorldbookNames('current');
      if (books?.primary) names.add(books.primary);
      for (const name of books?.additional ?? []) if (name) names.add(name);
    } catch { /* 无当前角色 */ }
    return [...names];
  }

  async function loadWorldbooks(names, fields, progress) {
    const uniqueNames = [...new Set(names.filter(Boolean))];
    const chunks = await mapWithConcurrency(uniqueNames, 4, async (worldbookName, index) => {
      progress?.(`正在读取世界书 ${index + 1}/${uniqueNames.length}：${worldbookName}`);
      const entries = await getWorldbook(worldbookName);
      const records = [];
      for (const entry of entries) {
        if (fields.has('name') && entry.name) records.push({
          recordType: 'worldbook', sourceType: 'worldbook', ownerName: worldbookName, chatName: `条目 UID ${entry.uid}`,
          worldbookName, uid: entry.uid, field: 'name', fieldLabel: '条目名称', speaker: entry.name, role: '条目名称', date: '',
          text: String(entry.name), entry, key: `worldbook:${worldbookName}:${entry.uid}:name`,
        });
        if (fields.has('content') && entry.content) records.push({
          recordType: 'worldbook', sourceType: 'worldbook', ownerName: worldbookName, chatName: `条目 UID ${entry.uid}`,
          worldbookName, uid: entry.uid, field: 'content', fieldLabel: '条目内容', speaker: entry.name || `UID ${entry.uid}`,
          role: '条目内容', date: '', text: String(entry.content), entry, key: `worldbook:${worldbookName}:${entry.uid}:content`,
        });
      }
      return records;
    });
    return chunks.flat();
  }

  const selectedValues = (root, className) => new Set([...root.querySelectorAll('.' + className + ':checked')].map(input => input.value));

  function selectedNames(root, kind) {
    const names = selectedValues(root, 'qjs-search-' + kind + '-name');
    if (!names.size) throw new Error('请至少选择一个' + pickerTitles[kind]);
    return names;
  }

  const pickerTitles = { card: '角色卡', user: 'User', world: '世界书', preset: '预设' };
  const pickerScopes = { card: 'selected-cards', user: 'selected-users', world: 'selected-worldbooks', preset: 'selected-presets' };

  function selectedScopes(root) {
    const scopes = selectedValues(root, 'qjs-search-scope');
    for (const [kind, scope] of Object.entries(pickerScopes)) {
      if (selectedValues(root, 'qjs-search-' + kind + '-name').size) scopes.add(scope);
    }
    return scopes;
  }

  function pickerOptions(kind) {
    if (kind === 'card' || kind === 'user') {
      const items = kind === 'card'
        ? cardSummaries().map(card => [card.avatar, card.name])
        : getPersonaIds().map(id => [id, getPersona(id).name || id]);
      const counts = new Map();
      for (const [, name] of items) counts.set(name, (counts.get(name) || 0) + 1);
      return items.map(([id, name]) => [id, counts.get(name) > 1 ? name + '（' + id + '）' : name]);
    }
    const names = kind === 'world' ? getWorldbookNames() : getPresetNames();
    return names.map(name => [name, name]);
  }

  function loadUserRecords(ids, fields) {
    const records = [];
    for (const id of ids) {
      const user = getPersona(id);
      for (const field of fields) {
        if (!user[field]) continue;
        records.push({recordType: 'user', userId: id, ownerName: user.name || id, field,
          fieldLabel: field === 'name' ? 'User 名称' : 'User 设定', speaker: id, role: 'User',
          text: user[field], key: JSON.stringify(['user', id, field])});
      }
    }
    return records;
  }

  function pickerMarkup(kind) {
    const title = pickerTitles[kind];
    return `<dialog class="qjs-search-picker" data-kind="${kind}" aria-label="选择${title}">
      <h3>选择${title}</h3>
      <input class="qjs-search-picker-query" type="text" aria-label="搜索${title}名称" placeholder="搜索${title}名称…" autocomplete="off" autofocus>
      <div class="qjs-search-picker-list"></div>
      <p class="qjs-search-picker-empty" hidden></p>
      <footer><span class="qjs-search-picker-count" aria-live="polite"></span><button class="qjs-search-picker-done" type="button" aria-label="完成选择" title="完成选择"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m4.75 12.25 4.75 4.75 9.75-10"/></svg></button></footer>
    </dialog>`;
  }

  function clearScopeSelection(box, dialog) {
    const checked = [...box.querySelectorAll('.qjs-search-scope:checked'), ...dialog.querySelectorAll('input:checked')];
    if (!checked.length) return;
    for (const input of checked) input.checked = false;
    updatePickerCount(dialog);
    invalidateLastSearch();
  }

  function updateScopeCount(box) {
    const kind = box.querySelector('.qjs-search-picker-open').dataset.kind;
    const direct = box.querySelectorAll('.qjs-search-scope:checked').length;
    const count = direct + selectedValues(box.closest('.qjs-search-scope-section'), 'qjs-search-' + kind + '-name').size;
    const clear = box.querySelector('.qjs-search-scope-clear');
    if (clear) clear.hidden = count === 0;
  }

  function updatePickerCount(dialog) {
    const count = dialog.querySelectorAll('.qjs-search-picker-list input:checked').length;
    dialog.querySelector('.qjs-search-picker-count').textContent = '已选 ' + count + ' 项';
    const button = dialog.closest('.qjs-search-scope-section').querySelector('.qjs-search-picker-open[data-kind="' + dialog.dataset.kind + '"]');
    button.querySelector('span').textContent = count ? '（已选 ' + count + '）' : '（可多选）';
    updateScopeCount(button.closest('.qjs-search-scope-box'));
  }

  function filterPicker(dialog) {
    const query = dialog.querySelector('.qjs-search-picker-query').value.trim().toLocaleLowerCase();
    const rows = dialog.querySelectorAll('.qjs-search-picker-list label');
    let visible = 0;
    for (const row of rows) {
      row.hidden = !row.textContent.toLocaleLowerCase().includes(query);
      if (!row.hidden) visible++;
    }
    const empty = dialog.querySelector('.qjs-search-picker-empty');
    empty.hidden = visible > 0;
    empty.textContent = dialog.dataset.error || (rows.length ? '没有匹配的名称' : '没有可选项目');
  }

  function refreshPicker(root, kind, open = false) {

    const dialog = root.querySelector('dialog[data-kind="' + kind + '"]');
    const list = dialog.querySelector('.qjs-search-picker-list');
    const previous = selectedValues(root, 'qjs-search-' + kind + '-name');
    if (!open && !previous.size) return;
    try {
      const options = hostDocument.createDocumentFragment();
      for (const [id, name] of pickerOptions(kind)) {
        const row = hostDocument.createElement('label');
        const input = hostDocument.createElement('input');
        input.type = 'checkbox';
        input.className = 'qjs-search-' + kind + '-name';
        input.value = id;
        input.checked = previous.has(id);
        row.append(input, hostDocument.createTextNode(name));
        options.append(row);
      }
      list.replaceChildren(options);
      delete dialog.dataset.error;
    } catch (error) {
      list.replaceChildren();
      dialog.dataset.error = '无法读取列表：' + (error.message ?? error);
    }
    const query = dialog.querySelector('.qjs-search-picker-query');
    query.value = '';
    filterPicker(dialog);
    updatePickerCount(dialog);
    if (open && !dialog.open) {
      dialog.showModal();
      const release = bindOutsideClose({ target: dialog, panel: dialog, nativeDialog: true,
        close: () => dialog.close() });
      dialog.addEventListener('close', release, { once: true });
      query.focus();
    }
  }

  function loadPresetRecords(names, fields, progress) {
    const records = [];
    for (const name of names) {
      const ownerName = name === 'in_use' ? '当前预设 · ' + getLoadedPresetName() : name;
      progress?.('正在读取预设：' + ownerName);
      const preset = getPreset(name);
      for (const group of ['prompts', 'prompts_unused']) {
        for (const entry of preset[group] ?? []) {
          for (const field of fields) {
            if (typeof entry[field] !== 'string' || !entry[field]) continue;
            records.push({
              recordType: 'preset', presetName: name, ownerName, group, promptId: entry.id, field,
              speaker: entry.name || entry.id, role: group === 'prompts_unused' ? '未使用条目' : '预设条目',
              fieldLabel: field === 'name' ? '条目名称' : '条目内容', text: entry[field],
              key: JSON.stringify(['preset', name, group, entry.id, field]),
            });
          }
        }
      }
    }
    return records;
  }

  function searchTerms() {
    const panel = hostDocument.getElementById(PANEL_ID);
    const mainScope = panel.querySelector('.qjs-search-main-scope');
    const terms = [{term: panel.querySelector('.qjs-search-query').value.trim(), root: mainScope}];
    for (const row of panel.querySelectorAll('.qjs-search-filter-row:not(.is-disabled)')) {
      const term = row.querySelector('.qjs-search-filter').value.trim();
      if (!term) continue;
      const scope = row.querySelector('.qjs-search-scope-section');
      terms.push({term, root: selectedScopes(scope).size ? scope : mainScope});
    }
    return terms;
  }

  function scopeSignature(root) {
    const scopes = [...selectedScopes(root)].sort().join('|');
    const worldFields = [...selectedValues(root, 'qjs-search-world-field')].sort().join('|');

    return JSON.stringify([scopes, worldFields, [...selectedValues(root, 'qjs-search-preset-field')].sort(),
      ...Object.keys(pickerTitles).map(kind => [...selectedValues(root, 'qjs-search-' + kind + '-name')].sort()),
      selectedValues(root, 'qjs-search-scope').has('current-preset') && typeof getLoadedPresetName === 'function' ? getLoadedPresetName() : null]);
  }
  function searchSignature() {
    return JSON.stringify([currentSource(), $host(`#${PANEL_ID} .qjs-search-fuzzy`).prop('checked'),
      searchTerms().map(({term, root}) => [term, scopeSignature(root)])]);
  }

  function updateReplaceAvailability() {
    const query = String($host(`#${PANEL_ID} .qjs-search-query`).val() ?? '').trim();
    const canReplace = !state.busy
      && state.lastSearch?.replaceableMatchCount > 0
      && state.lastSearch.query === query
      && state.lastSearch.signature === searchSignature();
    $host(`#${PANEL_ID} .qjs-search-replace-button`).prop('disabled', !canReplace);
    const matches = state.lastSearch?.replaceableMatchCount;
    $host(`#${PANEL_ID} .qjs-search-replace-summary`).text(matches == null ? '' : matches + ' 处可替换');
    $host(`#${PANEL_ID} .qjs-search-replace-help`).text(matches == null
      ? '先搜索，再确认要替换的精确命中。'
      : matches ? '只替换主关键词的精确命中。留空会删除命中的文字。'
        : '当前结果没有可替换的精确命中。');
  }

  function updateSearchSummaries() {
    const $panel = $host('#' + PANEL_ID);
    for (const scope of $panel.find('.qjs-search-scope-section')) {
      const choices = [...scope.querySelectorAll('.qjs-search-scope:checked')].map(input => input.closest('label').textContent.trim());
      for (const [kind, name] of Object.entries(pickerTitles)) {
        const count = selectedValues(scope, 'qjs-search-' + kind + '-name').size;
        if (count) choices.push(`指定${name} ${count} 项`);
      }
      scope.querySelector('.qjs-search-scope-summary').textContent = choices.length > 2
        ? choices.slice(0, 2).join(' · ') + `等 ${choices.length} 项`
        : choices.join(' · ') || (scope.classList.contains('qjs-search-main-scope') ? '未选择' : '跟随主关键词');
    }
    const active = searchTerms().length - 1;
    const fuzzy = $panel.find('.qjs-search-fuzzy').prop('checked');
    const summaries = [active ? `${active} 个筛选词` : '', fuzzy ? '模糊匹配' : ''].filter(Boolean);
    $panel.find('.qjs-search-options-summary').text(summaries.join(' · '));
  }

  function invalidateLastSearch(showMessage = true) {
    state.lastSearch = null;
    updateSearchSummaries();
    updateReplaceAvailability();
    if (showMessage && state.results.length) setStatus('搜索条件已改变，请重新搜索后再替换。', 'warning');
  }

  async function cached(key, loader) {
    if (state.cache.has(key)) return state.cache.get(key);
    const value = await loader();
    state.cache.set(key, value);
    return value;
  }

  async function loadSelectedRecords(root, progress) {

    const scopes = selectedScopes(root);
    const worldFields = selectedValues(root, 'qjs-search-world-field');
    if (!scopes.size) throw new Error('请至少勾选一个搜索范围');
    const chunks = [];
    if (scopes.has('all-chats')) {
      chunks.push(await cached(JSON.stringify(['all-chats', currentSource()]), () => loadAllChats(progress)));
      chunks.push(await loadCurrentChatRecords());
    } else if (scopes.has('character-chats')) {
      chunks.push(await cached(JSON.stringify(['character-chats', currentSource()]), () => loadCurrentCharacterChats(progress)));
      chunks.push(await loadCurrentChatRecords());
    } else if (scopes.has('current-chat')) {
      chunks.push(await loadCurrentChatRecords());
    }
    if (scopes.has('character-cards') || scopes.has('selected-cards')) {
      const selected = scopes.has('character-cards') ? null : selectedNames(root, 'card');
      const key = selected ? JSON.stringify(['cards', [...selected].sort()]) : 'character-cards';
      chunks.push(await cached(key, () => loadCharacterCards(progress, selected)));
    }
    const userFields = ['name', 'description'].filter(field => scopes.has('user-' + field));
    if (userFields.length || scopes.has('selected-users')) {
      if (!userFields.length) throw new Error('请选择要搜索的 User 名称或 User 设定');
      const ids = scopes.has('selected-users') ? selectedNames(root, 'user') : getPersonaIds();
      chunks.push(loadUserRecords(ids, userFields));
    }

    const wantsWorldbooks = scopes.has('current-worldbooks') || scopes.has('global-worldbooks') || scopes.has('all-worldbooks') || scopes.has('selected-worldbooks');
    if (wantsWorldbooks && !worldFields.size) throw new Error('搜索世界书时，请勾选“条目名称”或“条目内容”');
    if (wantsWorldbooks) {
      const names = new Set();
      if (scopes.has('current-worldbooks')) currentWorldbookNames().forEach(name => names.add(name));
      if (scopes.has('global-worldbooks')) getGlobalWorldbookNames().forEach(name => names.add(name));
      if (scopes.has('all-worldbooks')) getWorldbookNames().forEach(name => names.add(name));
      if (scopes.has('selected-worldbooks')) selectedNames(root, 'world').forEach(name => names.add(name));
      const key = JSON.stringify(['worldbooks', [...names].sort(), [...worldFields].sort()]);
      chunks.push(await cached(key, () => loadWorldbooks([...names], worldFields, progress)));
    }
    if (scopes.has('current-preset') || scopes.has('all-presets') || scopes.has('selected-presets')) {
      const fields = selectedValues(root, 'qjs-search-preset-field');
      if (!fields.size) throw new Error('搜索预设时，请勾选“条目名称”或“条目内容”');
      const names = new Set(scopes.has('all-presets') ? getPresetNames() : []);
      if (scopes.has('selected-presets')) selectedNames(root, 'preset').forEach(name => names.add(name));
      if (scopes.has('current-preset')) names.add('in_use');
      chunks.push(loadPresetRecords(names, fields, progress));
    }
    const records = new Map();
    for (const record of chunks.flat()) records.set(record.key, record);
    return [...records.values()];
  }
  async function collectMatches(forceRefresh, matcher) {
    const chat = JSON.stringify(currentSource());
    if (forceRefresh || cacheChat !== chat) state.cache.clear();
    cacheChat = chat;
    const scopes = new Map();
    const candidates = new Map();
    for (const [index, {term, root}] of searchTerms().entries()) {
      signal.throwIfAborted();
      const needle = normalizeText(term);
      const signature = scopeSignature(root);
      if (!scopes.has(signature)) {
        try {
          scopes.set(signature, await loadSelectedRecords(root, message => setStatus(message)));
        } catch (error) {
          throw new Error('关键词「' + term + '」：' + (error.message ?? error));
        }
      }
      for (const record of scopes.get(signature)) {
        if (!candidates.has(record.key)) candidates.set(record.key, {record, terms: [], primary: index === 0});
        candidates.get(record.key).terms.push({ term, needle });
      }
    }
    const results = [];
    let checked = 0, sliceStarted = performance.now();
    for (const {record, terms, primary} of candidates.values()) {
      checked++;
      if (performance.now() - sliceStarted > 12) {
        await sleep(0);
        signal.throwIfAborted();
        sliceStarted = performance.now();
      }
      const text = normalizeText(record.text);
      const score = matcher(text, terms[0].needle);
      if (score === null || terms.some(({needle}, index) => index > 0 && matcher(text, needle) === null)) continue;
      results.push({...record, score, matchedTerms: terms.map(({term}) => term), primary});
    }
    if (chat !== JSON.stringify(currentSource())) throw new Error('当前聊天已切换，请重新搜索。');
    return {results, checked};
  }

  function setStatus(message, kind = '') { $host(`#${PANEL_ID} .qjs-search-status`).attr('data-kind', kind).text(message); }
  function setBusy(busy) {
    state.busy = busy;
    $host(`#${PANEL_ID}`).find('.qjs-search-search-button,.qjs-search-refresh-button,.qjs-search-jump-button,.qjs-search-bottom-button,.qjs-search-picker-open,.qjs-search-scope-clear,.qjs-search-query,.qjs-search-filter-add,.qjs-search-filter-row button,.qjs-search-filter-row:not(.is-disabled) input,input[type="checkbox"]').prop('disabled', busy);
    if (!busy) $host(`#${PANEL_ID} .qjs-search-filter-row.is-disabled`).find('input,.qjs-search-picker-open,.qjs-search-scope-clear').prop('disabled', true);
    $host(`#${PANEL_ID} .qjs-search-spinner`).toggle(busy);
    updateReplaceAvailability();
  }

  function resultLabels(result) {
    if (result.recordType === 'preset') return ['预设', result.fieldLabel];
    if (result.recordType === 'worldbook') return [`UID ${result.uid}`, result.fieldLabel];
    if (result.recordType === 'user') return ['User', result.fieldLabel];
    if (result.recordType === 'character-card') return ['角色卡', result.fieldLabel];
    return [result.chatName, `第 ${result.messageId} 层`];
  }

  function renderResults(start = 0) {
    const $panel = $host(`#${PANEL_ID}`);
    const results = $panel.find('.qjs-search-results')[0];
    const more = $panel.find('.qjs-search-more-button')[0];
    const visible = state.results.slice(start, state.displayLimit);
    if (!visible.length) {
      results.innerHTML = '<div class="qjs-search-empty">没有找到匹配内容。可修改关键词或扩大搜索范围。</div>';
      more.hidden = true;
      return;
    }
    const html = visible.map((result, index) => {
      const fuzzy = result.score < 1;
      const labels = resultLabels(result);
      const dateValue = result.date ? new Date(result.date) : null;
      const date = dateValue && !Number.isNaN(dateValue.getTime()) ? dateValue.toLocaleString() : String(result.date ?? '');
      return `<button class="qjs-search-result" type="button" data-result-index="${start + index}">
        <span class="qjs-search-result-head"><strong>${escapeHtml(result.ownerName)}</strong><span>${escapeHtml(labels[0])}</span><span>${escapeHtml(labels[1])}</span>${fuzzy ? `<span class="qjs-search-score">相似 ${Math.round(result.score * 100)}%</span>` : ''}</span>
        <span class="qjs-search-result-meta">${escapeHtml(result.speaker)} · ${escapeHtml(result.role)}${date ? ` · ${escapeHtml(date)}` : ''}</span>
        <span class="qjs-search-snippet">${makeSearchSnippet(result.text, result.matchedTerms)}</span></button>`;
    }).join('');
    if (start) results.insertAdjacentHTML('beforeend', html);
    else results.innerHTML = html;
    more.hidden = state.displayLimit >= state.results.length;
  }

  async function runSearch(forceRefresh = false, replaced = 0) {
    if (state.busy) return;
    const $panel = $host(`#${PANEL_ID}`);
    const query = String($panel.find('.qjs-search-query').val() ?? '').trim();
    const fuzzy = $panel.find('.qjs-search-fuzzy').prop('checked') === true;
    if (!query) { setStatus('请输入要搜索的关键词。', 'warning'); $panel.find('.qjs-search-query').trigger('focus'); return; }
    const mainScope = $panel.find('.qjs-search-main-scope')[0];
    if (!selectedScopes(mainScope).size) {
      mainScope.open = true;
      mainScope.querySelector('summary').focus();
      setStatus('请选择要搜索的范围。', 'warning');
      return;
    }
    $panel.find('.qjs-search-disclosure[open]').prop('open', false);
    const searchButton = $panel.find('.qjs-search-search-button')[0];
    if (hostDocument.activeElement !== searchButton) searchButton.focus({ preventScroll: true });
    $panel.find('.qjs-search-body')[0].scrollTop = 0;
    state.lastSearch = null;
    setBusy(true);
    state.results = [];
    state.displayLimit = RESULT_LIMIT_STEP;
    $panel.find('.qjs-search-results').html('<div class="qjs-search-empty">正在读取所选范围…</div>');
    $panel.find('.qjs-search-more-button').prop('hidden', true);
    setStatus('正在读取所选范围…');
    try {
      const {results, checked} = await collectMatches(forceRefresh, fuzzy ? fuzzyScore : exactScore);
      state.results = results;

      state.results.sort((a, b) => b.score - a.score);
      renderResults();
      const replaceableMatchCount = state.results.reduce((total, result) => total +
        (result.primary && result.replaceable !== false ? countMatches(result.text, query) : 0), 0);
      state.lastSearch = { query, signature: searchSignature(), replaceableMatchCount };
      const resultCount = `${state.results.length} 条结果`;
      const summary = replaced ? `已替换 ${replaced} 处 · 剩余 ${resultCount}` : `${resultCount} · 已搜索 ${checked} 项`;
      setStatus(summary, state.results.length || replaced ? 'success' : '');
    } catch (error) {
      if (signal.aborted) return;
      console.error(`[${SCRIPT_KEY}] 搜索失败`, error);
      setStatus(`${replaced ? `已替换 ${replaced} 处，刷新结果失败` : '搜索失败'}。${error?.message ?? error}`, 'error');
      $panel.find('.qjs-search-results').html('<div class="qjs-search-empty">无法完成搜索，请查看上方提示。</div>');
    } finally { if (!signal.aborted) setBusy(false); }
  }

  const literalRegex = query => new RegExp(String(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  function countMatches(text, query) {
    let count = 0;
    for (const match of String(text ?? '').matchAll(literalRegex(query))) count++;
    return count;
  }
  const replaceMatches = (text, query, replacement) => String(text ?? '').replace(literalRegex(query), () => replacement);

  async function confirmReplacement(query, replacement, count, records) {
    const counts = records.reduce((acc, item) => {
      const label = item.recordType === 'chat' ? '聊天' : item.recordType === 'character-card' ? '角色卡' : item.recordType === 'preset' ? '预设' : item.recordType === 'user' ? 'User' : '世界书';
      acc[label] = (acc[label] ?? 0) + countMatches(item.text, query);
      return acc;
    }, {});
    const summary = Object.entries(counts).map(([label, value]) => `${escapeHtml(label)}：${value} 处`).join('<br>');
    const context = getContext();
    const html = `<div id="${SCRIPT_KEY}-confirm-copy"><p>将把 <code>${escapeHtml(query)}</code> 替换为 <code>${escapeHtml(replacement) || '（空字符串）'}</code>。</p><p>${summary}</p><p><strong>共 ${count} 处。此操作会直接写回文件，请确认。</strong></p></div>`;
    if (context.callGenericPopup && context.POPUP_TYPE) {
      const pending = context.callGenericPopup(html, context.POPUP_TYPE.CONFIRM);
      const dialog = hostDocument.getElementById(SCRIPT_KEY + '-confirm-copy')?.closest('dialog');
      const cancel = dialog?.querySelector('.popup-button-cancel');
      const release = cancel && bindOutsideClose({ target: dialog, panel: dialog, nativeDialog: true,
        close: () => cancel.click() });
      try {
        const result = await pending;
        const affirmative = context.POPUP_RESULT?.AFFIRMATIVE;
        return result === true || (affirmative != null && result === affirmative);
      } finally { release?.(); }
    }
    return window.confirm(`确认替换 ${count} 处内容吗？`);
  }

  async function runReplace() {
    if (state.busy) return;
    const $panel = $host(`#${PANEL_ID}`);
    const query = String($panel.find('.qjs-search-query').val() ?? '').trim();
    const replacement = String($panel.find('.qjs-search-replacement').val() ?? '');
    if (!query) { setStatus('请先在搜索框输入要查找的文字。', 'warning'); return; }
    if (!state.lastSearch || state.lastSearch.replaceableMatchCount <= 0) {
      setStatus('请先点击“搜索”，并确认至少找到一条可精确替换的结果。', 'warning');
      return;
    }
    if (state.lastSearch.query !== query || state.lastSearch.signature !== searchSignature()) {
      invalidateLastSearch(false);
      setStatus('关键词或搜索范围已经改变，请重新搜索后再替换。', 'warning');
      return;
    }
    setBusy(true);
    setStatus('正在核对可替换内容…');
    let saved = 0, replaced = 0;
    try {
      const matcher = $panel.find('.qjs-search-fuzzy').prop('checked') ? fuzzyScore : exactScore;
      const {results} = await collectMatches(true, matcher);
      if (state.lastSearch?.signature !== searchSignature()) throw new Error('搜索条件已改变，请重新搜索。');
      const matched = results.filter(record => record.primary && record.replaceable !== false && countMatches(record.text, query) > 0);

      const count = matched.reduce((total, record) => total + countMatches(record.text, query), 0);
      if (!count) { setStatus('所选范围中没有可替换的精确匹配。模糊结果不会参与替换。', 'warning'); return; }
      if (!await confirmReplacement(query, replacement, count, matched)) { setStatus('已取消替换。'); return; }
      signal.throwIfAborted();
      if (state.lastSearch?.signature !== searchSignature()) throw new Error('搜索条件已改变，请重新搜索。');
      state.lastSearch = null;

      const liveChanges = [];
      let liveSource;
      const storedResources = new Map();
      const cardPlans = new Map();
      const worldbookPlans = new Map();
      const presetPlans = new Map();
      const userPlans = new Map();
      for (const record of matched) {
        const next = replaceMatches(record.text, query, replacement);
        if (record.recordType === 'chat') {
          if (record.resource.kind === 'live-chat') {
            liveSource = record.resource.source;
            liveChanges.push({ message_id: record.messageId, message: next, original: record.text, swipeId: record.swipeId });
          } else {
            if (!record.resource.original) {
              record.resource.original = record.resource.raw;
              record.resource.raw = structuredClone(record.resource.raw);
            }
            const message = record.resource.raw[record.rawIndex];
            message.mes = next;
            if (Array.isArray(message.swipes)) {
              const swipeIndex = Number.isInteger(message.swipe_id) ? message.swipe_id : message.swipes.findIndex(value => value === record.text);
              if (swipeIndex >= 0 && swipeIndex < message.swipes.length) message.swipes[swipeIndex] = next;
            }
            storedResources.set(`${record.sourceType}:${record.groupId || record.avatar}:${record.chatId}`, record.resource);
          }
        } else if (record.recordType === 'character-card') {
          const planKey = `${record.avatar}:${record.field}`;
          if (!cardPlans.has(planKey)) {
            const currentValue = effectiveCardField(record.card, record.field);
            cardPlans.set(planKey, { avatar: record.avatar, name: record.ownerName, field: record.field, label: record.fieldLabel,
              original: structuredClone(currentValue), value: Array.isArray(currentValue) ? [...currentValue] : String(currentValue ?? '') });
          }
          const plan = cardPlans.get(planKey);
          if (Array.isArray(plan.value)) plan.value[record.fieldIndex] = replaceMatches(plan.value[record.fieldIndex], query, replacement);
          else plan.value = replaceMatches(plan.value, query, replacement);
        } else if (record.recordType === 'user') {
          if (!userPlans.has(record.userId)) userPlans.set(record.userId, []);
          userPlans.get(record.userId).push({record, next});
        } else if (record.recordType === 'preset') {
          if (!presetPlans.has(record.presetName)) presetPlans.set(record.presetName, []);
          presetPlans.get(record.presetName).push(record);
        } else {
          if (!worldbookPlans.has(record.worldbookName)) {
            const original = await getWorldbook(record.worldbookName);
            worldbookPlans.set(record.worldbookName, {original, entries: structuredClone(original)});
          }
          const entry = worldbookPlans.get(record.worldbookName).entries.find(item => item.uid === record.uid);
          if (entry?.[record.field] !== record.text) throw new Error('世界书条目已改变，请重新搜索：' + record.speaker);
          entry[record.field] = next;
        }
      }
      if (liveChanges.length) {
        await setChatMessages(liveChanges, { refresh: 'affected' }, liveSource);
        saved++;
      }
      for (const [id, changes] of userPlans) {
        await updatePersonaWith(id, user => {
          for (const {record} of changes) {
            if (user[record.field] !== record.text) throw new Error('User 资料已改变，请重新搜索：' + record.ownerName);
          }
          const updated = {...user};
          for (const {record, next} of changes) updated[record.field] = next;
          return updated;
        });
        saved++;
      }
      for (const [name, changes] of presetPlans) {
        await updatePresetWith(name, preset => {
          if (name === 'in_use' && changes[0].ownerName !== '当前预设 · ' + getLoadedPresetName()) {
            throw new Error('当前预设已经切换，请重新搜索');
          }
          for (const record of changes) {
            const prompt = preset[record.group]?.find(item => item.id === record.promptId);
            if (!prompt || prompt[record.field] !== record.text) throw new Error('预设条目已改变，请重新搜索：' + record.speaker);
            prompt[record.field] = replaceMatches(record.text, query, replacement);
          }
          return preset;
        });
        saved++;
      }
      for (const resource of storedResources.values()) { await saveStoredChat(resource); saved++; }
      for (const plan of cardPlans.values()) { await writeCardField(plan); saved++; }
      for (const [name, {entries, original}] of worldbookPlans) {
        await replaceWorldbook(name, entries, { render: 'debounced', original });
        saved++;
      }
      state.cache.clear();
      notify(`已替换 ${count} 处内容`, 'success');
      replaced = count;
    } catch (error) {
      if (signal.aborted) return;
      state.cache.clear();
      console.error(`[${SCRIPT_KEY}] 替换失败`, error);
      const message = saved ? `已保存前 ${saved} 项，替换中断。重新搜索后可继续。${error.message}` : `替换失败：${error.message}`;
      setStatus(message, 'error');
      notify(message, 'error');
    } finally { if (!signal.aborted) setBusy(false); }
    if (replaced && !signal.aborted) await runSearch(false, replaced);
  }

  async function ensureMessageIsVisible(messageId) {
    signal.throwIfAborted();
    const target = await navigateToChatFloor(messageId);
    if (!target) throw new Error(`找不到第 ${messageId} 层`);
    signal.throwIfAborted();
    markTarget(target, 'qjs-search-target-message');
  }

  function markTarget(target, name) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    target.classList.add(name);
    target.addEventListener('animationend', () => target.classList.remove(name), { once: true, signal });
  }

  async function jumpToFloor() {
    if (state.busy) return;
    const rawValue = String($host(`#${PANEL_ID} .qjs-search-floor`).val() ?? '').trim();
    const messageId = Number(rawValue);
    const lastMessageId = getLastMessageId();
    if (!rawValue || !Number.isInteger(messageId) || messageId < 0) { setStatus('请输入不小于 0 的整数楼层号。', 'warning'); return; }
    if (messageId > lastMessageId) { setStatus(`当前聊天最高为第 ${lastMessageId} 层。`, 'warning'); return; }
    setBusy(true);
    try { await ensureMessageIsVisible(messageId); closePanel(); notify(`已定位到第 ${messageId} 层`, 'success'); }
    catch (error) { setStatus(`跳转失败：${error?.message ?? error}`, 'error'); }
    finally { setBusy(false); }
  }

  function jumpToBottom() {
    if (state.busy) return;
    try { scrollToChatBottom(); closePanel(); }
    catch (error) { setStatus(error.message, 'warning'); }
  }

  async function openWorldbookResult(result) {
    closePanel();
    const nativeResult = openWorldbookEntry(result.worldbookName, result.uid);
    if (nativeResult !== null) {
      if (!await nativeResult) throw new Error(`找不到 ${result.worldbookName} 的 UID ${result.uid} 条目`);
      return;
    }
    const selector = `.world_entry[uid="${CSS.escape(String(result.uid))}"]`;
    const previous = $host('#world_editor_select option:selected').text() === result.worldbookName ? null : $host(selector)[0];
    if (!$host('#WorldInfo').is(':visible')) $host('#WIDrawerIcon').trigger('click');
    await reloadEditor(result.worldbookName);
    signal.throwIfAborted();
    $host('#world_info_search').val(String(result.uid)).trigger('input');
    let $entry = $();
    for (let attempt = 0; attempt < 50; attempt += 1) {
      signal.throwIfAborted();
      $entry = $host(selector).filter((_, node) => node !== previous);
      if ($entry.length) break;
      await sleep(100);
    }
    if (!$entry.length) throw new Error(`已打开世界书，但找不到 UID ${result.uid} 条目`);
    const $drawer = $entry.find('.inline-drawer-content');
    if ($drawer.length && !$drawer.is(':visible')) $entry.find('.inline-drawer-icon').first().trigger('click');
    $entry[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
    markTarget($entry[0], 'qjs-search-target-entry');
  }

  function showDetail(result, trigger) {
    const detail = hostDocument.getElementById(DETAIL_ID);
    const list = hostDocument.querySelector('#' + PANEL_ID + ' .qjs-search-dialog');
    listScroll = list.querySelector('.qjs-search-body').scrollTop;
    list.hidden = true;
    detail.hidden = false;
    detailTrigger = trigger;
    detail.querySelector('.qjs-search-detail-title').textContent = result.recordType === 'preset' ? result.speaker : result.ownerName;
    detail.querySelector('.qjs-search-detail-meta').textContent = result.recordType === 'preset'
      ? `${result.ownerName} · ${result.fieldLabel}` : result.fieldLabel;
    detail.querySelector('.qjs-search-detail-body').innerHTML = highlightSearchText(result.text, result.matchedTerms);
    detail.querySelector('.qjs-search-detail-scroll').scrollTop = 0;
    detail.querySelector('.qjs-search-detail-close').focus({ preventScroll: true });
  }

  function closeDetail() {
    const detail = hostDocument.getElementById(DETAIL_ID);
    if (!detail || detail.hidden) return false;
    detail.hidden = true;
    detail.querySelector('.qjs-search-detail-body').replaceChildren();
    const list = hostDocument.querySelector('#' + PANEL_ID + ' .qjs-search-dialog');
    list.hidden = false;
    list.querySelector('.qjs-search-body').scrollTop = listScroll;
    detailTrigger?.focus({ preventScroll: true });
    detailTrigger = null;
    return true;
  }

  async function openResult(result, trigger) {
    if (!result || state.busy) return;
    if (result.recordType === 'preset' || result.recordType === 'user') {
      showDetail(result, trigger);
      return;
    }
    setBusy(true);
    try {
      if (result.recordType === 'worldbook') {
        await openWorldbookResult(result);
        notify(`已定位到 UID ${result.uid}`, 'success');
        return;
      }
      if (result.recordType === 'character-card') {
        const context = getContext();
        const index = (context.characters ?? []).findIndex(item => String(item.avatar) === result.avatar);
        if (index < 0) throw new Error(`角色卡「${result.ownerName}」已不存在`);
        await context.selectCharacterById(index, { switchMenu: false });
        closePanel();
        $host('#rm_button_selected_ch').trigger('click');
        notify(`已打开「${result.ownerName}」`, 'success');
        return;
      }
      const context = getContext();
      if (result.sourceType === 'group') {
        const alreadyOpen = String(context.groupId ?? '') === result.groupId && stripJsonl(context.getCurrentChatId?.() ?? context.chatId) === result.chatId;
        if (!alreadyOpen) await context.openGroupChat(result.groupId, result.chatId);
      } else {
        const index = (context.characters ?? []).findIndex(item => String(item.avatar) === result.avatar);
        if (index < 0) throw new Error(`角色卡「${result.ownerName}」已不存在`);
        if (!isCurrentChat(result)) await context.openCharacterChat(result.chatId, result.avatar);
      }
      signal.throwIfAborted();
      if (!isCurrentChat(result)) throw new Error('聊天未打开，请重试');
      closePanel();
      await ensureMessageIsVisible(result.messageId);
      notify(`已定位到第 ${result.messageId} 层`, 'success');
    } catch (error) {
      console.error(`[${SCRIPT_KEY}] 打开搜索结果失败`, error);
      setStatus(`打开失败：${error?.message ?? error}`, 'error');
      if (!signal.aborted) notify(error?.message ?? String(error), 'error');
    } finally { setBusy(false); }
  }

  function installStyles() {
    if (hostDocument.getElementById(STYLE_ID)) return;
    const style = hostDocument.createElement('style');
    style.id = STYLE_ID;
    style.textContent = globalSearchCss;
    hostDocument.head.append(style);
  }

  function installPanel() {
    installStyles();
    if ($host(`#${PANEL_ID}`).length) return;
    $host('body').append(`<dialog id="${PANEL_ID}" aria-label="全局搜索与替换"><section class="qjs-search-dialog">
      <header class="qjs-search-header"><h2 class="qjs-search-title">全局搜索与替换</h2><button class="qjs-search-close" type="button" aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></header>
      <div class="qjs-search-body">
      <div class="qjs-search-controls"><input class="qjs-search-query" type="text" aria-label="搜索关键词" placeholder="输入关键词或词组…" autocomplete="off"><button class="qjs-search-search-button" type="button"><span class="qjs-search-spinner" aria-hidden="true">◌</span>搜索</button></div>

      <div class="qjs-search-actions">
      <details class="qjs-search-disclosure qjs-search-scope-section qjs-search-main-scope" aria-label="搜索范围">
        <summary><span class="qjs-search-scope-title">搜索范围</span><span class="qjs-search-scope-summary"></span></summary>
        <div class="qjs-search-disclosure-body qjs-search-scope-groups">
        <div class="qjs-search-scope-row"><fieldset class="qjs-search-scope-box"><legend>聊天与角色卡</legend><div class="qjs-search-scope-grid">
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="current-chat" type="checkbox" checked> 当前聊天</label>
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="character-chats" type="checkbox"> 当前角色全部聊天</label>
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="all-chats" type="checkbox"> 全部角色与群聊</label>
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="character-cards" type="checkbox"> 全部角色卡</label>
          <button class="qjs-search-picker-open" data-kind="card" type="button" aria-haspopup="dialog">选择角色卡<span>（可多选）</span></button>
          </div></fieldset></div>
        <div class="qjs-search-scope-row"><fieldset class="qjs-search-scope-box"><legend>User</legend><div class="qjs-search-scope-grid">
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="user-name" type="checkbox"> User 名称</label>
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="user-description" type="checkbox"> User 设定</label>
          <button class="qjs-search-picker-open" data-kind="user" type="button" aria-haspopup="dialog">选择 User<span>（可多选）</span></button>
        </div></fieldset></div>
        <div class="qjs-search-scope-row"><fieldset class="qjs-search-scope-box"><legend>世界书</legend><div class="qjs-search-scope-grid">
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="current-worldbooks" type="checkbox"> 当前/绑定世界书</label>
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="global-worldbooks" type="checkbox"> 全局启用世界书</label>
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="all-worldbooks" type="checkbox"> 全部世界书</label>
          <button class="qjs-search-picker-open" data-kind="world" type="button" aria-haspopup="dialog">选择世界书<span>（可多选）</span></button>
          </div>
          <fieldset class="qjs-search-field-options"><legend>查找范围</legend><label class="qjs-search-toggle"><input class="qjs-search-world-field" value="name" type="checkbox"> 条目名称</label><label class="qjs-search-toggle"><input class="qjs-search-world-field" value="content" type="checkbox" checked> 条目内容</label></fieldset>
        </fieldset></div>
        <div class="qjs-search-scope-row"><fieldset class="qjs-search-scope-box"><legend>预设</legend><div class="qjs-search-scope-grid">
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="current-preset" type="checkbox"> 当前预设</label>
          <label class="qjs-search-toggle"><input class="qjs-search-scope" value="all-presets" type="checkbox"> 全部预设</label>
          <button class="qjs-search-picker-open" data-kind="preset" type="button" aria-haspopup="dialog">选择预设<span>（可多选）</span></button>
          </div>
          <fieldset class="qjs-search-field-options"><legend>查找范围</legend><label class="qjs-search-toggle"><input class="qjs-search-preset-field" value="name" type="checkbox"> 条目名称</label><label class="qjs-search-toggle"><input class="qjs-search-preset-field" value="content" type="checkbox" checked> 条目内容</label></fieldset>
        </fieldset></div>
        </div>
        ${Object.keys(pickerTitles).map(pickerMarkup).join('')}
      </details>
      <details class="qjs-search-disclosure qjs-search-options-panel">
        <summary><span>搜索选项</span><span class="qjs-search-options-summary"></span></summary>
        <div class="qjs-search-disclosure-body">
          <div class="qjs-search-options">
            <label class="qjs-search-toggle"><input class="qjs-search-fuzzy" type="checkbox"> 模糊匹配</label>
            <button class="qjs-search-refresh-button" type="button">重新读取</button>
          </div>
          <div class="qjs-search-filters"></div>
          <button class="qjs-search-filter-add" type="button"><i class="fa-solid fa-plus" aria-hidden="true"></i> 添加关键词</button>
        </div>
      </details>
      <details class="qjs-search-disclosure qjs-search-replace-panel">
        <summary><span>批量替换</span><span class="qjs-search-replace-summary"></span></summary>
        <div class="qjs-search-disclosure-body">
          <div class="qjs-search-replace-help" id="qjs-search-replace-help"></div>
          <div class="qjs-search-replace-row">
            <input class="qjs-search-replacement" type="text" aria-label="替换为" aria-describedby="qjs-search-replace-help" placeholder="替换为">
            <button class="qjs-search-replace-button" type="button" disabled>替换</button>
          </div>
        </div>
      </details>
      </div>
      <div class="qjs-search-status" role="status" aria-live="polite">输入关键词开始搜索。</div>
      <div class="qjs-search-results" aria-label="搜索结果"></div>
      <footer class="qjs-search-footer"><button class="qjs-search-more-button" type="button" hidden>显示更多</button></footer>
      <details class="qjs-search-disclosure qjs-search-navigation">
        <summary><span>楼层跳转</span></summary>
        <div class="qjs-search-disclosure-body qjs-search-jumpbar">
          <input class="qjs-search-floor" type="number" min="0" step="1" inputmode="numeric" aria-label="目标楼层" placeholder="目标楼层">
          <button class="qjs-search-jump-button" type="button">前往</button>
          <button class="qjs-search-bottom-button" type="button">回底</button>
        </div>
      </details>
      </div>
    </section>
    <section class="qjs-search-detail" id="${DETAIL_ID}" aria-labelledby="${DETAIL_ID}-title" hidden>
      <header class="qjs-search-detail-header"><button type="button" class="qjs-search-detail-close"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> 返回结果</button></header>
      <div class="qjs-search-detail-scroll">
        <h2 class="qjs-search-detail-title" id="${DETAIL_ID}-title"></h2>
        <div class="qjs-search-detail-meta"></div>
        <div class="qjs-search-detail-body"></div>
      </div>
    </section></dialog>`);
    const $document = $(hostDocument);
    const panel = hostDocument.getElementById(PANEL_ID);
    panel.addEventListener('cancel', event => {
      event.preventDefault();
      if (!closeDetail()) closePanel();
    }, { signal });
    panel.addEventListener('close', () => {
      if (panel.classList.contains('is-open')) closePanel();
    }, { signal });
    panel.querySelector('.qjs-search-detail-close').addEventListener('click', closeDetail, { signal });
    panel.addEventListener('toggle', event => {
      const disclosure = event.target;
      if (!disclosure.open || !disclosure.matches('.qjs-search-disclosure')) return;
      for (const sibling of panel.querySelectorAll('.qjs-search-disclosure[open]')) {
        if (sibling !== disclosure) sibling.open = false;
      }
    }, {capture: true, signal});
    const mainScope = panel.querySelector('.qjs-search-main-scope');
    function bindScope(root) {
      for (const box of root.querySelectorAll('.qjs-search-scope-box')) {
        box.addEventListener('change', () => updateScopeCount(box));
        const kind = box.querySelector('.qjs-search-picker-open').dataset.kind;
        const dialog = root.querySelector('dialog[data-kind="' + kind + '"]');
        const clear = hostDocument.createElement('button');
        clear.type = 'button';
        clear.className = 'qjs-search-scope-clear';
        clear.title = '清除' + pickerTitles[kind] + '的已选项';
        clear.setAttribute('aria-label', clear.title);
        clear.textContent = '清除';
        clear.addEventListener('click', () => clearScopeSelection(box, dialog));
        box.append(clear);
        updateScopeCount(box);
      }
      for (const button of root.querySelectorAll('.qjs-search-picker-open')) {
        button.addEventListener('click', () => refreshPicker(root, button.dataset.kind, true));
      }
      for (const dialog of root.querySelectorAll('dialog.qjs-search-picker')) {
        dialog.querySelector('.qjs-search-picker-query').addEventListener('input', () => filterPicker(dialog));
        dialog.addEventListener('change', () => updatePickerCount(dialog));
        dialog.querySelector('.qjs-search-picker-done').addEventListener('click', () => dialog.close());
        dialog.addEventListener('keydown', event => {
          if (event.key === 'Escape') event.stopPropagation();
        });
      }
    }
    const emptyScope = mainScope.cloneNode(true);
    emptyScope.querySelectorAll('.qjs-search-scope').forEach(input => { input.checked = false; });
    bindScope(mainScope);
    updateSearchSummaries();

    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-filter-add`, () => {
      const $row = $('<div class="qjs-search-filter-row">', hostDocument).html(`
        <input class="qjs-search-filter" type="text" aria-label="筛选关键词" placeholder="输入新增关键词…" autocomplete="off">
        <button class="qjs-search-filter-toggle" type="button" title="禁用条件" aria-label="禁用条件"><i class="fa-solid fa-ban" aria-hidden="true"></i></button>
        <button class="qjs-search-filter-delete" type="button" title="删除条件" aria-label="删除条件"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>`);
      const scope = emptyScope.cloneNode(true);
      scope.classList.remove('qjs-search-main-scope', 'qjs-search-disclosure');
      scope.open = false;
      scope.setAttribute('aria-label', '筛选关键词的搜索范围');
      scope.querySelector('.qjs-search-scope-title').textContent = '单独设置范围';
      $row.append(scope).appendTo($host(`#${PANEL_ID} .qjs-search-filters`));
      bindScope(scope);
      updateSearchSummaries();
      $row.find('.qjs-search-filter').trigger('focus');
    });
    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-filter-toggle`, event => {
      const $button = $(event.currentTarget);
      const $row = $button.closest('.qjs-search-filter-row').toggleClass('is-disabled');
      const disabled = $row.hasClass('is-disabled');
      const label = disabled ? '启用条件' : '禁用条件';
      $row.find('input,.qjs-search-picker-open,.qjs-search-scope-clear').prop('disabled', disabled);
      $button.attr({title: label, 'aria-label': label}).find('i').toggleClass('fa-ban', !disabled).toggleClass('fa-rotate-left', disabled);
      invalidateLastSearch();
    });
    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-filter-delete`, event => {
      $(event.currentTarget).closest('.qjs-search-filter-row').remove();
      invalidateLastSearch();
    });
    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-close`, closePanel);
    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-search-button`, () => runSearch(false));
    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-refresh-button`, () => runSearch(true));
    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-replace-button`, runReplace);
    $document.on(`input.${SCRIPT_KEY} change.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-query,#${PANEL_ID} .qjs-search-filter,#${PANEL_ID} .qjs-search-scope,#${PANEL_ID} .qjs-search-world-field,#${PANEL_ID} .qjs-search-preset-field,#${PANEL_ID} .qjs-search-world-name,#${PANEL_ID} .qjs-search-preset-name,#${PANEL_ID} .qjs-search-card-name,#${PANEL_ID} .qjs-search-user-name,#${PANEL_ID} .qjs-search-fuzzy`, () => invalidateLastSearch(true));
    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-jump-button`, jumpToFloor);
    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-bottom-button`, jumpToBottom);
    $document.on(`keydown.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-query,#${PANEL_ID} .qjs-search-filter`, event => { if (event.key === 'Enter' && !event.originalEvent?.isComposing) runSearch(false); });
    $document.on(`keydown.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-floor`, event => { if (event.key === 'Enter') jumpToFloor(); });
    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-result`, ({currentTarget}) =>
      openResult(state.results[Number(currentTarget.dataset.resultIndex)], currentTarget));
    $document.on(`click.${SCRIPT_KEY}`, `#${PANEL_ID} .qjs-search-more-button`, () => {
      const start = state.displayLimit;
      state.displayLimit += RESULT_LIMIT_STEP;
      renderResults(start);
      panel.querySelector(`[data-result-index="${start}"]`)?.focus({ preventScroll: true });
    });
  }

  async function openPanel() {
    if (signal.aborted) return;
    try {
      installPanel();
      if ($host('#' + PANEL_ID).hasClass('is-open')) return;
      returnFocus = hostDocument.activeElement;
      const panel = hostDocument.getElementById(PANEL_ID);
      const resize = () => {
        const { left, top, width, height } = readPanelViewport();
        Object.assign(panel.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
      };
      viewportListeners = new AbortController();
      for (const type of ['resize', 'scroll']) {
        window.visualViewport?.addEventListener(type, resize, { passive: true, signal: viewportListeners.signal });
      }
      window.addEventListener('resize', resize, { passive: true, signal: viewportListeners.signal });
      resize();
      panel.showModal();
      panel.classList.add('is-open');
      const release = Array.from(panel.children, surface => bindOutsideClose({
        target: panel, panel: surface, nativeDialog: true,
        canClose: () => !surface.hidden && !panel.querySelector('dialog[open]'),
        close: () => { if (!closeDetail()) closePanel(); },
      }));
      releaseBackdrop = () => release.forEach(stop => stop());
      $host('#' + PANEL_ID + ' .qjs-search-close').get(0)?.focus({ preventScroll: true });
      const last = getLastMessageId();
      $host('#' + PANEL_ID + ' .qjs-search-floor').attr('max', last)
        .attr('placeholder', last >= 0 ? '目标楼层（0–' + last + '）' : '当前没有消息');
      if (!state.busy) {
        setBusy(true);
        try { await ready(); }
        finally { if (!signal.aborted) setBusy(false); }
      }
    } catch (error) {
      if (!signal.aborted) setStatus(error.message, 'error');
    }
  }

  function closePanel() {
    releaseBackdrop?.();
    releaseBackdrop = null;
    viewportListeners?.abort();
    viewportListeners = null;
    closeDetail();
    for (const picker of $host('#' + PANEL_ID + ' dialog[open]')) picker.close();
    const panel = hostDocument.getElementById(PANEL_ID);
    panel?.classList.remove('is-open');
    if (panel?.open) panel.close();
    returnFocus?.focus({ preventScroll: true });
    returnFocus = null;
  }

  const entry = hostDocument.createElement('button');
  entry.id = SCRIPT_KEY + '-button';
  entry.type = 'button';
  entry.title = '全局搜索与替换';
  entry.setAttribute('aria-label', entry.title);
  entry.innerHTML = '<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>';
  installStyles();
  entry.addEventListener('click', openPanel, { signal });
  hostDocument.getElementById('leftSendForm')?.append(entry);

  function cleanup() {
    lifetime.abort();
    closePanel();
    $(hostDocument).off('.' + SCRIPT_KEY);
    $host('#' + PANEL_ID + ',#' + STYLE_ID).remove();
    $host('.qjs-search-target-entry,.qjs-search-target-message').removeClass('qjs-search-target-entry qjs-search-target-message');
    state.cache.clear();
    entry.remove();
  }
  cleanup.open = openPanel;
  cleanup.handleBack = () => {
    const box = hostDocument.getElementById(PANEL_ID);
    if (!box?.classList.contains('is-open')) return false;
    if (closeDetail()) return true;
    const picker = box.querySelector('dialog[open]');
    if (picker) picker.close();
    else closePanel();
    return true;
  };
  return cleanup;
}
