import assert from 'node:assert/strict';
import test from 'node:test';

import { isCompactHome } from '../src/home-window.js';
import { installSlashCommands, retractInput } from '../src/host.js';
import { installTauriBack } from '../src/tauri-back.js';

test('disabling slash commands retires callbacks and preserves other owners of names and aliases', () => {
    const earlier = {}, later = {}, commands = { tf: earlier };
    const ctx = { SlashCommand: { fromProps: props => props }, SlashCommandParser: {
        commands, addCommandObject(command) {
            for (const name of [command.name, ...command.aliases]) commands[name] = command;
        },
    } };
    let calls = 0;
    const stop = installSlashCommands(ctx, [{ name: 'timeformat', aliases: ['tf', 'alias'], callback: () => ++calls }]);
    const saved = commands.tf;
    assert.equal(saved.callback(), 1);
    commands.alias = later;
    stop();
    assert.deepEqual(commands, { tf: earlier, alias: later });
    assert.equal(saved.callback(), '');
    assert.equal(calls, 1);
});

test('TT mobile hosts use the compact home even at tablet widths', () => {
    assert.equal(isCompactHome({ innerWidth: 820, __TAURITAVERN_HOST__: { kind: 'mobile' } }), true);
    assert.equal(isCompactHome({ innerWidth: 820, __TAURITAVERN_HOST__: { kind: 'desktop' } }), false);
    assert.equal(isCompactHome({ innerWidth: 400 }), true);
});

test('TT Back leaves light DOM dialogs to the host and restores the previous bridge', () => {
    const searchDialog = {};
    const hostDialog = {};
    let dialogs = [searchDialog, hostDialog];
    let hostCalls = 0;
    let umbrellaCalls = 0;
    let searchCalls = 0;
    const original = () => { hostCalls++; return true; };
    const win = {
        __TAURITAVERN_HOST__: { kind: 'mobile' },
        __TAURITAVERN_HANDLE_BACK__: original,
        document: { querySelectorAll: () => dialogs },
    };
    const stop = installTauriBack(() => { umbrellaCalls++; return true; }, win, dialog => {
        if (dialog !== searchDialog) return false;
        searchCalls++;
        return true;
    });

    assert.equal(win.__TAURITAVERN_HANDLE_BACK__(), true);
    assert.deepEqual([hostCalls, umbrellaCalls, searchCalls], [1, 0, 0]);
    dialogs = [searchDialog];
    assert.equal(win.__TAURITAVERN_HANDLE_BACK__(), true);
    assert.deepEqual([hostCalls, umbrellaCalls, searchCalls], [1, 0, 1]);
    dialogs = [];
    assert.equal(win.__TAURITAVERN_HANDLE_BACK__(), true);
    assert.deepEqual([hostCalls, umbrellaCalls, searchCalls], [1, 1, 1]);
    stop();
    assert.equal(win.__TAURITAVERN_HANDLE_BACK__, original);
});

test('TT Back dismisses the mobile RedBird action sheet before the sidebar or chat', () => {
    const closed = [];
    const layers = new Map([
        ['.rbt-float-asheet', { getClientRects: () => [1], querySelector(selector) {
            assert.equal(selector, '.rbt-asheet-cancel');
            return { click: () => { closed.push('action sheet'); layers.delete('.rbt-float-asheet'); } };
        } }],
        ['#rbt-shell-root .rbt-left-scrim', { getClientRects: () => [1],
            click: () => { closed.push('sidebar'); layers.delete('#rbt-shell-root .rbt-left-scrim'); } }],
    ]);
    const win = {
        __TAURITAVERN_HOST__: { kind: 'mobile' },
        __TAURITAVERN_HANDLE_BACK__: () => { closed.push('chat'); return true; },
        document: { querySelector: selector => layers.get(selector), querySelectorAll: () => [] },
        getComputedStyle: () => ({ visibility: 'visible' }),
    };
    installTauriBack(() => false, win);
    assert.equal(win.__TAURITAVERN_HANDLE_BACK__(), true);
    assert.equal(win.__TAURITAVERN_HANDLE_BACK__(), true);
    assert.equal(win.__TAURITAVERN_HANDLE_BACK__(), true);
    assert.deepEqual(closed, ['action sheet', 'sidebar', 'chat']);
});

test('TT QR retract stops before touching a replacement chat that reuses the chat array', async t => {
    const chat = [{ is_user: true, mes: 'old input' }, { mes: 'old reply' }];
    const replacement = [{ is_user: true, mes: 'new input' }, { mes: 'new reply' }];
    const deleted = [];
    const composer = new EventTarget();
    composer.value = '';
    composer.focus = () => assert.fail('must not focus the replacement chat');
    let chatId = 'old';
    const context = {
        chat,
        getCurrentChatId: () => chatId,
        async deleteMessage(index) {
            deleted.push(index);
            chat.splice(index, 1);
            chatId = 'new';
            chat.splice(0, chat.length, ...replacement);
        },
        async saveChat() { assert.fail('must not save the replacement chat'); },
    };
    const oldHost = globalThis.SillyTavern;
    const oldIdentity = globalThis.__TAURITAVERN_HOST__;
    t.after(() => {
        globalThis.SillyTavern = oldHost;
        globalThis.__TAURITAVERN_HOST__ = oldIdentity;
    });
    globalThis.SillyTavern = { getContext: () => ({ ...context }) };
    globalThis.__TAURITAVERN_HOST__ = { kind: 'mobile' };
    const documentRef = { getElementById: id => id === 'send_textarea' ? composer : null };

    await assert.rejects(retractInput(context, documentRef), /已停止回退/);
    assert.deepEqual(deleted, [1]);
    assert.deepEqual(chat, replacement);
});
