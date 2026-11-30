// 首页聊天按角色分组：原作 @kx，修改 @AI；经授权适配千机伞和 TT。
export function installRecentChatGroups() {
    const chat = document.getElementById('chat');
    if (!chat) return () => {};
    const mounted = new Map();
    const style = document.createElement('style');
    style.textContent = '.st-tools-recent-group > summary{display:flex;align-items:center;gap:8px;padding:8px 6px;cursor:pointer;border-bottom:1px solid var(--SmartThemeBorderColor)}'
        + '.st-tools-recent-group > summary::after{content:"▸";margin-inline-start:auto;opacity:.65}'
        + '.st-tools-recent-group[open] > summary::after{content:"▾"}'
        + '.st-tools-recent-group > summary img{width:24px;height:24px;border-radius:50%;object-fit:cover}'
        + '.st-tools-recent-group > summary small{opacity:.65}'
        + '.recentChatList:has(> .st-tools-recent-group) > .showMoreChats{display:none}';
    document.head.append(style);

    function scan() {
        for (const list of mounted.keys()) if (!list.isConnected) mounted.delete(list);
        for (const list of chat.querySelectorAll('.recentChatList')) {
            if (mounted.has(list)) continue;
            const rows = Array.from(list.children).filter(el => el.matches('.recentChat'));
            const groups = new Map();
            for (const row of rows) {
                const name = row.querySelector('.characterName')?.textContent.trim() || '未命名';
                const key = row.dataset.group ? 'group:' + row.dataset.group
                    : row.dataset.avatar ? 'avatar:' + row.dataset.avatar : 'name:' + name;
                if (!groups.has(key)) groups.set(key, { name, rows: [] });
                groups.get(key).rows.push(row);
            }
            if (groups.size < 2) continue;
            const originals = rows.map(row => ({ row, hidden: row.classList.contains('hidden') }));
            const nodes = [];
            mounted.set(list, () => {
                for (const { row, hidden } of originals) {
                    row.classList.toggle('hidden', hidden);
                    list.insertBefore(row, nodes[0]);
                }
                nodes.forEach(node => node.remove());
            });

            for (const { name, rows: items } of groups.values()) {
                const group = document.createElement('details');
                group.className = 'st-tools-recent-group';
                const summary = document.createElement('summary');
                const avatar = items[0].querySelector('.avatar img');
                if (avatar) {
                    const img = avatar.cloneNode(false);
                    img.alt = '';
                    summary.append(img);
                }
                const title = document.createElement('strong');
                title.textContent = name;
                const count = document.createElement('small');
                count.textContent = '(' + items.length + ')';
                summary.append(title, count);
                group.append(summary);
                list.insertBefore(group, rows.find(row => row.parentNode === list) ?? list.querySelector('.showMoreChats'));
                for (const item of items) {
                    item.classList.remove('hidden');
                    group.append(item);
                }
                nodes.push(group);
            }
        }
    }
    const observer = new MutationObserver(scan);
    observer.observe(chat, { childList: true, subtree: true });
    scan();
    return () => {
        observer.disconnect();
        for (const [list, restore] of mounted) if (list.isConnected) restore();
        mounted.clear();
        style.remove();
    };
}
