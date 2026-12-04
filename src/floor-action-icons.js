const copy = 'M9 8h11v13H9zM5 16H4V3h11v1';
const edit = 'm4 16-1 5 5-1L20 8l-4-4zM14 6l4 4';
const trash = 'M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7';

// These actions have stable meanings even when a theme redraws the host menu.
export const floorActionIcons = {
    favorite: 'M12 21S3 15 3 8.5a4.5 4.5 0 0 1 9-1 4.5 4.5 0 0 1 9 1C21 15 12 21 12 21Z',
    image: 'M12 3a9 9 0 0 0 0 18h1.5a2 2 0 0 0 1.4-3.4A1.5 1.5 0 0 1 16 15h2a3 3 0 0 0 3-3 9 9 0 0 0-9-9ZM7.5 12h.1M10 7.5h.1M15 7.5h.1M17.5 11h.1',
    count: 'M4 20h16M6 16v-4m6 4V8m6 8V4',
    rewrite: 'M3 12a9 9 0 1 1 2.6 6.4M3 6v6h6m3-5v5l3 2',
    pen: 'm3 21 2-8 8-8 6 6-8 8-8 2Zm0 0 6-6m6-12 6 6',
    coordinate: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Zm-7 2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
    'st:mes_translate': 'M3 6h11M8 3v3m4 0c-.6 5-4 9-8 11m2-8a15 15 0 0 0 6 6m1 6 4-10 4 10m-6-4h4',
    'st:sd_message_gen': 'm8 15 9-11a2 2 0 0 1 3 3L11 17m-3-2c-3-1-5 2-5 6 4 0 7-1 8-4Z',
    'st:mes_narrate': 'M3 9h4l5-4v14l-5-4H3zM15 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12',
    'st:mes_prompt': 'M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5',
    'st:mes_hide': 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Zm10 2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
    'st:mes_unhide': 'm3 3 18 18M9 6.5a10 10 0 0 1 3-.5c6 0 10 6 10 6a16 16 0 0 1-3 3m-3.5 2.4a10 10 0 0 1-3.5.6c-6 0-10-6-10-6a17 17 0 0 1 4-4',
    'st:mes_media_gallery': 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4m-5-7h.1',
    'st:mes_media_list': 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    'st:mes_embed': 'm8 13 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l9-9m4 6-7 7',
    'st:mes_swipe_picker': 'M6 3h12v18l-6-4-6 4z',
    'st:mes_copy': copy,
    'st:mes_bookmark': 'M5 21V4c4-3 7 3 11 0l3-1v11l-3 1c-4 3-7-3-11 0',
    'st:mes_edit': edit,
    'st:mes_reasoning_close_all': 'm4 4 5 5V4m0 5H4m16-5-5 5V4m0 5h5M4 20l5-5v5m0-5H4m16 5-5-5v5m0-5h5',
    'st:mes_reasoning_copy': copy,
    'st:mes_reasoning_edit': edit,
    'st:mes_reasoning_delete': trash,
    'st:swipe_left': 'm14 5-7 7 7 7',
    'st:swipe_right': 'm10 5 7 7-7 7',
    'st:mes_edit_delete': trash,
    'st:mes_edit_up': 'm5 15 7-7 7 7',
    'st:mes_edit_down': 'm5 9 7 7 7-7',
    'st:mes_edit_copy': copy,
    'st:mes_edit_add_reasoning': 'M12 3a6 6 0 0 0-4 10.5V16h8v-2.5A6 6 0 0 0 12 3Zm-3 17h6',
};
