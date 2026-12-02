const clamp = (value, low, high) => Math.max(low, Math.min(Math.max(low, high), value));

export const BALL_SIZE = 32;
export const HUB_SIZE = BALL_SIZE;
export const SLOT_SIZE = 36;
export const SLOT_GAP = 4;
export const SLOT_STEP = SLOT_SIZE + SLOT_GAP;
export const RAIL_PADDING = 5;
export const EDGE_REVEAL = 14;
export const DOCK_Z_INDEX = 2140000001;
export const MAX_DOCK_COLUMNS = 6;
export const MAX_DOCK_ROWS = 8;

export function settleDock(point, width, height) {
    const edge = point.x < 26 ? 'left' : point.x + HUB_SIZE > width - 26 ? 'right' : '';
    return { x: clamp(point.x, 0, width - HUB_SIZE), y: clamp(point.y, 6, height - HUB_SIZE - 6), edge };
}

export function layoutDock({ width, height, x, y, edge = '', open = false, count = 0, dockColumns = 1, dockRows = 0 }) {
    const top = clamp(y, 6, height - HUB_SIZE - 6);
    const itemCount = Math.max(1, count);
    const fittingColumns = Math.max(1, Math.floor((width - 2 * RAIL_PADDING + SLOT_GAP) / SLOT_STEP));
    const columns = Math.min(dockColumns, fittingColumns, itemCount);
    const rows = Math.ceil(itemCount / columns);
    const requestedRows = dockRows ? Math.min(rows, dockRows) : rows;
    const fullHeight = requestedRows * SLOT_STEP - SLOT_GAP;
    const below = height - 6 - top - HUB_SIZE - SLOT_GAP;
    const above = top - SLOT_GAP - 6;
    const direction = below >= fullHeight ? 'down' : above >= fullHeight || above > below ? 'up' : 'down';
    const available = direction === 'up' ? above : below;
    const visibleRows = Math.min(requestedRows, Math.max(1, Math.floor((available + SLOT_GAP) / SLOT_STEP)));
    const visibleCount = Math.min(itemCount, visibleRows * columns);
    const listHeight = Math.min(visibleRows * SLOT_STEP - SLOT_GAP, Math.max(0, available));
    const listTop = direction === 'up' ? top - SLOT_GAP - listHeight : top + HUB_SIZE + SLOT_GAP;
    const columnTop = open && direction === 'up' ? listTop : top;
    const columnHeight = HUB_SIZE + (open ? listHeight + SLOT_GAP : 0);
    let left = clamp(x, 6, width - HUB_SIZE - 6);
    if (edge === 'left') left = open ? RAIL_PADDING : EDGE_REVEAL - HUB_SIZE;
    if (edge === 'right') left = open ? width - HUB_SIZE - RAIL_PADDING : width - EDGE_REVEAL;
    const hub = { x: left, y: top, size: HUB_SIZE };
    const listWidth = columns * SLOT_STEP - SLOT_GAP;
    const growRight = left + HUB_SIZE / 2 <= width / 2;
    const firstColumn = left + (HUB_SIZE - SLOT_SIZE) / 2;
    const listLeft = clamp(growRight ? firstColumn : firstColumn - (columns - 1) * SLOT_STEP, RAIL_PADDING, width - RAIL_PADDING - listWidth);
    return {
        hub, columns, listLeft, listWidth, listHeight, listTop, columnTop, columnHeight, visibleCount, direction,
        // Live controls use their CSS grid cells, including native scrolling.
        // Only callers requesting planned coordinates need an array per item.
        get slots() {
            return open ? Array.from({ length: count }, (_, index) => ({
                x: listLeft + (index % columns) * SLOT_STEP,
                y: listTop + Math.floor(index / columns) * SLOT_STEP,
                size: SLOT_SIZE,
            })) : [];
        },
    };
}
