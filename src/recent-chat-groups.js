// 首页聊天按角色分组：原作 @kx，修改 @AI；经授权适配千机伞和 TT。
export function installRecentChatGroups() {
    const chat = document.getElementById('chat');
    if (!chat) return () => {};
    const mounted = new Map();
    const style = document.createElement('style');
    style.textContent = '.st-tools-recent-header{display:flex;align-items:center;gap:8px;padding:8px 6px;cursor:pointer;user-select:none;border-bottom:1px solid rgba(255,255,255,.06)}'
        + '.st-tools-recent-header img{width:24px;height:24px;border-radius:50%;object-fit:cover}'
        + '.st-tools-recent-header small{opacity:.5}'
        + '.st-tools-recent-header .st-tools-recent-arrow{margin-left:auto;opacity:.4}'
        + '.recentChatList:has(> .st-tools-recent-header) > .showMoreChats{display:none!important}';
    document.head.append(style);

    function scan(lists) {
        for (const list of mounted.keys()) if (!list.isConnected) mounted.delete(list);
        for (const list of lists) {
            if (!chat.contains(list) || list.closest('.mes[is_system="false"]')) continue;
            if (mounted.has(list)) continue;
            const rows = Array.from(list.children).filter(el => el.matches('.recentChat'));
            const groups = new Map();
            const extras = Array.from(list.children).filter(el => !el.matches('.recentChat'));
            for (const row of rows) {
                const name = row.querySelector('.characterName')?.textContent.trim() || '未命名';
                const key = row.dataset.group ? 'group:' + row.dataset.group
                    : row.dataset.avatar ? 'avatar:' + row.dataset.avatar : 'name:' + name;
                if (!groups.has(key)) groups.set(key, { name, rows: [] });
                groups.get(key).rows.push(row);
            }
            if (groups.size < 2) continue;
            const originals = rows.map(row => ({ row, hidden: row.classList.contains('hidden'), anchor: row.nextElementSibling }));
            const nodes = [];
            mounted.set(list, () => {
                for (const { row, hidden, anchor } of originals.slice().reverse()) {
                    row.classList.toggle('hidden', hidden);
                    list.insertBefore(row, anchor?.parentNode === list ? anchor : nodes[0]);
                }
                nodes.forEach(node => node.remove());
            });

            for (const { name, rows: items } of groups.values()) {
                const header = document.createElement('div');
                header.className = 'st-tools-recent-header';
                header.setAttribute('role', 'button');
                header.setAttribute('aria-expanded', 'false');
                header.tabIndex = 0;
                const avatar = items[0].querySelector('.avatar img');
                if (avatar) {
                    const img = avatar.cloneNode(false);
                    img.alt = '';
                    header.append(img);
                }
                const title = document.createElement('strong');
                title.textContent = name;
                const count = document.createElement('small');
                count.textContent = '(' + items.length + ')';
                const arrow = document.createElement('span');
                arrow.className = 'st-tools-recent-arrow';
                arrow.setAttribute('aria-hidden', 'true');
                arrow.textContent = '▸';
                header.append(title, count, arrow);

                const wrap = document.createElement('div');
                wrap.hidden = true;
                const toggle = () => {
                    wrap.hidden = !wrap.hidden;
                    header.setAttribute('aria-expanded', String(!wrap.hidden));
                    arrow.textContent = wrap.hidden ? '▸' : '▾';
                };
                header.addEventListener('click', toggle);
                header.addEventListener('keydown', event => {
                    if (event.key === ' ' || event.key === 'Enter') {
                        event.preventDefault();
                        toggle();
                    }
                });
                list.append(header, wrap);
                for (const item of items) {
                    item.classList.remove('hidden');
                    wrap.append(item);
                }
                nodes.push(header, wrap);
            }
            list.append(...extras);
        }
    }
    const observer = new MutationObserver(records => {
        const lists = new Set();
        for (const record of records) {
            // The welcome panel is outside regular TT messages; streamed markup
            // can contain arbitrary nested elements with the same class names.
            if (record.target.closest('.mes[is_system="false"]')) continue;
            const list = record.target.closest('.recentChatList');
            if (list) { if (!mounted.has(list)) lists.add(list); continue; }
            for (const node of record.addedNodes) {
                if (node.nodeType !== 1 || node.matches('.mes[is_system="false"]')) continue;
                if (node.matches('.recentChatList')) lists.add(node);
                else if (node.childElementCount) node.querySelectorAll('.recentChatList').forEach(el => lists.add(el));
            }
        }
        scan(lists);
    });
    observer.observe(chat, { childList: true, subtree: true });
    scan(chat.querySelectorAll('.recentChatList'));
    return () => {
        observer.disconnect();
        for (const [list, restore] of mounted) if (list.isConnected) restore();
        mounted.clear();
        style.remove();
    };
}
