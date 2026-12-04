import assert from 'node:assert/strict';
import vm from 'node:vm';
import test from 'node:test';
import { groupZeroAdditions, installZeroPresetSaveBridge, presetOrderIds } from '../src/baibai-preset/preset/zero-groups.js';

const stored = { groups: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], prompts: { a1: { groupId: 'a' }, a2: { groupId: 'a' }, b1: { groupId: 'b' } } };
const order = ids => [{ character_id: 100001, order: ids.map(identifier => ({ identifier, enabled: false })) }];
test('disabled Zero bridge passes through when another plugin retains its wrapper', async () => {
    const calls = [];
    const manager = { async savePreset(...args) { calls.push([this, ...args]); return 'saved'; } };
    const stop = installZeroPresetSaveBridge(manager, {getZeroState() { throw new Error('disabled bridge reached'); }});
    const retained = manager.savePreset;
    manager.savePreset = function (...args) { return retained.apply(this, args); };
    stop();
    const preset = {prompt_order: order(['a'])};
    assert.equal(await manager.savePreset('one', preset), 'saved');
    assert.deepEqual(calls, [[manager, 'one', preset]]);
});
test('Zero clone and stitch inherit a destination, while independent entries stay ungrouped', () => {
    const previous = ['a1','a2','b1','outside'];
    const after = ['first','a1','clone','stitched','a2','b1','explicit','outside','last'];
    const updated = groupZeroAdditions(stored, previous, after, [{ id:'b',name:'B',ids:['explicit'] }], true);
    assert.deepEqual(updated.prompts, {...stored.prompts, clone:{groupId:'a'}, stitched:{groupId:'a'}, explicit:{groupId:'b'}});
    assert.deepEqual(stored.prompts,{a1:{groupId:'a'},a2:{groupId:'a'},b1:{groupId:'b'}});
    assert.equal(groupZeroAdditions(stored, previous, previous),null);
    assert.equal(groupZeroAdditions(stored, previous, ['a1','brand-new','a2','b1','outside']),null);
});
test('Zero save bridge snapshots the old order even if Zero edits the cached preset in place, with one write', async () => {
    const cached = { prompt_order: order(['a1','a2','b1']), extensions:{groups:stored,other:'keep'} };
    const inactive = { prompt_order: order(['a1']), extensions:{groups:stored,other:'inactive'} };
    const saves=[], refresh=[];
    const native = async function(name,preset,options){saves.push({name,preset,options});return name;};
    const manager = {getPresetList:()=>({presets:[cached,inactive],preset_names:{foo:0,bar:1}}),savePreset:native};
    const stop=installZeroPresetSaveBridge(manager,{
        getZeroState:()=>({groups:{}}),getGroupState:preset=>preset.extensions.groups,
        setGroupState:(preset,groups)=>({...preset,extensions:{...preset.extensions,groups}}),
        afterSave:(name,groups)=>refresh.push({name,groups}),
    });
    const zero=vm.runInThisContext('(function savePresetWithoutRegexToast(manager,name,preset,opts){return manager.savePreset(name,preset,opts);})',
        { filename: '/scripts/extensions/third-party/Zero/preset-manager/utils.js' });
    const clone = vm.runInThisContext('(function performSingleClone(save,...args){return save(...args);})', { filename: '/scripts/extensions/third-party/Zero/preset-manager/stitch.js' });
    cached.prompt_order[0].order.splice(1,0,{identifier:'added',enabled:false});
    assert.equal(await clone(zero,manager,'foo',cached,{skipUpdate:false}),'foo');
    assert.deepEqual(saves[0].preset.extensions.groups.prompts.added,{groupId:'a'});
    assert.equal(saves[0].preset.extensions.other,'keep');
    assert.deepEqual(presetOrderIds(saves[0].preset),['a1','added','a2','b1']);
    inactive.prompt_order[0].order.push({identifier:'new',enabled:true});
    await zero(manager,'bar',inactive,{skipUpdate:true});
    assert.equal(inactive.extensions.groups.prompts.new,undefined);
    assert.deepEqual(presetOrderIds(saves[1].preset),['a1','new']);
    cached.prompt_order[0].order.push({identifier:'native',enabled:true});
    await manager.savePreset('foo',cached,{skipUpdate:true});
    assert.equal(cached.extensions.groups.prompts.native,undefined);
    assert.equal(saves.length,3);assert.equal(refresh.length,2);
    stop();assert.equal(manager.savePreset,native);
});
