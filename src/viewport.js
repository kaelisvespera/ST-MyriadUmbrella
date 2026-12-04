// Fixed overlays use the visible part of the layout viewport, including its
// offset while the keyboard is open or the browser is zoomed.
export function readPanelViewport(win = globalThis.window) {
  const visual = win.visualViewport;
  return { left: Number(visual?.offsetLeft) || 0, top: Number(visual?.offsetTop) || 0,
    width: Math.max(0, Number(visual?.width) || win.innerWidth), height: Math.max(0, Number(visual?.height) || win.innerHeight) };
}

export function readChatViewport(chat) {
  const v = readPanelViewport(chat.ownerDocument.defaultView), bounds = chat.getBoundingClientRect();
  const left = Math.max(v.left, bounds.left), top = Math.max(v.top, bounds.top);
  return { left, top, width: Math.max(0, Math.min(v.left + v.width, bounds.right) - left),
    height: Math.max(0, Math.min(v.top + v.height, bounds.bottom) - top) };
}
