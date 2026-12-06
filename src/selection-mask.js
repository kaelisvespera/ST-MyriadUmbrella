// Temporary selection masking adapted from M61's v1.2.2 selection helper.
// https://github.com/m61-oss/tavern-selection-helper/tree/v1.2.2
export const maskStyles = [
  { id: 'classic', name: '经典散焦', control: '模糊程度' },
  { id: 'frost', name: '磨砂雾条', control: '浓淡' },
  { id: 'horizontal', name: '横向柔焦', control: '模糊程度' },
  { id: 'blur', name: '高斯柔焦', control: '模糊程度' },
  { id: 'faded-blur', name: '浅雾消隐', control: '雾化程度' },
];

const maskClass = 'qjs-selection-mask';
const previewClass = 'qjs-selection-mask-preview';
const excluded = `.${maskClass},.${previewClass},script,style,noscript,svg,math,textarea,input,button,select,[hidden],[inert],[contenteditable]:not([contenteditable="false" i])`;
const ink = 'var(--qjs-selection-mask-ink)';
const paintProperties = {
  color: 'var(--qjs-mask-fill, inherit)',
  '-webkit-text-fill-color': 'var(--qjs-mask-fill, inherit)',
  'text-shadow': 'var(--qjs-mask-shadow, inherit)',
  'background-color': 'var(--qjs-mask-tint, transparent)',
  'background-image': 'var(--qjs-mask-image, none)',
};

function maskCss(style, strength) {
  const base = `.${maskClass}{cursor:pointer!important}`;
  if (strength === 0) return base;
  const s = strength / 100;
  const color = percent => `color-mix(in srgb, ${ink} ${percent}%, transparent)`;
  let shadow, tint = 'transparent', image = 'none';
  switch (style) {
    case 'frost': {
      const edge = color(4 + 38 * s), middle = color(6 + 62 * s);
      image = `linear-gradient(to bottom, transparent 3%, ${edge} 31%, ${middle} 50%, ${edge} 69%, transparent 97%)`;
      shadow = 'none';
      break;
    }
    case 'horizontal': {
      const offset = .24 * s, blur = .14 * s, tint = color(36);
      shadow = `-${offset}em 0 ${blur}em ${tint},0 0 ${blur}em ${tint},${offset}em 0 ${blur}em ${tint}`;
      break;
    }
    case 'blur':
      shadow = `0 0 ${.41 * s}em ${ink},0 0 ${.19 * s}em ${color(36)}`;
      break;
    case 'faded-blur':
      shadow = `0 0 ${.48 * s}em ${color(92 - 65 * s)}`;
      break;
    default:
      tint = color(24 * s);
      shadow = `0 0 ${.64 * s}em ${color(98 - 67 * s)}`;
  }
  return base + `.${maskClass},.${previewClass}{
    --qjs-mask-fill:transparent;--qjs-mask-shadow:${shadow};--qjs-mask-tint:${tint};--qjs-mask-image:${image};
    box-decoration-break:clone!important;-webkit-box-decoration-break:clone!important;
  }`;
}

export function createSelectionMasks() {
  let style = 'classic', strength = 65, css = maskCss(style, strength), preview = null, previewStyles = [], destroyed = false;
  const groups = new Set(), groupFor = new WeakMap(), documents = new Map(), origins = new WeakMap();

  function sheetFor(owner) {
    let state = documents.get(owner);
    if (state) return state;
    const sheet = owner.createElement('style');
    sheet.dataset.qjsSelectionMask = '';
    sheet.textContent = css;
    (owner.head || owner.documentElement).append(sheet);
    state = { sheet, groups: new Set(), view: owner.defaultView };
    state.onPageHide = () => remove(state.groups);
    documents.set(owner, state);
    return state;
  }

  function release(owner) {
    const state = documents.get(owner);
    if (!state || state.groups.size || preview?.ownerDocument === owner) return;
    state.sheet.remove();
    documents.delete(owner);
  }

  function configure(nextStyle, nextStrength) {
    nextStyle = maskStyles.some(entry => entry.id === nextStyle) ? nextStyle : 'classic';
    nextStrength = Number.isFinite(nextStrength) ? Math.round(Math.max(0, Math.min(100, nextStrength))) : 65;
    if (destroyed || (nextStyle === style && nextStrength === strength)) return;
    style = nextStyle;
    strength = nextStrength;
    css = maskCss(style, strength);
    for (const { sheet } of documents.values()) sheet.textContent = css;
  }

  function inkOf(computed) {
    return computed.webkitTextFillColor && computed.webkitTextFillColor !== 'currentcolor'
      ? computed.webkitTextFillColor : computed.color;
  }

  function paint(span, color) {
    span.style.setProperty('--qjs-selection-mask-ink', color);
    // Some TT themes forcibly remove all text shadows, even inside chat text.
    for (const [key, value] of Object.entries(paintProperties)) span.style.setProperty(key, value, 'important');
  }

  function setPreview(span) {
    if (preview === span || destroyed) return;
    const previous = preview;
    preview = null;
    if (previous) {
      previous.classList.remove(previewClass);
      for (const [key, value, priority] of previewStyles) {
        if (value) previous.style.setProperty(key, value, priority);
        else previous.style.removeProperty(key);
      }
      previewStyles = [];
      release(previous.ownerDocument);
    }
    if (span?.ownerDocument.defaultView) {
      preview = span;
      const owner = span.ownerDocument;
      const color = inkOf(owner.defaultView.getComputedStyle(span));
      sheetFor(owner);
      previewStyles = [...Object.keys(paintProperties), '--qjs-selection-mask-ink'].map(key =>
        [key, span.style.getPropertyValue(key), span.style.getPropertyPriority(key)]);
      paint(span, color);
      span.classList.add(previewClass);
    }
  }

  function apply(range) {
    if (destroyed || !range || range.collapsed) return false;
    const root = range.commonAncestorContainer, owner = root.ownerDocument;
    if (!root.isConnected || !owner?.defaultView || (root.parentElement || root).closest?.(excluded)) return false;
    const parts = [], cachedInk = new Map();
    function collect(node) {
      const parent = node.parentElement;
      if (!parent || !node.length || parent.closest(excluded)) return;
      const start = node === range.startContainer ? range.startOffset : 0;
      const end = node === range.endContainer ? range.endOffset : node.length;
      if (end <= start) return;
      if (!cachedInk.has(parent)) {
        const computed = owner.defaultView.getComputedStyle(parent);
        const visible = computed.visibility === 'visible' &&
          (computed.display === 'contents' || parent.getClientRects().length > 0);
        cachedInk.set(parent, visible ? inkOf(computed) : null);
      }
      const color = cachedInk.get(parent);
      if (color) parts.push({ node, start, end, color });
    }
    if (root.nodeType === 3) collect(root);
    else {
      const walker = owner.createTreeWalker(root, 5, {
        acceptNode(node) {
          if (!range.intersectsNode(node) || node.nodeType === 1 && node.matches(excluded)) return 2;
          return node.nodeType === 3 ? 1 : 3;
        },
      });
      for (let node = walker.nextNode(); node; node = walker.nextNode()) collect(node);
    }
    if (!parts.length) return false;
    const group = new Set();
    const state = sheetFor(owner);
    if (!state.groups.size) {
      owner.addEventListener('click', reveal, true);
      state.view.addEventListener('pagehide', state.onPageHide);
    }
    state.groups.add(group);
    groups.add(group);
    for (const { node, start, end, color } of parts) {
      let text = node;
      if (start || end < node.length) {
        // Join only the fragments we split when the mask is removed.
        const origin = origins.get(node) || node;
        origins.set(node, origin);
        if (end < node.length) origins.set(node.splitText(end), origin);
        if (start) { text = node.splitText(start); origins.set(text, origin); }
      }
      const span = owner.createElement('span');
      span.className = maskClass;
      span.title = '点击解除这组打码';
      paint(span, color);
      text.replaceWith(span);
      span.append(text);
      group.add(span);
      groupFor.set(span, group);
    }
    owner.getSelection()?.removeAllRanges();
    return true;
  }

  function remove(selected) {
    const selections = new Map();
    for (const group of selected) {
      for (const span of group) {
        const owner = span.ownerDocument;
        if (!selections.has(owner)) {
          const sel = owner.getSelection();
          selections.set(owner, sel?.rangeCount ? [
            { node: sel.anchorNode, offset: sel.anchorOffset }, { node: sel.focusNode, offset: sel.focusOffset },
          ] : []);
        }
        const points = selections.get(owner), text = span.firstChild;
        groupFor.delete(span);
        if (!span.parentNode) continue;
        if (text?.nodeType === 3 && text === span.lastChild) {
          for (const point of points) if (point.node === span) {
            point.node = text; point.offset = point.offset ? text.length : 0;
          }
        }
        span.replaceWith(...span.childNodes);
        const origin = origins.get(text);
        if (!origin || !text.parentNode) continue;
        let left = origins.get(text.previousSibling) === origin ? text.previousSibling : text;
        while (left.nextSibling && origins.get(left.nextSibling) === origin) {
          const right = left.nextSibling;
          for (const point of points) if (point.node === right) {
            point.node = left; point.offset += left.length;
          }
          left.appendData(right.data);
          right.remove();
        }
      }
      const owner = group.values().next().value.ownerDocument;
      const state = documents.get(owner);
      state.groups.delete(group);
      if (!state.groups.size) {
        owner.removeEventListener('click', reveal, true);
        state.view.removeEventListener('pagehide', state.onPageHide);
      }
      groups.delete(group);
      release(owner);
    }
    for (const [owner, points] of selections) {
      const [anchor, focus] = points;
      if (!anchor?.node?.isConnected || !focus?.node?.isConnected) continue;
      const selection = owner.getSelection();
      if (selection.anchorNode === anchor.node && selection.anchorOffset === anchor.offset &&
          selection.focusNode === focus.node && selection.focusOffset === focus.offset) continue;
      try { selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset); } catch { /* The host may redraw the floor. */ }
    }
  }

  function reveal(event) {
    const span = event.target.closest?.('.' + maskClass), group = groupFor.get(span);
    if (!group || !span.ownerDocument.getSelection()?.isCollapsed) return;
    event.preventDefault();
    event.stopPropagation();
    remove([group]);
  }

  function clear() { remove(groups); }
  function destroy() { clear(); setPreview(null); destroyed = true; }
  return { apply, clear, configure, setPreview, get size() { return groups.size; }, destroy };
}
