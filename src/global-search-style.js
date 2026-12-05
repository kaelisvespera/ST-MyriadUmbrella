export const globalSearchCss = `
#leftSendForm > #qjs-global-search-button {
  appearance: none;
  display: inline-grid; place-items: center; flex: none; order: 5;
  width: var(--bottomFormBlockSize, 36px); height: var(--bottomFormBlockSize, 36px);
  min-width: 0; min-height: 0; margin: 0; padding: 0;
  border: 0; border-radius: 4px; background: transparent; box-shadow: none;
  color: inherit; font-size: var(--bottomFormIconSize, 1.9em); line-height: 1;
  opacity: .7; cursor: pointer; touch-action: manipulation;
}
#leftSendForm > #qjs-global-search-button > i { font-size: inherit; line-height: 1; pointer-events: none; }
#leftSendForm > #qjs-global-search-button:focus-visible { opacity: 1; outline: 2px solid currentColor; outline-offset: -2px; }
@media (hover: hover) { #leftSendForm > #qjs-global-search-button:hover { opacity: 1; } }
#leftSendForm > #qjs-global-search-button:active { opacity: 1; }

#qjs-global-search-panel {
  --qs-paper: var(--st-home-surface, var(--SmartThemeBlurTintColor, #282a2d));
  --qs-ink: var(--st-home-ink, var(--SmartThemeBodyColor, #f2f1ed));
  --qs-muted: color-mix(in srgb, var(--qs-ink) 79%, var(--qs-paper));
  --qs-line: color-mix(in srgb, var(--qs-ink) 22%, var(--qs-paper));
  --qs-tint: color-mix(in srgb, var(--qs-ink) 6%, var(--qs-paper));
  --qs-mark: #f5ce74;
  --qs-pad: clamp(14px, 3.2vw, 26px);
  position: fixed; inset: 0 auto auto 0; margin: 0; width: 100%; height: 100%;
  min-width: 0; min-height: 0; max-width: none; max-height: none; box-sizing: border-box;
  padding: max(9px, env(safe-area-inset-top)) max(9px, env(safe-area-inset-right)) max(9px, env(safe-area-inset-bottom)) max(9px, env(safe-area-inset-left));
  border: 0; background: transparent; box-shadow: none; color: var(--qs-ink);
  font-family: var(--mainFontFamily, system-ui, sans-serif); font-size: var(--mainFontSize, 16px);
  line-height: 1.45; letter-spacing: normal; text-align: start; text-shadow: none; overflow: hidden;
}
#qjs-global-search-panel:not([open]), #qjs-global-search-panel [hidden],
#qjs-global-search-panel .qjs-search-picker:not([open]) { display: none !important; }
#qjs-global-search-panel[open] { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; }
#qjs-global-search-panel::backdrop, #qjs-global-search-panel .qjs-search-picker::backdrop { background: rgb(0 0 0 / .55); }
#qjs-global-search-panel *, #qjs-global-search-panel *::before, #qjs-global-search-panel *::after { box-sizing: border-box; }
#qjs-global-search-panel :is(.qjs-search-dialog,.qjs-search-detail) {
  display: flex; flex-direction: column; width: min(100%, 46rem); max-height: min(100%, 52rem);
  min-width: 0; min-height: 0; overflow: hidden; margin: 0; padding: 0;
  color: var(--qs-ink); background: var(--qs-paper); border: 1px solid var(--qs-line);
  border-radius: 12px; box-shadow: 0 12px 44px rgb(0 0 0 / .26);
}
#qjs-global-search-panel :is(.qjs-search-header,.qjs-search-detail-header) {
  flex: none; display: flex; align-items: center; gap: 12px;
  padding: 8px var(--qs-pad); border-bottom: 1px solid var(--qs-line);
}
#qjs-global-search-panel :is(.qjs-search-title,.qjs-search-header h2,.qjs-search-detail-title,.qjs-search-picker h3) {
  min-width: 0; margin: 0; color: inherit; font: inherit; font-size: 1.12em; font-weight: 700; line-height: 1.3;
  overflow-wrap: anywhere;
}
#qjs-global-search-panel .qjs-search-header :is(h2,.qjs-search-title) { flex: 1; }
#qjs-global-search-panel .qjs-search-body, #qjs-global-search-panel .qjs-search-detail-scroll {
  min-height: 0; min-width: 0; overflow: auto; overscroll-behavior: contain;
  scrollbar-width: thin; scrollbar-color: var(--qs-line) transparent;
  padding: 16px var(--qs-pad); scroll-padding-block: 14px;
}
#qjs-global-search-panel :is(button,input,summary) { font: inherit; letter-spacing: inherit; }
#qjs-global-search-panel button, #qjs-global-search-panel summary { cursor: pointer; touch-action: manipulation; }
#qjs-global-search-panel button {
  appearance: none; min-width: 0; min-height: 40px; padding: 6px 12px; margin: 0;
  border: 1px solid var(--qs-line); border-radius: 6px; box-shadow: none; text-shadow: none;
  color: var(--qs-ink); background: var(--qs-paper); line-height: 1.35; overflow-wrap: anywhere;
}
#qjs-global-search-panel button:disabled { opacity: .46; cursor: default; }
#qjs-global-search-panel input:is([type=text],[type=number],[type=search]) {
  appearance: none; width: 100%; min-width: 0; min-height: 42px; margin: 0; padding: 7px 10px;
  border: 1px solid var(--qs-line); border-radius: 6px; color: var(--qs-ink); background: var(--qs-tint);
  font: inherit; caret-color: currentColor;
}
#qjs-global-search-panel input::placeholder { color: var(--qs-muted); opacity: 1; }
#qjs-global-search-panel :is(button,summary,input):focus-visible { outline: 2px solid var(--qs-ink); outline-offset: 2px; }
#qjs-global-search-panel .qjs-search-close {
  display: grid; place-items: center; min-width: 44px; min-height: 44px; padding: 0;
  color: var(--qs-muted); border: 0; background: transparent; font-size: 1.25em;
}
#qjs-global-search-panel .qjs-search-controls { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: stretch; gap: 8px; }
#qjs-global-search-panel .qjs-search-search-button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-width: 4.4em; padding-inline: 14px; background: var(--qs-ink); color: var(--qs-paper);
  border-color: var(--qs-ink); font-weight: 700;
}
#qjs-global-search-panel .qjs-search-spinner { display: none; animation: qjs-search-spin .8s linear infinite; }
#qjs-global-search-panel .qjs-search-actions { margin-block: 12px; border-bottom: 1px solid var(--qs-line); }
#qjs-global-search-panel .qjs-search-disclosure,
#qjs-global-search-panel .qjs-search-navigation { min-width: 0; border-top: 1px solid var(--qs-line); }
#qjs-global-search-panel details > summary {
  display: flex; align-items: center; gap: 9px; min-height: 40px; list-style: none;
  padding: 7px 1px; color: inherit; font-weight: 600; overflow-wrap: anywhere;
}
#qjs-global-search-panel details > summary::-webkit-details-marker { display: none; }
#qjs-global-search-panel details > summary::before {
  content: ''; display: block; flex: 0 0 .45em; height: .45em; margin-inline: 2px 4px;
  border-block-end: 1.5px solid currentColor; border-inline-end: 1.5px solid currentColor;
  transform: rotate(-45deg); color: var(--qs-muted);
}
#qjs-global-search-panel details[open] > summary::before { transform: translateY(-2px) rotate(45deg); }
#qjs-global-search-panel :is(.qjs-search-scope-summary,.qjs-search-options-summary,.qjs-search-replace-summary) {
  flex: 1 1 0; min-width: 2em; margin-inline-start: auto; color: var(--qs-muted);
  font-size: .84em; font-weight: 400; text-align: end; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
#qjs-global-search-panel .qjs-search-disclosure-body { min-width: 0; padding: 2px 0 11px; }
#qjs-global-search-panel .qjs-search-scope-row { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: start; gap: 5px; }
#qjs-global-search-panel .qjs-search-scope-box { min-width: 0; margin: 0; padding: 0; border: 0; }
#qjs-global-search-panel .qjs-search-scope-box > legend { padding: 0; font-size: .9em; font-weight: 650; }
#qjs-global-search-panel .qjs-search-scope-row + .qjs-search-scope-row { padding-top: 10px; border-top: 1px solid var(--qs-line); }
#qjs-global-search-panel .qjs-search-scope-grid, #qjs-global-search-panel .qjs-search-field-options,
#qjs-global-search-panel .qjs-search-options { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; min-width: 0; }
#qjs-global-search-panel .qjs-search-scope-grid { padding: 3px 0 8px; }
#qjs-global-search-panel .qjs-search-field-options { margin: 2px 0 8px; padding: 4px 0; border: 0; }
#qjs-global-search-panel .qjs-search-field-options legend,
#qjs-global-search-panel .qjs-search-hint { padding: 0; color: var(--qs-muted); font-size: .86em; overflow-wrap: anywhere; }
#qjs-global-search-panel .qjs-search-toggle, #qjs-global-search-panel .qjs-search-picker-list label {
  display: flex; align-items: center; gap: 8px; min-height: 40px; margin: 0; cursor: pointer; overflow-wrap: anywhere;
}
#qjs-global-search-panel input[type=checkbox] { flex: none; width: 1em; height: 1em; margin: 0; accent-color: var(--qs-ink); }
#qjs-global-search-panel .qjs-search-filter-row { display: grid; grid-template-columns: minmax(0,1fr) auto auto; align-items: start; gap: 6px; margin: 8px 0; }
#qjs-global-search-panel .qjs-search-filter-row > details { grid-column: 1 / -1; }
#qjs-global-search-panel .qjs-search-filter-row.is-disabled .qjs-search-filter { opacity: .55; }
#qjs-global-search-panel :is(.qjs-search-scope-clear,.qjs-search-filter-toggle,.qjs-search-filter-delete,.qjs-search-picker-done) {
  display: grid; place-items: center; min-width: 40px; padding: 5px;
}
#qjs-global-search-panel .qjs-search-scope-clear { border-color: transparent; background: transparent; color: var(--qs-muted); }
#qjs-global-search-panel .qjs-search-replace-row,
#qjs-global-search-panel .qjs-search-jumpbar { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
#qjs-global-search-panel .qjs-search-replace-row > input { flex: 1 1 9em; }
#qjs-global-search-panel .qjs-search-replace-help { margin: 0 0 7px; color: var(--qs-muted); font-size: .89em; overflow-wrap: anywhere; }
#qjs-global-search-panel .qjs-search-jumpbar > input { flex: 1 1 7em; max-width: 12em; }
#qjs-global-search-panel .qjs-search-replace-button:enabled { border-color: var(--qs-ink); font-weight: 600; }
#qjs-global-search-panel .qjs-search-status { color: var(--qs-muted); font-size: .9em; margin-block: 12px 6px; overflow-wrap: anywhere; }
#qjs-global-search-panel .qjs-search-status:is([data-kind=error],[data-kind=warning]) { color: var(--qs-ink); font-weight: 650; }
#qjs-global-search-panel .qjs-search-results { min-width: 0; }
#qjs-global-search-panel .qjs-search-result {
  display: block; width: 100%; margin: 0; padding: 13px 8px; text-align: start;
  border: 0; border-bottom: 1px solid var(--qs-line); border-radius: 0; background: transparent;
}
#qjs-global-search-panel .qjs-search-result-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px .65em; }
#qjs-global-search-panel .qjs-search-result-head strong { color: var(--qs-ink); font-weight: 700; }
#qjs-global-search-panel .qjs-search-result-head > :not(strong),
#qjs-global-search-panel :is(.qjs-search-result-meta,.qjs-search-detail-meta) { color: var(--qs-muted); font-size: .86em; }
#qjs-global-search-panel .qjs-search-result-meta { display: block; margin-top: 2px; }
#qjs-global-search-panel .qjs-search-snippet {
  display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3;
  margin-top: 6px; line-height: 1.55; white-space: pre-line; overflow-wrap: anywhere;
}
#qjs-global-search-panel mark { background: var(--qs-mark); color: #23180e; border-radius: 2px; font-weight: 650; }
#qjs-global-search-panel .qjs-search-empty { padding: 12px 0; color: var(--qs-muted); overflow-wrap: anywhere; }
#qjs-global-search-panel .qjs-search-footer { text-align: center; }
#qjs-global-search-panel .qjs-search-footer button { margin: 10px 0; }
#qjs-global-search-panel .qjs-search-navigation { margin-top: 12px; }
#qjs-global-search-panel .qjs-search-navigation[open] { padding-bottom: 4px; }
#qjs-global-search-panel .qjs-search-detail-meta { margin: 4px 0 15px; overflow-wrap: anywhere; }
#qjs-global-search-panel .qjs-search-detail-close { display: inline-flex; align-items: center; gap: 8px; padding-inline: 0 9px; border-color: transparent; }
#qjs-global-search-panel .qjs-search-detail-body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.75; user-select: text; }
#qjs-global-search-panel .qjs-search-detail-body p { margin: 0 0 .9em; }

#qjs-global-search-panel .qjs-search-picker {
  position: fixed; inset: 0; margin: auto; padding: 16px; width: min(29rem, calc(100% - 24px));
  max-height: min(78dvh, 34rem); min-width: 0; overflow: hidden; border: 1px solid var(--qs-line);
  border-radius: 10px; background: var(--qs-paper); color: var(--qs-ink); font: inherit;
}
#qjs-global-search-panel .qjs-search-picker[open] { display: flex; flex-direction: column; gap: 10px; }
#qjs-global-search-panel .qjs-search-picker-list { min-height: 0; overflow: auto; overscroll-behavior: contain; }
#qjs-global-search-panel .qjs-search-picker footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
#qjs-global-search-panel .qjs-search-picker-empty { margin: 0; color: var(--qs-muted); }

@media (hover: hover) {
  #qjs-global-search-panel button:enabled:not(.qjs-search-search-button):hover,
  #qjs-global-search-panel summary:hover { background: var(--qs-tint); }
}
@media (pointer: coarse) {
  #qjs-global-search-panel button, #qjs-global-search-panel details > summary,
  #qjs-global-search-panel .qjs-search-toggle, #qjs-global-search-panel .qjs-search-picker-list label { min-height: 44px; }
  #qjs-global-search-panel input:is([type=text],[type=number],[type=search]) { min-height: 44px; font-size: max(16px, 1em); }
  #qjs-global-search-panel :is(.qjs-search-filter-toggle,.qjs-search-filter-delete,.qjs-search-scope-clear,.qjs-search-picker-done) { min-width: 44px; }
}
@media (max-width: 420px) {
  #qjs-global-search-panel .qjs-search-body, #qjs-global-search-panel .qjs-search-detail-scroll { padding-block: 12px; }
  #qjs-global-search-panel .qjs-search-header, #qjs-global-search-panel .qjs-search-detail-header { padding-block: 4px; }
  #qjs-global-search-panel .qjs-search-result { padding-inline: 2px; }
  #qjs-global-search-panel .qjs-search-replace-row > label { flex-basis: 100%; }
}
@media (max-height: 360px) {
  #qjs-global-search-panel { padding-block: max(3px, env(safe-area-inset-bottom)); }
  #qjs-global-search-panel :is(.qjs-search-header,.qjs-search-detail-header) { padding-block: 2px; }
}
@keyframes qjs-search-spin { to { transform: rotate(1turn); } }
.qjs-search-target-message, .qjs-search-target-entry { animation: qjs-search-land 2.6s ease-out; }
@keyframes qjs-search-land {
  0%, 35% { outline: 2px solid var(--SmartThemeQuoteColor, #e6bb68); outline-offset: -2px; }
  100% { outline: 2px solid transparent; outline-offset: -2px; }
}
@media (prefers-reduced-motion: reduce) {
  #qjs-global-search-panel .qjs-search-spinner, .qjs-search-target-message, .qjs-search-target-entry { animation: none; }
}
`;
