import { formatTimestamp, normalizeTimeFormat, parts, readTimePreferences, readTimeSample, sampleDate } from './time-format.js';

export function mountTimeFormatSettings(panel, readConfig, writeConfig, apply) {
    let { format, favorites } = readTimePreferences(readConfig());
    panel.innerHTML = `
        <div class="tf-preview"><small>效果预览</small><output aria-live="polite"></output></div>
        <label class="tf-row"><span>日期样式</span><select data-calendar><option value="zh">中文</option><option value="en">英文</option><option value="lunar">农历</option></select></label>
        <div class="tf-fields" aria-label="显示内容和次序"></div>
        <details class="tf-more"><summary>格式细节</summary>
          <div class="tf-options"></div>
        </details>
        <details class="tf-more"><summary>前缀与分隔符</summary>
           <p class="tf-hint">空格会保留；留空表示不加分隔符。</p>
           <label class="tf-row"><span>前缀</span><input type="text" data-prefix maxlength="80"></label>
           <div data-joins></div>
           <label class="tf-row"><span>格式示例</span><input type="text" data-sample maxlength="260"></label>
           <button type="button" data-learn>从示例提取</button>
           <p class="tf-hint" data-feedback role="status"></p>
        </details>
        <details class="tf-more"><summary>收藏</summary><div data-favorites></div></details>
        <div class="tf-actions">
            <button type="button" data-default>恢复默认</button>
            <button type="button" data-favorite>收藏</button>
            <button type="button" data-apply>应用格式</button>
        </div>`;
    const find = q => panel.querySelector(q);
    const fields = find('.tf-fields'), joins = find('[data-joins]'), options = find('.tf-options');
    const favorite = find('[data-favorite]');
    const active = () => format.items.filter(item => item.on && (!format.useLunar || item.key !== 'weekday'));
    function paint() {
        find('[data-apply]').textContent = '应用格式';
        find('output').textContent = formatTimestamp(sampleDate, format) || '未选择显示内容';
        const saved = favorites.some(item => JSON.stringify(item.cfg) === JSON.stringify(format));
        favorite.textContent = saved ? '取消收藏' : '收藏';
    }
    function makeInput(key, value, label, limit) {
        const row = document.createElement('label');
        row.className = 'tf-row';
        const title = document.createElement('span');
        title.textContent = label;
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = limit;
        input.value = value;
        input.addEventListener('input', () => { format.joins[key] = input.value; paint(); });
        row.append(title, input);
        return row;
    }
    function renderJoins() {
        const sequence = active();
        joins.replaceChildren(...sequence.slice(1).map((item, i) => makeInput(i, format.joins[i],
            parts[sequence[i].key] + ' → ' + parts[item.key], 24)));
    }
    function renderFields(restoreKey, restoreMove) {
        const entries = format.items.filter(item => !format.useLunar || item.key !== 'weekday');
        fields.replaceChildren(...entries.map((item, i) => {
            const row = document.createElement('div');
            row.className = 'tf-field';
            const label = document.createElement('label'), text = document.createElement('span'), toggle = document.createElement('input');
            text.textContent = parts[item.key]; toggle.type = 'checkbox'; toggle.checked = item.on;
            toggle.addEventListener('change', () => { item.on = toggle.checked; renderJoins(); paint(); });
            label.append(text, toggle);
            row.append(label);
            for (const direction of [-1, 1]) {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = direction === -1 ? '↑' : '↓';
                button.setAttribute('aria-label', (direction === -1 ? '上移' : '下移') + parts[item.key]);
                button.disabled = !entries[i + direction];
                button.addEventListener('click', () => {
                    const a = format.items.indexOf(item), b = format.items.indexOf(entries[i + direction]);
                    [format.items[a], format.items[b]] = [format.items[b], format.items[a]];
                    renderFields(item.key, direction); renderJoins(); paint();
                });
                row.append(button);
                if (restoreKey === item.key && restoreMove === direction && !button.disabled) {
                    queueMicrotask(() => button.focus({ preventScroll: true }));
                }
            }
            return row;
        }));
    }
    function addOption(key, title, choices) {
        const row = document.createElement('label'), name = document.createElement('span');
        row.className = 'tf-row'; name.textContent = title;
        let input;
        if (choices) {
            input = document.createElement('select');
            for (const [value, title] of choices) input.add(new Option(title, value));
            input.value = format[key];
        } else {
            input = document.createElement('input'); input.type = 'checkbox'; input.checked = format[key];
        }
        input.addEventListener('change', () => { format[key] = choices ? input.value : input.checked; paint(); });
        row.append(name, input); options.append(row);
    }
    function renderOptions() {
        options.replaceChildren();
        if (format.useLunar) {
            options.textContent = '农历使用干支纪年和传统时辰，不单列星期。';
        } else {
            if (format.lang === 'zh') {
                addOption('yearSuffix', '年份加「年」'); addOption('monthPad', '月份补零');
                addOption('monthSuffix', '月份加「月」'); addOption('dayPad', '日期补零');
                addOption('daySuffix', '日期加「日」'); addOption('weekFull', '星期用全称');
            } else {
                addOption('enMonthShort', '月份用缩写'); addOption('enWeekShort', '星期用缩写');
                addOption('enDayMode', '日期写法', [['raw','2'],['pad','02'],['ordinal','2nd']]);
            }
            addOption('time12h', '12 小时制'); addOption('timePadHour', '小时补零');
        }
    }
    function renderFavorites() {
        const list = find('[data-favorites]');
        list.replaceChildren();
        if (!favorites.length) { const empty = document.createElement('p'); empty.className = 'tf-hint'; empty.textContent = '还没有收藏。'; list.append(empty); }
        for (const [i, item] of favorites.entries()) {
            const row = document.createElement('div'); row.className = 'tf-favorite-row';
            const use = document.createElement('button'); use.type = 'button';
            use.textContent = formatTimestamp(sampleDate, item.cfg) || '空格式';
            use.addEventListener('click', () => { format = normalizeTimeFormat(item.cfg); render(); });
            const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '移除';
            remove.setAttribute('aria-label', '移除此收藏：' + use.textContent);
            remove.addEventListener('click', () => { favorites.splice(i, 1); saveFavorites(); });
            row.append(use);
            for (const direction of [-1, 1]) {
                const move = document.createElement('button');
                move.type = 'button'; move.textContent = direction === -1 ? '↑' : '↓';
                move.setAttribute('aria-label', (direction === -1 ? '上移收藏：' : '下移收藏：') + use.textContent);
                move.disabled = !favorites[i + direction];
                move.addEventListener('click', () => {
                    const next = i + direction;
                    [favorites[i], favorites[next]] = [favorites[next], favorites[i]];
                    saveFavorites();
                });
                row.append(move);
            }
            row.append(remove); list.append(row);

        }
    }
    function saveFavorites() {
        writeConfig({ timestampFavorites: favorites });
        renderFavorites(); paint();
    }
    function render() {
        find('[data-calendar]').value = format.useLunar ? 'lunar' : format.lang;
        find('[data-prefix]').value = format.prefix;
        find('[data-sample]').value = '';
        find('[data-sample]').placeholder = formatTimestamp(sampleDate, format);
        find('[data-feedback]').textContent = '';
        renderFields(); renderOptions(); renderJoins(); renderFavorites(); paint();
    }
    find('[data-calendar]').addEventListener('change', event => {
        format.useLunar = event.target.value === 'lunar';
        if (!format.useLunar) format.lang = event.target.value;
        render();
    });
    find('[data-prefix]').addEventListener('input', event => { format.prefix = event.target.value; paint(); });
    find('[data-learn]').addEventListener('click', () => {
        const next = readTimeSample(find('[data-sample]').value, format);
        if (!next) { find('[data-feedback]').textContent = '请保留预览中的日期字段，只改前缀或字段之间的文字。'; return; }
        format = next; render(); find('[data-feedback]').textContent = '已提取，点击「应用格式」后生效。';
    });
    find('[data-default]').addEventListener('click', () => { format = normalizeTimeFormat(); render(); });
    favorite.addEventListener('click', () => {
        const at = favorites.findIndex(item => JSON.stringify(item.cfg) === JSON.stringify(format));
        if (at >= 0) favorites.splice(at, 1);
        else if (active().length) favorites.unshift({ cfg: normalizeTimeFormat(format) });
        saveFavorites();
    });
    find('[data-apply]').addEventListener('click', () => {
        writeConfig({ timestampFormat: normalizeTimeFormat(format) });
        apply(); find('[data-feedback]').textContent = '已应用。';
        find('[data-apply]').textContent = '已应用';
    });
    render();
}
