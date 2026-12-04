/* 选中文字助手 v1.1.21 by M61, adapted for 千机伞 with permission.
 * https://github.com/m61-oss/tavern-selection-helper/tree/869a0c9f1b9226e20ee896f286f7324430ef8ff1
 */
import { readConfig, writeConfig } from './config.js';
import { getHost, saveEditedMessage as saveHostMessage } from './host.js';
import { isDockedTarget } from './dock-targets.js';
import { readChatViewport, readPanelViewport as viewport } from './viewport.js';

  function locateLocal(source, shown, from, to, previewOnly = false) {
    function unique(text, part) {
      const at = text.indexOf(part);
      return at >= 0 && text.indexOf(part, at + 1) < 0 ? at : -1;
    }
    // Exact local context is inexpensive even when the rest of a message is long.
    for (const radius of [16, 32, 64, 128, 256]) {
      const left = Math.max(0, from - radius), right = Math.min(shown.length, to + radius);
      const part = shown.slice(left, right);
      if (part.length < 16 || unique(shown, part) !== left) continue;
      const at = unique(source, part);
      if (at < 0) continue;
      const start = at + from - left, end = start + to - from;
      try { deleteSlice(source, start, end); return { start, end }; } catch { return null; }
    }
    // Unique flanking anchors isolate a small region for fuzzy context alignment.
    // The selected characters themselves still have to match exactly.
    function anchor(leftSide) {
      for (const size of [12, 24, 48]) {
        for (let gap = 0; gap <= 256; gap++) {
          const a = leftSide ? from - gap - size : to + gap, b = a + size;
          if (a < 0 || b > shown.length) continue;
          const part = shown.slice(a, b);
          if (unique(shown, part) !== a) continue;
          const at = unique(source, part);
          if (at >= 0) return { a, b, at, end: at + size };
        }
      }
      return null;
    }
    const left = anchor(true), right = anchor(false);
    if (!left || !right || left.end > right.at) return null;
    const raw = source.slice(left.at, right.end), display = shown.slice(left.a, right.b);
    if ((raw.length + 1) * (display.length + 1) > 2000000) return null;
    const result = locateContext(raw, display, from - left.a, to - left.a, previewOnly);
    return result ? { start: left.at + result.start, end: left.at + result.end } : null;
  }
  function locateContext(source, shown, from, to, previewOnly = false) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > shown.length || from >= to) return null;
    if (source === shown) return { start: from, end: to };
    // Whole-body equality after simple outer tags avoids quadratic alignment
    // for long messages. Never locate a selected substring alone.
    const leading = source.match(/^(?:\s*<\/?[A-Za-z][\w:-]*>\s*)+/)?.[0].length || 0;
    const trailing = source.slice(leading).match(/(?:\s*<\/?[A-Za-z][\w:-]*>\s*)+\s*$/)?.[0].length || 0;
    const body = source.slice(leading, source.length - trailing);
    const shownLeading = shown.length - shown.trimStart().length;
    const shownBody = shown.trim();
    if ((leading || trailing) && body === shownBody && from >= shownLeading && to <= shownLeading + shownBody.length) {
      const start = leading + from - shownLeading, end = leading + to - shownLeading;
      try { deleteSlice(source, start, end); return { start, end }; } catch { return null; }
    }
    const n = source.length, m = shown.length, width = m + 1;
    // Bound the matrix, not the message: long messages use local context.
    if ((n + 1) * width > 2000000) return locateLocal(source, shown, from, to, previewOnly);
    const replacementCost = previewOnly ? 1 : 2;
    const costs = new Uint32Array((n + 1) * width);
    for (let j = 0; j <= m; j++) costs[j] = j;
    for (let i = 1; i <= n; i++) {
      costs[i * width] = i;
      for (let j = 1; j <= m; j++) {
        const k = i * width + j;
        costs[k] = Math.min(costs[k - width] + 1, costs[k - 1] + 1,
          costs[k - width - 1] + (source[i - 1] === shown[j - 1] ? 0 : replacementCost));
      }
    }
    // Inspect every equally optimal alignment, rather than choosing one diff.
    // Each selected character must match the same source character in all paths.
    const positions = new Int32Array(to - from); positions.fill(-1);
    const visited = new Uint8Array(costs.length), stack = [n * width + m];
    visited[stack[0]] = 1;
    function push(k) { if (!visited[k]) { visited[k] = 1; stack.push(k); } }
    while (stack.length) {
      const k = stack.pop(), i = Math.floor(k / width), j = k % width;
      const selected = j > from && j <= to;
      if (i && costs[k] === costs[k - width] + 1) push(k - width);
      if (j && costs[k] === costs[k - 1] + 1) {
        if (selected) return null;
        push(k - 1);
      }
      if (i && j) {
        const equal = source[i - 1] === shown[j - 1];
        if (costs[k] === costs[k - width - 1] + (equal ? 0 : replacementCost)) {
          if (selected) {
            if (!equal && !previewOnly) return null;
            const p = j - 1 - from;
            if (positions[p] !== -1 && positions[p] !== i - 1) return null;
            positions[p] = i - 1;
          }
          push(k - width - 1);
        }
      }
    }
    const start = positions[0];
    if (start < 0 || positions.some((p, j) => previewOnly ? p < 0 || (j > 0 && p <= positions[j - 1]) : p !== start + j)) return null;
    const end = positions[positions.length - 1] + 1;
    if (!previewOnly && source.slice(start, end) !== shown.slice(from, to)) return null;
    try { deleteSlice(source, start, end); } catch { return null; }
    return { start, end };
  }
  function deleteSlice(text, start, end) {
    const split = n => n > 0 && n < text.length && /[\uD800-\uDBFF]/.test(text[n - 1]) && /[\uDC00-\uDFFF]/.test(text[n]);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > text.length || start >= end || split(start) || split(end)) {
      throw new Error('Invalid selection');
    }
    return text.slice(0, start) + text.slice(end);
  }
  function sameSnapshot(a, b) {
    return !!a && !!b && !a.editing && !b.editing && ['chat', 'messages', 'character', 'group', 'id', 'swipe', 'text', 'token'].every(k => a[k] === b[k]);
  }
  function clampPoint(x, y, width, height, viewport) {
    return {
      x: Math.max(viewport.left + 8, Math.min(x, viewport.left + viewport.width - width - 8)),
      y: Math.max(viewport.top + 8, Math.min(y, viewport.top + viewport.height - height - 8)),
    };
  }

export function installSelectionHelper() {
  const host = window, doc = document;
  const context = getHost;
  let raw = null, picked = null, pending = null, busy = false, generating = false, frame = 0, disposed = false;
  const rawViews = new Map();
  let inlineEdit = null;
  let floatPosition = null, drag = null, suppressClick = false;
  let endpointMemory = null;
  let config = readConfig().selectionHelperOptions;
  config = config && typeof config === 'object' ? config : {};
  config = { deleteEnabled: config.deleteEnabled !== false, replaceEnabled: config.replaceEnabled !== false, editEnabled: config.editEnabled !== false, persistentEye: config.persistentEye === true,
    groups: Array.isArray(config.groups) ? config.groups.filter(g => g && typeof g.name === 'string').map(g => ({
      id: String(g.id), name: g.name, phrases: Array.isArray(g.phrases) ? g.phrases.filter(p => p && typeof p.text === 'string').map(p => ({ id: String(p.id), text: p.text })) : [],
    })) : [] };
  const defaultGroupId = 'm61-default';
  if (!config.groups.some(g => g.id === defaultGroupId)) config.groups.unshift({ id: defaultGroupId, name: '默认分组', phrases: [] });
  let activeGroup = config.groups[0]?.id, panelMode = null, editorState = null;
  const uid = () => host.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  function saveConfig() {
    try {
      writeConfig({ selectionHelperOptions: structuredClone(config) });
      schedule(); return true;
    } catch (e) { console.error('[千机伞·选中文字助手] Settings save failed', e); notify('设置保存失败，请检查浏览器存储或酒馆助手状态。'); return false; }
  }
  function protectEndpoints() {
    const s = host.getSelection();
    if (!s || s.isCollapsed || s.rangeCount !== 1) { endpointMemory = null; return; }
    if (inlineEdit || pending || busy || panelMode || !host.navigator.maxTouchPoints) return;
    let r = s.getRangeAt(0);
    const previous = endpointMemory;
    const area = areaOf(r.startContainer);
    const same = (node, offset, other, at) => node === other && offset === at;
    let moving = null;
    if (previous && previous.area.isConnected && previous.startNode.isConnected && previous.endNode.isConnected) {
      const startChanged = !same(r.startContainer, r.startOffset, previous.startNode, previous.start);
      const endChanged = !same(r.endContainer, r.endOffset, previous.endNode, previous.end);
      if (startChanged !== endChanged && area === previous.area && areaOf(r.endContainer) === area) {
        moving = startChanged ? 'start' : 'end';
      } else if (startChanged && endChanged && previous.moving &&
          areaOf(previous.moving === 'start' ? r.startContainer : r.endContainer) === previous.area) {
        const fixed = doc.createRange();
        if (previous.moving === 'start') {
          fixed.setStart(r.startContainer, r.startOffset);
          fixed.setEnd(previous.endNode, previous.end);
        } else {
          fixed.setStart(previous.startNode, previous.start);
          fixed.setEnd(r.endContainer, r.endOffset);
        }
        if (!fixed.collapsed) {
          // Keep the active end and selection direction when restoring the other end.
          const backwards = same(s.focusNode, s.focusOffset, r.startContainer, r.startOffset);
          s.setBaseAndExtent(backwards ? fixed.endContainer : fixed.startContainer,
            backwards ? fixed.endOffset : fixed.startOffset,
            backwards ? fixed.startContainer : fixed.endContainer,
            backwards ? fixed.startOffset : fixed.endOffset);
          r = s.getRangeAt(0); moving = previous.moving;
        }
      } else if (!startChanged && !endChanged) moving = previous.moving;
    }
    const currentArea = areaOf(r.startContainer);
    endpointMemory = currentArea && currentArea === areaOf(r.endContainer) ? {
      area: currentArea, startNode: r.startContainer, start: r.startOffset,
      endNode: r.endContainer, end: r.endOffset, moving,
    } : null;
  }
  const off = [], nodes = [];
  function listen(target, type, fn, options) {
    target.addEventListener(type, fn, options);
    off.push(() => target.removeEventListener(type, fn, options));
  }
  function make(tag, id, parent) {
    const el = doc.createElement(tag);
    if (id) el.id = id;
    if (parent) parent.append(el); else { doc.body.append(el); nodes.push(el); }
    return el;
  }
  const style = make('style', 'qjs-selection-style');
  style.textContent = `
    #qjs-selection-toolbar,#qjs-selection-float,#qjs-selection-confirm,#qjs-selection-notice{box-sizing:border-box;letter-spacing:0;font-family:system-ui,sans-serif;color:var(--SmartThemeBodyColor,#eee)}
    #qjs-selection-toolbar[hidden],#qjs-selection-toolbar button[hidden],#qjs-selection-float[hidden],#qjs-selection-confirm[hidden],#qjs-selection-notice[hidden],#qjs-selection-panel[hidden],#qjs-selection-panel [hidden]{display:none!important}
    #qjs-selection-toolbar,#qjs-selection-float{position:fixed;z-index:2147483000;background:#252525e0;background:rgb(from var(--SmartThemeBlurTintColor,#252525) r g b / .88);border:1px solid var(--SmartThemeBorderColor,#777);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:none;user-select:none;-webkit-user-select:none}
    #qjs-selection-toolbar{display:flex;width:max-content;max-width:calc(100% - 16px);border-radius:6px;padding:0;gap:4px}
    #qjs-selection-toolbar button,#qjs-selection-float{box-sizing:border-box;min-width:0;min-height:0;margin:0;width:30px;height:30px;padding:0;display:grid;place-items:center;cursor:pointer;color:inherit;font-size:15px;line-height:1;box-shadow:none;text-shadow:none}
    #qjs-selection-toolbar button{border:0;border-radius:4px;background:transparent;touch-action:manipulation}
    #qjs-selection-toolbar button:hover,#qjs-selection-float:hover{background:color-mix(in srgb,currentColor 10%,transparent)}
    #qjs-selection-toolbar button:focus-visible,#qjs-selection-float:focus-visible,#qjs-selection-confirm button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
    #qjs-selection-float{width:28px;height:28px;font-size:14px;border-radius:50%;touch-action:none;z-index:40}
    #qjs-selection-float{color:var(--SmartThemeBodyColor,#eee);background:transparent;border:1px solid currentColor;border-color:color-mix(in srgb,currentColor 45%,transparent);backdrop-filter:none;-webkit-backdrop-filter:none}
    .captured-balls-container > #qjs-selection-float{width:var(--qjs-selection-captured-size,28px);height:var(--qjs-selection-captured-size,28px)}
    #qjs-selection-delete{color:inherit}
    .qjs-selection-raw{white-space:pre-wrap!important;overflow-wrap:anywhere!important;word-break:normal;user-select:text!important;-webkit-user-select:text!important;font:inherit;line-height:inherit;min-height:1.5em}
    .qjs-selection-source-hidden{display:none!important}
    #qjs-selection-confirm{position:fixed;z-index:2147483100;background:#0009;display:flex;align-items:center;justify-content:center;padding:12px;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}
    #qjs-selection-dialog{box-sizing:border-box;display:flex;flex-direction:column;width:420px;max-width:100%;min-width:0;max-height:100%;min-height:0;overflow:auto;background:var(--SmartThemeBlurTintColor,#252525);border:1px solid var(--SmartThemeBorderColor,#777);border-radius:8px;padding:16px;font-size:16px;line-height:1.5;overflow-wrap:anywhere}
    #qjs-selection-dialog h3{flex:none;font-size:18px;margin:0 0 12px;color:inherit;letter-spacing:0}
    #qjs-selection-preview{box-sizing:border-box;flex:0 1 auto;min-height:0;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;margin:0 0 16px;font:inherit;user-select:text;overscroll-behavior:contain}
    #qjs-selection-actions{flex:none;display:flex;justify-content:flex-end;gap:12px;min-width:0}
    #qjs-selection-actions button{box-sizing:border-box;flex:0 1 auto;min-width:0;min-height:44px;margin:0;padding:8px 18px;border:1px solid var(--SmartThemeBorderColor,#777);border-radius:5px;color:inherit;background:transparent;font:inherit;cursor:pointer;overflow-wrap:anywhere}
    #qjs-selection-actions #qjs-selection-accept{background:#9c303b;color:white;border-color:#9c303b}
    #qjs-selection-actions button:disabled{opacity:.5;cursor:wait}
    #qjs-selection-notice{position:fixed;z-index:2147483200;background:var(--SmartThemeBlurTintColor,#252525);border:1px solid var(--SmartThemeBorderColor,#777);border-radius:6px;padding:10px 14px;width:max-content;min-width:0;overflow:auto;overflow-wrap:anywhere;white-space:normal;font-size:14px;line-height:1.5;pointer-events:none}
    #qjs-selection-panel{position:fixed;z-index:2147483100;box-sizing:border-box;display:flex;align-items:center;justify-content:center;background:#0009;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));color:var(--SmartThemeBodyColor,#eee);font:16px/1.5 system-ui,sans-serif;letter-spacing:0}
    #qjs-selection-panel *{box-sizing:border-box;letter-spacing:0;min-width:0}
    #qjs-selection-panel-dialog{width:480px;max-width:100%;max-height:100%;display:flex;flex-direction:column;background:var(--SmartThemeBlurTintColor,#252525);border:1px solid var(--SmartThemeBorderColor,#777);border-radius:8px;overflow:hidden}
    #qjs-selection-panel header{display:flex;align-items:center;gap:8px;padding:12px 16px;flex:none;border-bottom:1px solid var(--SmartThemeBorderColor,#777)}
    #qjs-selection-panel h3{font-size:18px;line-height:1.4;margin:0;flex:1;overflow-wrap:anywhere;color:inherit}
    #qjs-selection-panel button{font:inherit;color:inherit;cursor:pointer;touch-action:manipulation}
    #qjs-selection-panel button:focus-visible,#qjs-selection-panel input:focus-visible,#qjs-selection-panel textarea:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
    #qjs-selection-panel button:disabled{opacity:.45;cursor:default}
    #qjs-selection-panel button:hover:not(:disabled){background:color-mix(in srgb,currentColor 10%,transparent)}
    #qjs-selection-panel .qjs-selection-icon{flex:none;display:grid;place-items:center;width:40px;height:40px;padding:0;border:0;border-radius:4px;background:transparent;font-size:16px}
    #qjs-selection-panel-scroll{overflow:auto;min-height:0;overscroll-behavior:contain;padding:0 16px 16px}
    #qjs-selection-toggles{padding:8px 0;border-bottom:1px solid var(--SmartThemeBorderColor,#777)}
    #qjs-selection-toggles label{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;margin:0;cursor:pointer}
    #qjs-selection-toggles input{width:20px;height:20px;flex:none;accent-color:var(--SmartThemeQuoteColor,#80bfa5)}
    #qjs-selection-panel-tools{display:flex;align-items:center;gap:4px;padding:8px 0 0}
    #qjs-selection-group-tabs{display:flex;gap:4px;overflow-x:auto;overscroll-behavior-x:contain;flex:1;scrollbar-width:thin}
    #qjs-selection-group-tabs button{flex:none;max-width:220px;overflow-wrap:anywhere;min-height:40px;padding:6px 10px;border:0;border-bottom:2px solid transparent;background:transparent;border-radius:0}
    #qjs-selection-group-tabs button[aria-selected=true]{border-bottom-color:currentColor;font-weight:600}
    #qjs-selection-group-actions{display:flex;justify-content:flex-end;gap:4px;border-bottom:1px solid var(--SmartThemeBorderColor,#777);padding-bottom:4px}
    #qjs-selection-phrase-list{padding-top:8px}
    .qjs-selection-phrase-row{display:flex;align-items:center;gap:4px;border-bottom:1px solid var(--SmartThemeBorderColor,#777);padding:4px 0}
    #qjs-selection-panel .qjs-selection-phrase-use{flex:1;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;padding:10px 6px;min-height:44px;background:transparent;border:0;border-radius:4px}
    .qjs-selection-phrase-text{flex:1;white-space:pre-wrap;overflow-wrap:anywhere;padding:8px 0}
    #qjs-selection-empty{padding:24px 0;text-align:center}
    #qjs-selection-panel.qjs-selection-picker{display:block;width:max-content;height:auto;background:transparent;padding:0;user-select:none;-webkit-user-select:none;font-size:14px}
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-panel-dialog{width:304px;border-radius:6px;background:#252525e0;background:rgb(from var(--SmartThemeBlurTintColor,#252525) r g b / .88);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
    #qjs-selection-panel.qjs-selection-picker header{position:absolute;right:3px;top:3px;padding:0;border:0}
    #qjs-selection-panel.qjs-selection-picker h3{display:none}
    #qjs-selection-panel.qjs-selection-picker .qjs-selection-icon{width:30px;height:30px;font-size:14px}
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-panel-scroll{padding:0 6px 6px}
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-panel-tools{padding:2px 30px 0 0}
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-group-tabs button{min-height:32px;padding:4px 8px}
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-phrase-list{display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px;padding-top:8px}
    #qjs-selection-panel.qjs-selection-picker .qjs-selection-phrase-row{display:flex;max-width:100%;min-width:0;padding:0;border:0}
    #qjs-selection-panel.qjs-selection-picker .qjs-selection-phrase-use{flex:none;max-width:100%;min-width:36px;min-height:34px;padding:5px 12px;text-align:center;border:1px solid var(--SmartThemeBorderColor,#777);border-radius:18px;background:color-mix(in srgb,currentColor 5%,transparent)}
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-empty{padding:10px 0}
    #qjs-selection-editor label{display:block;margin:16px 0 6px}
    #qjs-selection-editor input,#qjs-selection-editor textarea{display:block;width:100%;font:inherit;color:inherit;background:transparent;border:1px solid var(--SmartThemeBorderColor,#777);border-radius:4px;padding:8px}
    #qjs-selection-editor textarea{min-height:120px;resize:vertical;white-space:pre-wrap}
    #qjs-selection-edit-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
    #qjs-selection-edit-actions button{padding:8px 16px;min-height:44px;background:transparent;border:1px solid var(--SmartThemeBorderColor,#777);border-radius:4px}
    #qjs-selection-edit-error{color:#ef9999;overflow-wrap:anywhere;margin-top:8px}
    #qjs-selection-toolbar,#qjs-selection-float,#qjs-selection-confirm,#qjs-selection-notice,#qjs-selection-panel{
      --qjs-selection-text:var(--SmartThemeBodyColor,#eee);
      --qjs-selection-border:color-mix(in srgb,var(--qjs-selection-text) 12%,transparent);
      --qjs-selection-line:color-mix(in srgb,var(--qjs-selection-text) 8%,transparent);
      --qjs-selection-veil:color-mix(in srgb,var(--qjs-selection-text) 4%,transparent);
      --qjs-selection-hover:color-mix(in srgb,var(--qjs-selection-text) 10%,transparent);
      --qjs-selection-active:color-mix(in srgb,var(--qjs-selection-text) 14%,transparent);
    }
    #qjs-selection-toolbar,#qjs-selection-dialog,#qjs-selection-notice,#qjs-selection-panel-dialog,#qjs-selection-panel.qjs-selection-picker #qjs-selection-panel-dialog{
      background:#252525eb;background:rgb(from var(--SmartThemeBlurTintColor,#252525) r g b / .92);
      color:var(--qjs-selection-text);border-color:var(--qjs-selection-border);
      backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);
      box-shadow:0 8px 24px #0002,inset 0 1px 0 color-mix(in srgb,var(--qjs-selection-text) 8%,transparent);
    }
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-panel-dialog{
      background:#252525d6;background:rgb(from var(--SmartThemeBlurTintColor,#252525) r g b / .84);
    }
    #qjs-selection-toolbar{
      background:#25252566;background:color-mix(in srgb,var(--SmartThemeBlurTintColor,#252525) 40%,transparent);
      backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
    }
    #qjs-selection-toolbar button,#qjs-selection-panel button,#qjs-selection-actions button{transition:background-color .15s ease,color .15s ease,border-color .15s ease}
    #qjs-selection-confirm,#qjs-selection-panel:not(.qjs-selection-picker){background:#0005}
    #qjs-selection-dialog{border-radius:16px;padding:18px 20px;font-size:14px;line-height:1.55}
    #qjs-selection-dialog h3,#qjs-selection-panel h3{font-size:16px;font-weight:500}
    #qjs-selection-preview{padding:12px 14px;background:var(--qjs-selection-veil);border:1px solid var(--qjs-selection-line);border-radius:10px}
    #qjs-selection-actions{gap:10px}
    #qjs-selection-actions button,#qjs-selection-edit-actions button{border-color:var(--qjs-selection-border);border-radius:99px;font-size:14px}
    #qjs-selection-actions #qjs-selection-accept,#qjs-selection-edit-save{background:var(--qjs-selection-active);color:var(--qjs-selection-text);border-color:color-mix(in srgb,var(--qjs-selection-text) 20%,transparent);font-weight:500}
    #qjs-selection-actions button:hover:not(:disabled){background:var(--qjs-selection-hover)}
    #qjs-selection-actions #qjs-selection-accept:hover:not(:disabled){background:color-mix(in srgb,var(--qjs-selection-text) 20%,transparent)}
    #qjs-selection-notice{border-radius:10px}
    #qjs-selection-panel-dialog{border-radius:16px;font-size:14px}
    #qjs-selection-panel header{padding:12px 16px;border-bottom-color:var(--qjs-selection-line)}
    #qjs-selection-panel .qjs-selection-icon{border-radius:50%}
    #qjs-selection-panel button:hover:not(:disabled){background:var(--qjs-selection-hover)}
    #qjs-selection-toggles{padding:4px 0 16px;border:0;margin-bottom:4px}
    #qjs-selection-toggles h4,#qjs-selection-phrases-heading{margin:8px 0;font-size:13px;font-weight:500;color:var(--qjs-selection-text)}
    #qjs-selection-toggles label{position:relative;min-height:52px;padding:4px 2px;gap:16px}
    #qjs-selection-toggles .qjs-selection-feature-name{display:flex;align-items:center;gap:12px;min-width:0;line-height:1.5}
    #qjs-selection-toggles .qjs-selection-feature-name i{width:18px;flex:none;text-align:center;opacity:.75}
    #qjs-selection-toggles label+label{border-top:1px solid var(--qjs-selection-line)}
    #qjs-selection-toggles input{position:absolute;right:2px;top:50%;transform:translateY(-50%);width:40px;height:24px;margin:0;opacity:0;cursor:pointer;z-index:1}
    #qjs-selection-toggles .qjs-selection-switch{position:relative;width:40px;height:24px;flex:none;border-radius:99px;border:1px solid color-mix(in srgb,var(--qjs-selection-text) 24%,transparent);background:var(--qjs-selection-hover);box-sizing:border-box;pointer-events:none}
    #qjs-selection-toggles .qjs-selection-switch::before{content:'';position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:var(--qjs-selection-text);opacity:.65}
    #qjs-selection-toggles input:checked+.qjs-selection-switch{background:var(--qjs-selection-text);border-color:var(--qjs-selection-text)}
    #qjs-selection-toggles input:checked+.qjs-selection-switch::before{left:19px;opacity:1;background:var(--SmartThemeBlurTintColor,#252525)}
    #qjs-selection-toggles input:focus-visible+.qjs-selection-switch{outline:2px solid var(--qjs-selection-text);outline-offset:3px}
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-phrases-heading{display:none}
    #qjs-selection-group-tabs{gap:4px}
    #qjs-selection-group-tabs button{border:0;border-radius:99px;padding:6px 12px}
    #qjs-selection-group-tabs button[aria-selected=true]{background:var(--qjs-selection-active);font-weight:500}
    #qjs-selection-group-actions{border-bottom-color:var(--qjs-selection-line);padding-bottom:8px}
    .qjs-selection-phrase-row{border:1px solid var(--qjs-selection-line);border-radius:10px;background:var(--qjs-selection-veil);padding:4px 8px;margin-bottom:6px}
    .qjs-selection-phrase-text{padding:8px 4px}
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-panel-dialog{border-radius:14px}
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-panel-scroll{padding:4px 10px 10px}
    #qjs-selection-panel.qjs-selection-picker #qjs-selection-panel-tools{padding:2px 30px 6px 0;border-bottom:1px solid var(--qjs-selection-line)}
    #qjs-selection-panel.qjs-selection-picker .qjs-selection-phrase-row{background:transparent;border-radius:0;margin:0}
    #qjs-selection-panel.qjs-selection-picker .qjs-selection-phrase-use{border-color:var(--qjs-selection-border);background:var(--qjs-selection-veil);border-radius:99px}
    #qjs-selection-panel.qjs-selection-picker .qjs-selection-phrase-use:hover{background:var(--qjs-selection-hover);border-color:color-mix(in srgb,var(--qjs-selection-text) 22%,transparent)}
    #qjs-selection-editor input,#qjs-selection-editor textarea{background:var(--qjs-selection-veil);border-color:var(--qjs-selection-border);border-radius:8px}
    .qjs-selection-inline-input{display:inline;white-space:pre-wrap!important;overflow-wrap:anywhere;outline:2px solid #38bdf8!important;outline-offset:1px!important;box-shadow:0 0 0 4px #14212b!important;border-radius:2px;min-width:1ch;user-select:text!important;-webkit-user-select:text!important}
    #qjs-selection-inline-actions{position:fixed;z-index:2147483001;display:flex;gap:4px;padding:2px;border:1px solid color-mix(in srgb,currentColor 20%,transparent);border-radius:6px;background:var(--SmartThemeBlurTintColor,#252525);color:var(--SmartThemeBodyColor,#eee)}
    #qjs-selection-inline-actions[hidden]{display:none!important}
    #qjs-selection-inline-actions button{display:grid;place-items:center;width:30px;height:30px;padding:0;margin:0;border:0;border-radius:4px;background:transparent;color:inherit;font-size:15px;cursor:pointer}
    #qjs-selection-inline-actions button:hover{background:color-mix(in srgb,currentColor 10%,transparent)}
    #qjs-selection-inline-actions button:focus-visible{outline:2px solid currentColor}
    @media(prefers-reduced-motion:reduce){#qjs-selection-toolbar button,#qjs-selection-panel button,#qjs-selection-actions button{transition:none}}
    @media(hover:hover){#qjs-selection-float:hover{background:transparent}}
  `;
  const toolbar = make('div', 'qjs-selection-toolbar');
  toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', '选中文字操作'); toolbar.hidden = true;
  function iconButton(id, title, icon, parent) {
    const button = make('button', id, parent); button.type = 'button'; button.title = title; button.setAttribute('aria-label', title);
    const i = make('i', '', button); i.className = `fa-solid ${icon}`; i.setAttribute('aria-hidden', 'true');
    return button;
  }
  const eye = iconButton('qjs-selection-eye', '查看原文', 'fa-eye', toolbar);
  const trash = iconButton('qjs-selection-delete', '删除选中文字', 'fa-trash-can', toolbar);
  const replace = iconButton('qjs-selection-replace', '替换选中文字', 'fa-right-left', toolbar);
  const pencil = iconButton('qjs-selection-inline-edit', '编辑选中文字', 'fa-pen', toolbar);
  const inlineActions = make('div', 'qjs-selection-inline-actions'); inlineActions.hidden = true;
  const inlineSave = iconButton('qjs-selection-inline-save', '保存修改', 'fa-check', inlineActions);
  const inlineCancel = iconButton('qjs-selection-inline-cancel', '取消修改', 'fa-xmark', inlineActions);
  const floating = iconButton('qjs-selection-float', '当前为原文，恢复正常显示（可拖动）', 'fa-eye-slash', null); floating.hidden = true;
  floating.classList.add('qjs-selection-floating-ball');
  function floatingManagedExternally() { return floating.isConnected && (floating.parentNode !== doc.body || isDockedTarget(floating)); }
  const overlay = make('div', 'qjs-selection-confirm'); overlay.hidden = true;
  const dialog = make('div', 'qjs-selection-dialog', overlay); dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'qjs-selection-heading');
  const heading = make('h3', 'qjs-selection-heading', dialog); heading.textContent = '删除这段文字？';
  const preview = make('div', 'qjs-selection-preview', dialog);
  const actions = make('div', 'qjs-selection-actions', dialog);
  const cancel = make('button', 'qjs-selection-cancel', actions); cancel.type = 'button'; cancel.textContent = '取消';
  const accept = make('button', 'qjs-selection-accept', actions); accept.type = 'button'; accept.textContent = '删除';
  const notice = make('div', 'qjs-selection-notice'); notice.setAttribute('role', 'status'); notice.hidden = true;
  const panel = make('div', 'qjs-selection-panel'); panel.hidden = true;
  const panelDialog = make('div', 'qjs-selection-panel-dialog', panel);
  panelDialog.setAttribute('role', 'dialog'); panelDialog.setAttribute('aria-modal', 'true'); panelDialog.setAttribute('aria-labelledby', 'qjs-selection-panel-title');
  const panelHeader = make('header', '', panelDialog);
  const panelTitle = make('h3', 'qjs-selection-panel-title', panelHeader);
  const panelClose = iconButton('qjs-selection-panel-close', '关闭', 'fa-xmark', panelHeader); panelClose.className = 'qjs-selection-icon';
  const panelScroll = make('div', 'qjs-selection-panel-scroll', panelDialog);
  const toggles = make('div', 'qjs-selection-toggles', panelScroll);
  make('h4', '', toggles).textContent = '功能开关';
  function featureToggle(id, title, checked, icon) {
    const label = make('label', '', toggles);
    const name = make('span', '', label); name.className = 'qjs-selection-feature-name';
    const glyph = make('i', '', name); glyph.className = `fa-solid ${icon}`; glyph.setAttribute('aria-hidden', 'true');
    make('span', '', name).textContent = title;
    const input = make('input', id, label); input.type = 'checkbox'; input.setAttribute('role', 'switch'); input.checked = checked;
    const track = make('span', '', label); track.className = 'qjs-selection-switch'; track.setAttribute('aria-hidden', 'true');
    return input;
  }
  const deleteToggle = featureToggle('qjs-selection-enable-delete', '删除', config.deleteEnabled, 'fa-trash-can');
  const replaceToggle = featureToggle('qjs-selection-enable-replace', '替换', config.replaceEnabled, 'fa-right-left');
  const inlineEditToggle = featureToggle('qjs-selection-enable-edit', '编辑', config.editEnabled, 'fa-pen');
  const persistentEyeToggle = featureToggle('qjs-selection-persistent-eye', '小眼睛悬浮球常驻', config.persistentEye, 'fa-eye');
  make('h4', 'qjs-selection-phrases-heading', panelScroll).textContent = '快捷语';
  const panelTools = make('div', 'qjs-selection-panel-tools', panelScroll);
  const tabs = make('div', 'qjs-selection-group-tabs', panelTools); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', '快捷语分组');
  const groupAdd = iconButton('qjs-selection-group-add', '添加分组', 'fa-plus', panelTools); groupAdd.className = 'qjs-selection-icon';
  const groupActions = make('div', 'qjs-selection-group-actions', panelScroll);
  const groupEdit = iconButton('qjs-selection-group-edit', '重命名分组', 'fa-pen', groupActions); groupEdit.className = 'qjs-selection-icon';
  const groupDelete = iconButton('qjs-selection-group-delete', '删除分组', 'fa-trash-can', groupActions); groupDelete.className = 'qjs-selection-icon';
  const phraseAdd = iconButton('qjs-selection-phrase-add', '添加快捷语', 'fa-plus', groupActions); phraseAdd.className = 'qjs-selection-icon';
  const phraseList = make('div', 'qjs-selection-phrase-list', panelScroll);
  const empty = make('div', 'qjs-selection-empty', panelScroll);
  const editor = make('form', 'qjs-selection-editor', panelScroll); editor.hidden = true;
  const editNameLabel = make('label', '', editor); editNameLabel.textContent = '分组名称'; editNameLabel.htmlFor = 'qjs-selection-edit-name';
  const editName = make('input', 'qjs-selection-edit-name', editor); editName.maxLength = 80;
  const editTextLabel = make('label', '', editor); editTextLabel.textContent = '快捷语内容'; editTextLabel.htmlFor = 'qjs-selection-edit-text';
  const editText = make('textarea', 'qjs-selection-edit-text', editor);
  const editError = make('div', 'qjs-selection-edit-error', editor); editError.setAttribute('role', 'alert');
  const editActions = make('div', 'qjs-selection-edit-actions', editor);
  const editCancel = make('button', 'qjs-selection-edit-cancel', editActions); editCancel.type = 'button'; editCancel.textContent = '取消';
  const editSave = make('button', 'qjs-selection-edit-save', editActions); editSave.type = 'submit'; editSave.textContent = '保存';
  const currentGroup = () => config.groups.find(g => g.id === activeGroup);
  function renderPanel() {
    const managing = panelMode === 'settings';
    panelTitle.textContent = editorState ? (editorState.kind === 'group' ? '编辑分组' : '编辑快捷语') : managing ? '选中文字助手设置' : '替换为';
    toggles.hidden = !managing || !!editorState;
    panelTools.hidden = groupActions.hidden = phraseList.hidden = !!editorState;
    editor.hidden = !editorState;
    groupAdd.hidden = !managing;
    if (!currentGroup()) activeGroup = config.groups[0]?.id;
    const group = currentGroup();
    groupEdit.disabled = groupDelete.disabled = phraseAdd.disabled = !group;
    groupDelete.disabled = !group || group.id === defaultGroupId;
    groupActions.hidden = !managing || !!editorState;
    tabs.replaceChildren(); phraseList.replaceChildren();
    for (const g of config.groups) {
      const tab = make('button', '', tabs); tab.type = 'button'; tab.textContent = g.name;
      tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', String(g.id === activeGroup));
      tab.onclick = () => { activeGroup = g.id; renderPanel(); };
    }
    for (const phrase of group?.phrases || []) {
      const row = make('div', '', phraseList); row.className = 'qjs-selection-phrase-row';
      if (managing) {
        const label = make('span', '', row); label.className = 'qjs-selection-phrase-text'; label.textContent = phrase.text;
        const edit = iconButton('', '编辑快捷语', 'fa-pen', row); edit.className = 'qjs-selection-icon'; edit.onclick = () => openEditor('phrase', phrase);
        const remove = iconButton('', '删除快捷语', 'fa-trash-can', row); remove.className = 'qjs-selection-icon';
        remove.onclick = () => { if (!host.confirm('删除这条快捷语？')) return; group.phrases = group.phrases.filter(p => p.id !== phrase.id); saveConfig(); renderPanel(); };
      } else {
        const use = make('button', '', row); use.type = 'button'; use.className = 'qjs-selection-phrase-use'; use.textContent = phrase.text;
        use.onclick = () => commitReplacement(phrase.text);
      }
    }
    empty.hidden = !!editorState || !!group?.phrases.length;
    empty.textContent = !config.groups.length ? '暂无分组' : '暂无快捷语';
    deleteToggle.checked = config.deleteEnabled; replaceToggle.checked = config.replaceEnabled;
    inlineEditToggle.checked = config.editEnabled;
    persistentEyeToggle.checked = config.persistentEye;
    layoutOverlays();
  }
  function openPanel(mode) {
    panelMode = mode; editorState = null; panel.hidden = false; toolbar.hidden = floating.hidden = true;
    panel.classList.toggle('qjs-selection-picker', mode === 'replace');
    panelDialog.setAttribute('aria-modal', String(mode === 'settings'));
    renderPanel();
    if (mode === 'settings') panelClose.focus({ preventScroll: true });
    schedule();
  }
  function closePanel() {
    if (busy) return;
    panel.hidden = true; panelMode = null; editorState = null; pending = null; schedule();
  }
  function openEditor(kind, item = null) {
    editorState = { kind, id: item?.id, group: activeGroup };
    editNameLabel.hidden = editName.hidden = kind !== 'group';
    editTextLabel.hidden = editText.hidden = kind !== 'phrase';
    editName.value = kind === 'group' ? item?.name || '' : '';
    editText.value = kind === 'phrase' ? item?.text || '' : '';
    editError.textContent = ''; renderPanel();
    (kind === 'group' ? editName : editText).focus({ preventScroll: true });
  }
  listen(deleteToggle, 'change', () => { config.deleteEnabled = deleteToggle.checked; saveConfig(); });
  listen(replaceToggle, 'change', () => { config.replaceEnabled = replaceToggle.checked; saveConfig(); });
  listen(inlineEditToggle, 'change', () => { config.editEnabled = inlineEditToggle.checked; saveConfig(); schedule(); });
  listen(persistentEyeToggle, 'change', () => {
    config.persistentEye = persistentEyeToggle.checked;
    if (!config.persistentEye) restoreRaw(undefined, true);
    saveConfig();
  });
  listen(groupAdd, 'click', () => openEditor('group'));
  listen(groupEdit, 'click', () => openEditor('group', currentGroup()));
  listen(groupDelete, 'click', () => {
    if (!currentGroup() || activeGroup === defaultGroupId) return;
    if (!host.confirm('删除这个分组及其中所有快捷语？')) return;
    config.groups = config.groups.filter(g => g.id !== activeGroup); saveConfig(); renderPanel();
  });
  listen(phraseAdd, 'click', () => openEditor('phrase'));
  listen(editCancel, 'click', () => { editorState = null; renderPanel(); panelClose.focus({ preventScroll: true }); });
  listen(editor, 'submit', e => {
    e.preventDefault();
    if (!editorState) return;
    const { kind, id, group: groupId } = editorState;
    const value = kind === 'group' ? editName.value.trim() : editText.value;
    if (!value.trim()) { editError.textContent = kind === 'group' ? '请输入分组名称。' : '请输入快捷语内容。'; return; }
    if (kind === 'group') {
      const group = config.groups.find(g => g.id === id);
      if (group) group.name = value;
      else { const group = { id: uid(), name: value, phrases: [] }; config.groups.push(group); activeGroup = group.id; }
    } else {
      const group = config.groups.find(g => g.id === groupId);
      if (!group) { editError.textContent = '分组已不存在。'; return; }
      const phrase = group.phrases.find(p => p.id === id);
      if (phrase) phrase.text = value; else group.phrases.push({ id: uid(), text: value });
    }
    if (!saveConfig()) return;
    editorState = null; renderPanel(); panelClose.focus({ preventScroll: true });
  });
  listen(panelClose, 'click', closePanel);
  listen(panel, 'click', e => { if (e.target === panel) closePanel(); });
  for (const type of ['pointerdown', 'mousedown']) listen(panel, type, e => {
    if (panelMode === 'replace' && e.target.closest('button')) e.preventDefault();
  });
  listen(doc, 'pointerdown', e => {
    if (panelMode === 'replace' && !panel.contains(e.target) && !toolbar.contains(e.target)) closePanel();
  }, true);
  async function commitReplacement(value) {
    const p = pending;
    if (!p || busy || !config.replaceEnabled) return;
    if (blocked() || !sameSnapshot(p, snapshot(p.id))) { closePanel(); notify('消息或聊天已变化，已取消替换，请重新选择。'); return; }
    const located = p.area.isConnected && locateSource(p.area, p.range, p.text);
    if (p.range.toString() !== p.selected || !located || located.start !== p.start || located.end !== p.end) {
      closePanel(); notify('显示内容已变化，请重新选择，或点眼睛查看原文。'); return;
    }
    busy = true;
    panel.querySelectorAll('button').forEach(button => { button.disabled = true; });
    try {
      deleteSlice(p.text, p.start, p.end);
      const next = p.text.slice(0, p.start) + value + p.text.slice(p.end);
      await saveEditedMessage(p, next);
    } catch (e) { console.error('[千机伞·选中文字助手]', e); notify('替换或保存失败，请核对消息后再试。'); }
    finally { busy = false; panel.querySelectorAll('button').forEach(button => { button.disabled = false; }); closePanel(); }
  }
  let noticeTimer;
  function notify(text) {
    if (disposed) return;
    notice.textContent = text; notice.hidden = false; layoutOverlays();
    host.clearTimeout(noticeTimer);
    noticeTimer = host.setTimeout(() => { notice.hidden = true; }, 6000);
  }
  function position(el, point) { el.style.left = `${point.x}px`; el.style.top = `${point.y}px`; }
  let inlineVisibilityTimer = 0, inlineSettleUntil = 0;
  function settleInlineViewport() {
    if (!inlineEdit) return;
    inlineSettleUntil = Date.now() + 1600;
    if (!inlineVisibilityTimer) checkInlineViewport();
  }
  function checkInlineViewport() {
    inlineVisibilityTimer = 0;
    if (!inlineEdit) return;
    revealInlineCaret(); schedule();
    if (Date.now() < inlineSettleUntil) inlineVisibilityTimer = host.setTimeout(checkInlineViewport, 60);
  }
  function revealInlineCaret() {
    const edit = inlineEdit;
    if (!edit || doc.activeElement !== edit.input) return;
    const selection = host.getSelection();
    const range = selection?.rangeCount && selection.getRangeAt(0).cloneRange();
    const hasCaret = range && edit.input.contains(range.endContainer);
    if (hasCaret) range.collapse(false);
    const caretRect = () => {
      const rect = hasCaret && range.getBoundingClientRect();
      return rect?.height ? rect : edit.input.getClientRects()[0];
    };
    const v = viewport();
    for (let parent = edit.input.parentElement; parent; parent = parent.parentElement) {
      if (parent !== doc.scrollingElement && !/(auto|scroll)/.test(host.getComputedStyle(parent).overflowY)) continue;
      const rect = caretRect(); if (!rect) return;
      const bounds = parent === doc.scrollingElement ? { top: v.top, bottom: v.top + v.height } : parent.getBoundingClientRect();
      const top = Math.max(bounds.top, v.top) + 16, bottom = Math.min(bounds.bottom, v.top + v.height) - 52;
      if (bottom <= top) continue;
      const delta = rect.top < top ? rect.top - top : rect.bottom > bottom ? rect.bottom - bottom : 0;
      if (delta) parent.scrollTop += delta;
    }
  }
  function layoutOverlays() {
    const v = viewport();
    if (inlineEdit) {
      const rect = inlineEdit.input.getBoundingClientRect();
      const bounds = inlineActions.getBoundingClientRect();
      position(inlineActions, clampPoint(rect.right, rect.bottom + 8, bounds.width, bounds.height, v));
    }
    // Fixed elements otherwise use the layout viewport, which can extend offscreen
    // when a mobile browser zooms, pans or changes its visible height.
    position(overlay, { x: v.left, y: v.top });
    overlay.style.width = `${v.width}px`; overlay.style.height = `${v.height}px`;
    if (panelMode === 'replace' && pending) {
      panel.style.width = `${Math.min(304, Math.max(1, v.width - 16))}px`; panel.style.height = 'auto';
      panelDialog.style.maxHeight = `${Math.max(1, Math.min(240, v.height - 16))}px`;
      const rects = [...pending.range.getClientRects()];
      const visible = rects.filter(r => r.bottom >= v.top && r.top <= v.top + v.height);
      const rect = visible.at(-1) || rects.at(-1);
      if (rect) {
        const height = panel.getBoundingClientRect().height;
        placeToolbar({ x: rect.right + 12, y: rect.bottom + height + 22 <= v.top + v.height ? rect.bottom + 22 : rect.top - height - 16 }, v, panel, visible);
      }
    } else {
      position(panel, { x: v.left, y: v.top }); panel.style.width = `${v.width}px`; panel.style.height = `${v.height}px`;
      panelDialog.style.maxHeight = '100%';
    }
    if (!notice.hidden) {
      const css = host.getComputedStyle(overlay);
      const left = parseFloat(css.paddingLeft) || 12, right = parseFloat(css.paddingRight) || 12;
      const top = parseFloat(css.paddingTop) || 12, bottom = parseFloat(css.paddingBottom) || 12;
      notice.style.maxWidth = `${Math.max(1, v.width - left - right)}px`;
      notice.style.maxHeight = `${Math.max(1, v.height - top - bottom)}px`;
      const r = notice.getBoundingClientRect();
      position(notice, { x: v.left + left + Math.max(0, (v.width - left - right - r.width) / 2),
        y: Math.max(v.top + top, v.top + v.height - bottom - r.height) });
    }
  }
  function generationLocked() {
    const c = context();
    return generating || !!(c.streamingProcessor && !c.streamingProcessor.isFinished)
      || doc.body.matches('[data-generating="true"],[data-swiping="true"]');
  }
  function blocked() { return busy || generationLocked(); }
  function snapshot(id) {
    const c = context(), token = c.chat?.[id];
    if (typeof token?.mes !== 'string') return null;
    return { chat: c.getCurrentChatId?.() ?? c.chatId, messages: c.chat, character: c.characterId, group: c.groupId, id, swipe: token.swipe_id, text: token.mes, token,
      editing: !!doc.querySelector('#chat .mes[mesid="' + id + '"] :is(.edit_textarea,#curEditTextarea,.reasoning_edit_textarea)') };
  }
  function areaOf(node) {
    const el = node?.nodeType === 1 ? node : node?.parentElement;
    return el?.closest('.qjs-selection-raw, .mes_text');
  }
  let mappingReason = '';
  function locateSource(area, range, text) {
    mappingReason = '';
    return locateStructured(area, range, text) || locateRenderedContext(area, range, text);
  }
  function locateRenderedContext(area, range, text, previewOnly = false) {
    if (!area.contains(range.startContainer) || !area.contains(range.endContainer) || area.classList.contains('qjs-selection-raw')) return null;
    let shown = '';
    const boundaries = new WeakMap(), textPoints = new WeakMap();
    function walk(node) {
      if (node.nodeType === 3) {
        const css = host.getComputedStyle(node.parentElement);
        const transform = css.textTransform;
        const collapses = ['normal', 'nowrap'].includes(css.whiteSpace);
        const previous = node.previousSibling, next = node.nextSibling;
        const block = el => el?.nodeType === 1 && /^(block|flow-root|list-item)$/.test(host.getComputedStyle(el).display);
        // Serializer whitespace between paragraphs is not another paragraph break.
        // Preserve a boundary entry for every DOM offset even when no text is emitted.
        const formatting = collapses && /^\s+$/.test(node.data) && (block(previous) || block(next));
        const skip = !formatting && ['normal', 'nowrap'].includes(css.whiteSpace) && previous?.nodeName === 'BR'
          ? (node.data.match(/^\r?\n/)?.[0].length || 0) : 0;
        const points = [shown.length];
        let offset = 0;
        for (const char of node.data) {
          const value = transform === 'uppercase' ? char.toUpperCase() : transform === 'lowercase' ? char.toLowerCase() : char;
          if (char.length === 2) points.push(undefined);
          if (!formatting && offset >= skip) shown += value;
          offset += char.length; points.push(shown.length);
        }
        textPoints.set(node, points);
      }
      else if (node.nodeType === 1) {
        // Ordinary containers are traversed regardless of their tag name.
        // Controls and embedded surfaces do not expose ordinary message text.
        if (node.matches('input,textarea,select,button,iframe,object,embed,canvas,video,audio,script,style,template') || node.shadowRoot) {
          return;
        }
        const css = host.getComputedStyle(node);
        if (node.hidden || css.display === 'none' || css.visibility !== 'visible' || Number(css.opacity) === 0) {
          return;
        }
        if (node.tagName === 'BR') shown += '\n';
        else {
          const points = [shown.length];
          for (const child of node.childNodes) { walk(child); points.push(shown.length); }
          boundaries.set(node, points);
          if (node.tagName === 'P' || (node !== area && css.display === 'block')) shown += '\n\n';
        }
      } else if (node.nodeType === 8) { return;
      } else throw new Error('Unknown node');
    }
    function boundary(node, offset) {
      return node.nodeType === 3 ? textPoints.get(node)?.[offset] : boundaries.get(node)?.[offset];
    }
    try {
      walk(area);
      const from = boundary(range.startContainer, range.startOffset), to = boundary(range.endContainer, range.endOffset);
      const located = locateContext(text, shown, from, to, previewOnly);
      if (!located) mappingReason = '选区与原文不一致，或附近文字不足以确定唯一位置';
      return located;
    } catch (e) { mappingReason = e.message; return null; }
  }
  function locateStructured(area, range, text) {
    if (!area.contains(range.startContainer) || !area.contains(range.endContainer)) return null;
    const prefix = doc.createRange();
    prefix.selectNodeContents(area); prefix.setEnd(range.startContainer, range.startOffset);
    const from = prefix.toString().length;
    prefix.setEnd(range.endContainer, range.endOffset);
    const to = prefix.toString().length;
    if (from >= to) return null;
    if (area.classList.contains('qjs-selection-raw')) {
      return area.textContent === text ? { start: from, end: to } : null;
    }
    if (text.length > 200000) return null;
    // Match the whole message in order. Only explicit DOM structures may consume
    // source newlines/format markers; never search ahead for a matching substring.
    const offsets = [], markers = [];
    let at = 0, count = 0;
    function fail() { throw new Error('Uncertain source mapping'); }
    function newline(min, max) {
      let n = 0;
      while (n < max && (text[at] === '\n' || text.slice(at, at + 2) === '\r\n')) {
        at += text[at] === '\r' ? 2 : 1; n++;
      }
      if (n < min) fail();
    }
    function marker(value) {
      if (!text.startsWith(value, at)) fail();
      markers.push([at, at + value.length]); at += value.length;
    }
    function walk(node) {
      if (++count > 4000) fail();
      if (node.nodeType === 8) return;
      if (node.nodeType === 3) {
        for (let i = 0; i < node.length; i++) {
          if (node.data[i] !== text[at]) fail();
          offsets.push(at++);
        }
        return;
      }
      if (node.nodeType !== 1) fail();
      const tag = node.tagName;
      if (node !== area && !['CONTENT', 'DIV', 'P', 'BR', 'SPAN', 'Q', 'STRONG', 'B', 'EM', 'I', 'S', 'DEL', 'CODE'].includes(tag)) fail();
      const css = host.getComputedStyle(node);
      if (node.hidden || node.hasAttribute('contenteditable') || css.display === 'none' || css.visibility !== 'visible' ||
          Number(css.opacity) === 0 || css.textTransform !== 'none' || css.order !== '0' ||
          /flex|grid/.test(css.display)) fail();
      for (const pseudo of ['::before', '::after']) {
        const content = host.getComputedStyle(node, pseudo).content;
        if (content && !['none', 'normal', '""', "''"].includes(content)) fail();
      }
      if (tag === 'BR') { newline(1, 1); return; }
      let wrap = null;
      if (['STRONG', 'B', 'EM', 'I', 'S', 'DEL', 'CODE'].includes(tag)) {
        const options = ['STRONG', 'B'].includes(tag) ? ['**', '__'] :
          ['EM', 'I'].includes(tag) ? ['*', '_'] : ['S', 'DEL'].includes(tag) ? ['~~'] : ['`'];
        wrap = options.find(s => text.startsWith(s, at));
        // Literal inline HTML is outside the supported grammar as well.
        if (!wrap) fail();
        marker(wrap);
      }
      const children = Array.from(node.childNodes);
      let previous = null;
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (previous?.nodeName === 'BR' && child.nodeType === 3 && /^[\r\n]/.test(child.data)) {
          if (!['normal', 'nowrap'].includes(css.whiteSpace)) fail();
          // HTML serializers often emit a source newline immediately after <br>.
          // It collapses in normal CSS and must not consume a second raw newline.
          const skip = child.data.startsWith('\r\n') ? 2 : 1;
          for (let j = 0; j < skip; j++) offsets.push(null);
          for (let j = skip; j < child.length; j++) {
            if (child.data[j] !== text[at]) fail();
            offsets.push(at++);
          }
          previous = child; continue;
        }
        const next = children.slice(i + 1).find(n => n.nodeType !== 3 || !/^[\r\n]*$/.test(n.data));
        const formatting = child.nodeType === 3 && /^[\r\n]+$/.test(child.data) &&
          ((previous?.nodeName === 'P' && (!next || next.nodeName === 'P')) ||
           (previous?.nodeName === 'BR') || (!previous && next?.nodeName === 'P'));
        if (formatting) { for (let j = 0; j < child.length; j++) offsets.push(null); continue; }
        if (child.nodeName === 'P' && previous?.nodeName === 'P') newline(2, Infinity);
        walk(child); previous = child;
      }
      if (wrap) marker(wrap);
    }
    try {
      walk(area);
      if (at !== text.length || offsets.length !== area.textContent.length) return null;
      // Endpoints on generated whitespace are not a reliable deletion boundary.
      const start = offsets[from], last = offsets[to - 1];
      if (!Number.isInteger(start) || !Number.isInteger(last)) return null;
      const end = last + 1;
      if (markers.some(([a, b]) => a < end && b > start)) return null;
      deleteSlice(text, start, end);
      return { start, end };
    } catch { return null; }
  }
  function readSelection() {
    const selection = host.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
    const range = selection.getRangeAt(0), area = areaOf(range.startContainer);
    if (!area || area !== areaOf(range.endContainer) || !area.isConnected || area.closest('#qjs-selection-confirm')) return null;
    if (area.classList.contains('qjs-selection-source-hidden')) return null;
    const row = area.closest('.mes[mesid]');
    if (!row?.closest('#chat') || row.querySelector('.edit_textarea,#curEditTextarea,.reasoning_edit_textarea')) return null;
    const id = Number(row.getAttribute('mesid'));
    if (!Number.isInteger(id) || id < 0) return null;
    return { id, area, range: range.cloneRange() };
  }
  // Message reads and text alignment belong only to explicit button actions.
  function captureSelection() {
    const current = readSelection();
    if (!current) return null;
    const { id, area, range } = current;
    const selected = range.toString();
    if (!selected.trim()) return null;
    const snap = snapshot(id); if (!snap) return null;
    const view = rawViews.get(id);
    if (view?.preview === area && !sameSnapshot(view.snap, snap)) {
      restoreRaw(); notify('消息已变化，请重新选择。'); schedule(); return null;
    }
    const located = locateSource(area, range, snap.text);
    return { ...snap, ...located, area, selected, range };
  }
  function clearSelection() {
    const selection = host.getSelection();
    if (areaOf(selection?.anchorNode)?.closest('#chat')) selection.removeAllRanges();
    endpointMemory = picked = null;
  }
  function captureEditableSelection() {
    if (blocked()) return null;
    const p = captureSelection();
    if (!p) return null;
    if (p.start === undefined) {
      const reason = mappingReason || '选区定位失败';
      notify(`无法准确定位原文（${reason}），请点眼睛查看原文后重新选择。`);
      return null;
    }
    try { deleteSlice(p.text, p.start, p.end); } catch { notify('无法安全定位选区，请重新选择。'); return null; }
    return p;
  }
  async function saveEditedMessage(p, next) {
    if (next === p.text) return;
    const keepRaw = rawViews.get(p.id)?.preview === p.area;
    const readingPosition = keepRaw ? captureReadingPosition() : null;
    restoreRaw(p.id); clearSelection();
    try {
      let writing = false;
      const isCurrent = () => {
        // The TT import may yield before the first write. Later checks run after our own edit events.
        if (writing) return sameSnapshot({ ...p, text: next }, snapshot(p.id));
        writing = !disposed && !generationLocked() && sameSnapshot(p, snapshot(p.id));
        return writing;
      };
      if (!sameSnapshot(p, snapshot(p.id)) || !await saveHostMessage(context(), p.id, p.token, next, isCurrent)) {
        notify('消息或聊天已变化，请重新选择。');
      }
    } finally {
      const current = keepRaw && !disposed ? snapshot(p.id) : null;
      const area = doc.querySelector(`.mes[mesid="${p.id}"] .mes_text`);
      if (current && area && (current.text === next || current.text === p.text) && sameSnapshot({ ...p, text: current.text }, current)) {
        showRaw({ ...current, area });
        preserveReadingPosition(readingPosition);
      }
      schedule();
    }
  }
  function restoreRaw(id, returnPosition = false) {
    const views = id === undefined ? [...rawViews.values()] : [rawViews.get(id)].filter(Boolean);
    if (!views.length) return;
    const readingPosition = returnPosition ? captureReadingPosition() : null;
    for (const view of views) {
      view.source.classList.remove('qjs-selection-source-hidden'); view.preview.remove(); rawViews.delete(view.snap.id);
    }
    raw = [...rawViews.values()].at(-1) || null;
    clearSelection(); floating.hidden = true;
    preserveReadingPosition(readingPosition);
  }
  function showRaw(p) {
    const source = p.area;
    const text = doc.createElement('div'); text.className = 'qjs-selection-raw'; text.textContent = p.text;
    const typography = host.getComputedStyle(source);
    for (const property of ['font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch', 'line-height', 'letter-spacing', 'word-spacing']) {
      text.style.setProperty(property, typography.getPropertyValue(property));
    }
    source.after(text); source.classList.add('qjs-selection-source-hidden'); raw = { source, preview: text, snap: p };
    rawViews.set(p.id, raw); clearSelection();
    return text;
  }
  function visibleFloor() {
    const chat = doc.querySelector('#chat');
    if (!chat) return null;
    const { left, top, width, height } = readChatViewport(chat);
    if (!width || !height) return null;
    const bottom = top + height, right = left + width;
    const middle = (top + bottom) / 2;
    function targetFor(row) {
      if (!row || !chat.contains(row) || row.querySelector('.edit_textarea,#curEditTextarea,.reasoning_edit_textarea')) return null;
      const id = Number(row.getAttribute('mesid'));
      if (!Number.isInteger(id) || id < 0) return null;
      const area = rawViews.get(id)?.preview || row.querySelector('.mes_text');
      return area?.isConnected ? { id, area } : null;
    }
    // The reading line usually intersects a row. Only gaps need a geometry scan.
    for (const hit of doc.elementsFromPoint((left + right) / 2, middle)) {
      const target = targetFor(hit.closest('.mes[mesid]'));
      if (target) return target;
    }
    let best = null, distance = Infinity;
    for (const row of chat.querySelectorAll('.mes[mesid]')) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom <= top || rect.top >= bottom || rect.right <= left || rect.left >= right) continue;
      const d = Math.max(rect.top - middle, middle - rect.bottom, 0);
      if (d >= distance) continue;
      const target = targetFor(row);
      if (target) { distance = d; best = target; }
    }
    return best;
  }
  function captureReadingPosition() {
    const target = visibleFloor();
    if (!target) return null;
    const row = target.area.closest('.mes[mesid]'), rect = row.getBoundingClientRect();
    const chat = readChatViewport(row.closest('#chat'));
    const y = Math.max(rect.top, Math.min(rect.bottom, chat.top + chat.height / 2));
    const containers = [];
    for (let element = row.parentElement; element; element = element.parentElement) {
      if (element === doc.scrollingElement || /(auto|scroll)/.test(host.getComputedStyle(element).overflowY)) {
        const top = element === doc.scrollingElement ? 0 : element.getBoundingClientRect().top;
        containers.push({ element, offset: y - top });
      }
    }
    const area = target.area, candidates = [], walker = doc.createTreeWalker(area, 4);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.data.trim() || node.parentElement.closest('script,style,textarea,button')) continue;
      const range = doc.createRange(); range.selectNodeContents(node);
      if (!range.getClientRects().length) continue;
      const bounds = range.getBoundingClientRect();
      if (bounds.bottom < chat.top || bounds.top > chat.top + chat.height) continue;
      // Find a character near the reading line even in a single long raw text node.
      let low = 0, high = node.length - 1;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        range.setStart(node, middle); range.setEnd(node, middle + 1);
        if (range.getBoundingClientRect().bottom < y) low = middle + 1; else high = middle;
      }
      range.setStart(node, low); range.setEnd(node, low + 1);
      const point = range.getBoundingClientRect();
      const lineStart = node.data.lastIndexOf('\n', low - 1) + 1;
      const lineEnd = node.data.indexOf('\n', low);
      const start = Math.max(lineStart, low - 32), end = Math.min(lineEnd < 0 ? node.length : lineEnd, low + 48);
      const snippet = node.data.slice(start, end);
      if (snippet.trim().length < 8) continue;
      candidates.push({ snippet, offset: low - start, y: point.top, distance: Math.abs(point.top - y) });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    return { row, fraction: rect.height ? (y - rect.top) / rect.height : 0, containers, candidates };
  }
  function preserveReadingPosition(anchor) {
    if (!anchor?.row.isConnected) return;
    const id = Number(anchor.row.getAttribute('mesid'));
    const area = rawViews.get(id)?.preview || anchor.row.querySelector('.mes_text');
    const nodes = [], walker = doc.createTreeWalker(area, 4);
    let node, text = '';
    while ((node = walker.nextNode())) { nodes.push({ node, start: text.length }); text += node.data; }
    let match = null;
    for (const candidate of anchor.candidates) {
      const at = text.indexOf(candidate.snippet);
      if (at < 0 || text.indexOf(candidate.snippet, at + 1) >= 0) continue;
      const offset = at + candidate.offset;
      const entry = nodes.find(item => item.start <= offset && item.start + item.node.length > offset);
      if (!entry) continue;
      const range = doc.createRange();
      range.setStart(entry.node, offset - entry.start); range.setEnd(entry.node, offset - entry.start + 1);
      if (!range.getClientRects().length || !range.getBoundingClientRect().height) continue;
      match = { range, y: candidate.y }; break;
    }
    // Recompute geometry from inner to outer scroll containers after reflow.
    for (const { element, offset } of anchor.containers) {
      if (!element.isConnected) continue;
      const rect = anchor.row.getBoundingClientRect();
      const top = element === doc.scrollingElement ? 0 : element.getBoundingClientRect().top;
      const delta = match ? match.range.getBoundingClientRect().top - match.y
        : rect.top + rect.height * anchor.fraction - top - offset;
      element.scrollTo({ top: element.scrollTop + delta,
        left: element.scrollLeft, behavior: 'instant' });
    }
  }
  function setEyeState(button, isRaw, draggable = false) {
    if (button.getAttribute('aria-pressed') === String(isRaw)) return;
    button.title = (isRaw ? '当前为原文，恢复正常显示' : '当前为正常显示，查看原文') + (draggable ? '（可拖动）' : '');
    button.setAttribute('aria-label', button.title); button.setAttribute('aria-pressed', String(isRaw));
    button.firstElementChild.className = `fa-solid ${isRaw ? 'fa-eye-slash' : 'fa-eye'}`;
  }
  function closeConfirm() {
    if (busy) return;
    pending = null; overlay.hidden = true; accept.disabled = cancel.disabled = false; schedule();
  }
  function reset() { cancelInlineEdit(); restoreRaw(); clearSelection(); pending = null; overlay.hidden = panel.hidden = true; panelMode = null; toolbar.hidden = floating.hidden = true; schedule(); }
  // Layout can change after selection, for example when an inline image loads.
  // Watch the active message and overlay only while they can affect placement.
  const selectionLayout = new ResizeObserver(schedule);
  let watchedArea = null, watchedOverlay = null;
  function watchPlacement(area, overlay) {
    if (area === watchedArea && overlay === watchedOverlay) return;
    selectionLayout.disconnect();
    watchedArea = area; watchedOverlay = overlay;
    if (!area) return;
    selectionLayout.observe(area);
    const chat = area.closest('#chat');
    if (chat) selectionLayout.observe(chat);
    selectionLayout.observe(overlay);
  }
  function placeToolbar(preferred, v, element, selectedRects = [], alternateY = null) {
    const bounds = element.getBoundingClientRect(), width = bounds.width, height = bounds.height;
    const origin = clampPoint(preferred.x, preferred.y, width, height, v);
    const obstacles = new Map(), seen = new Set(), queue = [origin];
    if (alternateY !== null) queue.push(clampPoint(origin.x, alternateY, width, height, v));
    const inspected = new Set();
    selectedRects.forEach((rect, index) => obstacles.set(index, rect));
    const dock = doc.getElementById('st-tools-dock')?.shadowRoot;
    for (const control of dock?.querySelectorAll('.hub,.list') || []) {
      const rect = control.getBoundingClientRect();
      if (rect.width && rect.height && host.getComputedStyle(control).visibility === 'visible') obstacles.set(control, rect);
    }
    const overlap = (p, r) => Math.max(0, Math.min(p.x + width + 6, r.right) - Math.max(p.x - 6, r.left)) *
      Math.max(0, Math.min(p.y + height + 6, r.bottom) - Math.max(p.y - 6, r.top));
    let best = origin, bestArea = Infinity;
    // Look through our own overlay to the first surface the user could touch.
    // A wallpaper or the transparent parent of a floating button is not a control.
    for (let attempts = 0; queue.length && attempts < 48; attempts++) {
      queue.sort((a, b) => Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y));
      const point = queue.shift(), key = `${point.x},${point.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const dx of [1, width / 2, width - 1]) for (const dy of [1, height / 2, height - 1]) {
        const hit = doc.elementsFromPoint(point.x + dx, point.y + dy)
          .find(el => !el.closest('#qjs-selection-toolbar,#qjs-selection-float,#qjs-selection-confirm,#qjs-selection-notice,#qjs-selection-panel'));
        if (!hit || inspected.has(hit)) continue;
        inspected.add(hit);
        const control = hit.closest('button,a[href],input,select,textarea,summary,iframe,[role="button"],.interactable')
          || (host.getComputedStyle(hit).cursor === 'pointer' ? hit : null);
        if (control && !control.contains(picked?.area) && !obstacles.has(control)) {
          obstacles.set(control, control.getBoundingClientRect());
        }
      }
      let area = 0;
      for (const r of obstacles.values()) area += overlap(point, r);
      if (area < bestArea) { bestArea = area; best = point; }
      if (!area) { best = point; break; }
      for (const r of obstacles.values()) {
        if (!overlap(point, r)) continue;
        const offsets = [{ x: r.left - width - 8, y: point.y }, { x: r.right + 8, y: point.y }];
        // The four action buttons stay on one of the two rows next to the text.
        if (element !== toolbar) offsets.push({ x: point.x, y: r.top - height - 8 }, { x: point.x, y: r.bottom + 8 });
        for (const p of offsets) {
          const candidate = clampPoint(p.x, p.y, width, height, v);
          if (!seen.has(`${candidate.x},${candidate.y}`)) queue.push(candidate);
        }
      }
    }
    position(element, best);
  }
  function update() {
    frame = 0; if (disposed) return;
    try {
      trash.hidden = !config.deleteEnabled; replace.hidden = !config.replaceEnabled; pencil.hidden = !config.editEnabled;
      eye.hidden = config.persistentEye;
      if (floating.parentElement?.classList.contains('captured-balls-container')) {
        // Restore can measure a hidden eye as 50px; match the collector's scale.
        const transform = host.getComputedStyle(floating).transform;
        const scale = transform === 'none' ? 1 : Math.hypot(new host.DOMMatrixReadOnly(transform).a, new host.DOMMatrixReadOnly(transform).b);
        const pixels = 34 / (scale || 1);
        const size = `${pixels}px`;
        if (floating.style.getPropertyValue('--qjs-selection-captured-size') !== size) floating.style.setProperty('--qjs-selection-captured-size', size);
        // The collector emits invalid "--3px" margins when enlarging a 28px ball.
        // Logical margins keep its scale and reserve the full visual footprint.
        const margin = `${(34 - pixels) / 2}px`;
        for (const property of ['margin-inline', 'margin-block']) {
          if (floating.style.getPropertyValue(property) !== margin) floating.style.setProperty(property, margin, 'important');
        }
      } else if (floating.style.getPropertyValue('--qjs-selection-captured-size')) {
        floating.style.removeProperty('--qjs-selection-captured-size');
        floating.style.removeProperty('margin-inline'); floating.style.removeProperty('margin-block');
      }
      if (inlineEdit || pending || !panel.hidden || !notice.hidden) layoutOverlays();
      if (inlineEdit || blocked() || pending || !panel.hidden || doc.querySelector('dialog[open]')) {
        toolbar.hidden = floating.hidden = true;
        if (panelMode === 'replace' && !busy && pending?.area.isConnected) watchPlacement(pending.area, panel);
        else watchPlacement(null, null);
        return;
      }
      picked = readSelection();
      toolbar.hidden = !picked || (eye.hidden && trash.hidden && replace.hidden && pencil.hidden);
      if (toolbar.hidden) watchPlacement(null, null);
      else watchPlacement(picked.area, toolbar);
      const s = host.getSelection();
      const hasSelection = s && !s.isCollapsed && s.rangeCount > 0;
      const target = config.persistentEye && !raw ? picked ?? visibleFloor() : null;
      floating.hidden = config.persistentEye ? !raw && !target : !raw || !!hasSelection;
      if (!floating.hidden) setEyeState(floating, !!raw, true);
      if (picked && !toolbar.hidden) {
        const isRaw = rawViews.get(picked.id)?.preview === picked.area;
        setEyeState(eye, isRaw);
        const range = picked.range, backwards = s.focusNode === range.startContainer && s.focusOffset === range.startOffset;
        const focus = range.cloneRange(); focus.collapse(backwards);
        let rect = focus.getBoundingClientRect();
        if (!rect.height) {
          const rects = range.getClientRects();
          rect = rects[backwards ? 0 : rects.length - 1];
        }
        const v = readChatViewport(picked.area.closest('#chat')), bottom = v.top + v.height;
        if (!rect || !v.height || !v.width || rect.bottom <= v.top || rect.top >= bottom ||
            rect.right < v.left || rect.left > v.left + v.width) toolbar.hidden = true;
        else {
          const height = toolbar.getBoundingClientRect().height;
          const below = rect.bottom + 22, above = rect.top - height - 16;
          const belowFits = below + height + 8 <= bottom, aboveFits = above >= v.top + 8;
          const useAbove = aboveFits && (backwards || !belowFits);
          const alternateY = aboveFits && belowFits ? (useAbove ? below : above) : null;
          placeToolbar({ x: rect.right + 12, y: useAbove ? above : below }, v, toolbar, [], alternateY);
        }
      }
      if (!floating.hidden && !floatingManagedExternally()) {
        const v = viewport();
        const bounds = floating.getBoundingClientRect();
        floatPosition = clampPoint(floatPosition?.x ?? v.left + v.width - bounds.width - 16, floatPosition?.y ?? v.top + v.height / 2, bounds.width, bounds.height, v);
        position(floating, floatPosition);
      }
    } catch (e) { toolbar.hidden = floating.hidden = true; console.warn('[千机伞·选中文字助手]', e); }
  }
  function schedule() { if (!frame && !disposed) frame = host.requestAnimationFrame(update); }
  // Prevent toolbar pointer focus from collapsing the native text selection.
  listen(toolbar, 'pointerdown', e => e.preventDefault());
  listen(toolbar, 'mousedown', e => e.preventDefault());
  function cancelInlineEdit() {
    const edit = inlineEdit;
    if (!edit) return;
    inlineEdit = null;
    host.clearTimeout(inlineVisibilityTimer); inlineVisibilityTimer = 0; inlineSettleUntil = 0;
    if (edit.container.contains(edit.input)) edit.container.replaceChildren(...edit.original);
    inlineActions.hidden = true;
    clearSelection(); schedule();
  }
  listen(pencil, 'click', () => {
    if (!config.editEnabled) return;
    const p = captureEditableSelection();
    if (!p) return;
    const range = p.range.cloneRange();
    const container = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
    const pathTo = node => {
      const path = [];
      while (node !== container) { path.unshift(Array.prototype.indexOf.call(node.parentNode.childNodes, node)); node = node.parentNode; }
      return path;
    };
    const startPath = pathTo(range.startContainer), endPath = pathTo(range.endContainer);
    const startOffset = range.startOffset, endOffset = range.endOffset;
    const original = [...container.childNodes];
    container.replaceChildren(...original.map(node => node.cloneNode(true)));
    const atPath = path => path.reduce((node, index) => node.childNodes[index], container);
    range.setStart(atPath(startPath), startOffset); range.setEnd(atPath(endPath), endOffset);
    range.deleteContents();
    const input = doc.createElement('span');
    input.className = 'qjs-selection-inline-input'; input.contentEditable = 'plaintext-only';
    input.setAttribute('role', 'textbox'); input.setAttribute('aria-label', '编辑选中文字'); input.setAttribute('aria-multiline', 'true');
    input.textContent = p.selected;
    range.insertNode(input);
    inlineEdit = { p, container, original, input };
    inlineActions.hidden = false; toolbar.hidden = floating.hidden = true;
    input.focus({ preventScroll: true });
    const selection = host.getSelection(), caret = doc.createRange();
    caret.selectNodeContents(input); caret.collapse(false); selection.removeAllRanges(); selection.addRange(caret);
    settleInlineViewport(); layoutOverlays(); schedule();
  });
  listen(inlineActions, 'pointerdown', e => e.preventDefault());
  listen(inlineCancel, 'click', cancelInlineEdit);
  listen(doc, 'input', e => { if (inlineEdit?.input === e.target) { revealInlineCaret(); schedule(); } });
  listen(doc, 'keydown', e => {
    if (inlineEdit && e.key === 'Escape' && !e.isComposing && !busy) { e.preventDefault(); cancelInlineEdit(); }
  });
  listen(inlineSave, 'click', async () => {
    const edit = inlineEdit;
    if (!edit || blocked()) return;
    const value = edit.input.innerText.replace(/\r\n?/g, '\n');
    const p = edit.p;
    if (!edit.input.isConnected || !sameSnapshot(p, snapshot(p.id))) {
      cancelInlineEdit(); notify('消息或聊天已变化，已取消编辑，请重新选择。'); return;
    }
    cancelInlineEdit();
    if (value === p.selected) return;
    busy = true;
    try {
      await saveEditedMessage(p, p.text.slice(0, p.start) + value + p.text.slice(p.end));
    } catch (error) { console.error('[千机伞·选中文字助手]', error); notify('编辑或保存失败，请核对消息后再试。'); }
    finally { busy = false; schedule(); }
  });
  listen(eye, 'click', () => {
    const p = captureSelection();
    if (!p || blocked() || !sameSnapshot(p, snapshot(p.id))) { notify('消息已变化，请重新选择。'); schedule(); return; }
    if (rawViews.get(p.id)?.preview === p.area) { restoreRaw(p.id, true); schedule(); return; }
    const location = p.start === undefined ? locateRenderedContext(p.area, p.range, p.text, true) : p;
    restoreRaw();
    const text = showRaw(p);
    if (location && text.firstChild) {
      const range = doc.createRange();
      range.setStart(text.firstChild, location.start); range.setEnd(text.firstChild, location.end);
      const selection = host.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      const v = viewport();
      // Scroll the nearest scrollable chat container as well as outer containers.
      for (let parent = text.parentElement; parent; parent = parent.parentElement) {
        const css = host.getComputedStyle(parent);
        if (!/(auto|scroll)/.test(css.overflowY) || parent.scrollHeight <= parent.clientHeight) continue;
        const bounds = parent.getBoundingClientRect(), selected = range.getBoundingClientRect();
        parent.scrollTop += selected.top - (Math.max(bounds.top, v.top) + Math.min(bounds.bottom, v.top + v.height)) / 2;
      }
      const selected = range.getBoundingClientRect();
      if (selected.top < v.top || selected.bottom > v.top + v.height) host.scrollBy(0, selected.top - v.top - v.height / 2);
    } else notify('已打开原文，但无法唯一确定原选区的位置，请重新选择。');
    schedule();
  });
  listen(trash, 'click', () => {
    if (!config.deleteEnabled) return;
    const p = captureEditableSelection();
    if (!p) return;
    pending = p; preview.textContent = p.text.slice(p.start, p.end);
    overlay.hidden = false; toolbar.hidden = floating.hidden = true;
    layoutOverlays();
    // Focus only a button, never an input, so the keyboard stays closed.
    cancel.focus({ preventScroll: true });
  });
  listen(replace, 'click', () => {
    if (!config.replaceEnabled) return;
    const p = captureEditableSelection();
    if (!p) return;
    pending = p; openPanel('replace');
  });
  listen(cancel, 'click', closeConfirm);
  listen(overlay, 'click', e => { if (e.target === overlay) closeConfirm(); });
  listen(doc, 'keydown', e => {
    if (e.isComposing) return;
    if (!panel.hidden) {
      if (e.key === 'Escape') { e.preventDefault(); closePanel(); }
      if (e.key === 'Tab' && panelMode === 'settings') {
        const controls = [...panel.querySelectorAll('button,input,textarea')].filter(el => !el.disabled && el.getClientRects().length);
        if (controls.length && (e.shiftKey ? doc.activeElement === controls[0] : doc.activeElement === controls.at(-1))) {
          e.preventDefault(); (e.shiftKey ? controls.at(-1) : controls[0]).focus();
        }
      }
      return;
    }
    if (!pending) return;
    if (e.key === 'Escape') { e.preventDefault(); closeConfirm(); }
    if (e.key === 'Tab') { e.preventDefault(); (doc.activeElement === cancel ? accept : cancel).focus(); }
  });
  listen(accept, 'click', async () => {
    const p = pending;
    if (!p || busy) return;
    if (blocked() || !sameSnapshot(p, snapshot(p.id))) { closeConfirm(); notify('消息或聊天已变化，已取消删除，请重新选择。'); return; }
    const located = p.area.isConnected && locateSource(p.area, p.range, p.text);
    if (p.range.toString() !== p.selected || !located || located.start !== p.start || located.end !== p.end) {
      closeConfirm(); notify('显示内容已变化，请重新选择，或点眼睛查看原文。'); return;
    }
    busy = true; accept.disabled = cancel.disabled = true;
    try {
      const next = deleteSlice(p.text, p.start, p.end);
      await saveEditedMessage(p, next);
    } catch (e) { console.error('[千机伞·选中文字助手]', e); notify('删除或保存失败，请核对消息并刷新后再试。'); }
    finally { busy = false; pending = null; overlay.hidden = true; accept.disabled = cancel.disabled = false; schedule(); }
  });
  listen(floating, 'pointerdown', e => {
    if (floatingManagedExternally()) { suppressClick = false; return; }
    if (e.button !== 0) return;
    e.preventDefault(); suppressClick = false;
    const rect = floating.getBoundingClientRect(); drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: rect.left, top: rect.top, moved: false };
    floating.setPointerCapture(e.pointerId);
  });
  listen(floating, 'pointermove', e => {
    if (floatingManagedExternally()) { drag = null; return; }
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 6) drag.moved = true;
    if (drag.moved) { const bounds = floating.getBoundingClientRect(); floatPosition = clampPoint(drag.left + dx, drag.top + dy, bounds.width, bounds.height, viewport()); position(floating, floatPosition); }
  });
  listen(floating, 'pointerup', e => { if (drag?.id === e.pointerId) { suppressClick = drag.moved; drag = null; } });
  listen(floating, 'pointercancel', () => { drag = null; suppressClick = true; });
  listen(floating, 'click', () => {
    if (suppressClick) { suppressClick = false; return; }
    if (blocked() || pending || panelMode) return;
    if (!config.persistentEye) { restoreRaw(undefined, true); schedule(); return; }
    if (raw) { restoreRaw(undefined, true); schedule(); return; }
    const target = visibleFloor();
    if (!target) { schedule(); return; }
    if (rawViews.has(target.id)) { restoreRaw(target.id, true); schedule(); return; }
    const snap = snapshot(target.id);
    if (!snap || snap.editing) { notify('当前楼层暂时无法查看原文。'); schedule(); return; }
    const readingPosition = captureReadingPosition();
    showRaw({ ...snap, area: target.area });
    preserveReadingPosition(readingPosition);
    schedule();
  });
  listen(doc, 'selectionchange', () => { protectEndpoints(); schedule(); });
  function scheduleVisibleUi() {
    if (picked || raw || inlineEdit || pending || panelMode || config.persistentEye || !notice.hidden) schedule();
  }
  listen(doc, 'scroll', scheduleVisibleUi, { capture: true, passive: true });
  listen(doc, 'load', e => { if (watchedArea && e.target.closest?.('#chat')) schedule(); }, true);
  listen(doc, 'scroll', () => {
    if (inlineEdit && Date.now() < inlineSettleUntil && !inlineVisibilityTimer) checkInlineViewport();
  }, { capture: true, passive: true });
  listen(host, 'resize', () => { settleInlineViewport(); schedule(); });
  if (host.visualViewport) {
    const viewportChanged = () => { settleInlineViewport(); schedule(); };
    listen(host.visualViewport, 'resize', viewportChanged);
    listen(host.visualViewport, 'scroll', () => {
      if (Date.now() < inlineSettleUntil) revealInlineCaret();
      schedule();
    });
  }
  const c = context();
  function onEvent(name, fn) {
    const event = c.eventTypes?.[name]; if (!event || !c.eventSource?.on) return;
    c.eventSource.on(event, fn); off.push(() => c.eventSource.removeListener(event, fn));
  }
  onEvent('GENERATION_STARTED', (type, options, dryRun) => {
    // ST emits STARTED for prompt-only dry runs, but returns without ENDED.
    if (dryRun === true) return;
    generating = true; reset();
  });
  onEvent('GENERATION_ENDED', () => { generating = false; schedule(); });
  onEvent('GENERATION_STOPPED', () => { generating = false; schedule(); });
  onEvent('CHAT_CHANGED', () => { generating = false; });
  for (const name of ['MESSAGE_RECEIVED', 'USER_MESSAGE_RENDERED', 'CHARACTER_MESSAGE_RENDERED']) onEvent(name, schedule);
  const stateObserver = new MutationObserver(() => {
    if (doc.body.matches('[data-generating="true"],[data-swiping="true"]')) reset();
    else schedule();
  });
  stateObserver.observe(doc.body, { attributes: true, attributeFilter: ['data-generating', 'data-swiping'] });
  off.push(() => stateObserver.disconnect());
  for (const name of ['CHAT_CHANGED', 'MESSAGE_SWIPED', 'MESSAGE_DELETED', 'MESSAGE_EDITED', 'MESSAGE_UPDATED']) onEvent(name, reset);
  function cleanup() {
    if (disposed) return;
    disposed = true;
    cancelInlineEdit();
    restoreRaw(); off.forEach(fn => { try { fn(); } catch {} }); nodes.forEach(el => el.remove());
    selectionLayout.disconnect();
    host.cancelAnimationFrame(frame); host.clearTimeout(noticeTimer);
  }
  cleanup.openSettings = () => {
    if (busy) return;
    cancelInlineEdit();
    closeConfirm();
    openPanel('settings');
  };
  cleanup.handleBack = () => {
    if (inlineEdit) { if (!busy) cancelInlineEdit(); return true; }
    if (!panel.hidden) {
      if (!busy && editorState) { editorState = null; renderPanel(); panelClose.focus({ preventScroll: true }); }
      else closePanel();
      return true;
    }
    if (!overlay.hidden) { closeConfirm(); return true; }
    return false;
  };
  listen(doc, 'visibilitychange', schedule);
  schedule();
  return cleanup;
}
