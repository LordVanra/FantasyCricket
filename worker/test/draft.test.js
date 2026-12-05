import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLeague, startDraft, pick } from '../src/domain.js';
import { currentDrafter, draftRoundOrder } from '../../shared/draft.mjs';

for (const size of [2, 3, 5, 8]) test(`snake draft completes 15 rounds for ${size} managers`, () => {
  const ids = Array.from({length:size}, (_,i)=>`u${i}`);
  const s = emptyLeague('league','Test','CODE',{id:ids[0],username:ids[0]});
  s.members=ids.map(id=>({id,username:id}));
  const stats={players:Object.fromEntries(Array.from({length:size*15},(_,i)=>[`p${i}`,{playerType:'batsman'}]))};
  startDraft(s,ids[0],ids,stats);
  assert.equal(s.draft.format,'snake');
  s.draft.auto_draft_user_ids=[...ids];
  for(let round=0;round<15;round++) {
    const expected=round%2 ? [...ids].reverse() : ids;
    assert.deepEqual(draftRoundOrder(s.draft),expected);
    for(const id of expected) {
      const n=s.draft.current_pick;
      assert.equal(currentDrafter(s.draft),id);
      const wrong=ids.find(other=>other!==id);
      assert.throws(()=>pick(s,wrong,wrong,`p${n}`,n,stats),/turn/);
      // Exercise manual picks and picks made for an opted-in manager.
      pick(s,n%2 ? ids[0] : id,id,`p${n}`,n,stats);
      assert.throws(()=>pick(s,id,id,`p${n}`,n,stats),/mismatch|not active/);
    }
  }
  assert.equal(s.draft.is_active,false);
  for(const id of ids) assert.equal(s.drafted.filter(p=>p.user_id===id).length,15);
  assert.equal(new Set(s.drafted.map(p=>p.player_id)).size,size*15);
  assert.equal(s.draft.picks.length,size*15);
});
test('legacy draft order and empty states remain safe',()=>{
  assert.equal(currentDrafter(null),undefined);
  const draft={turn_order:['a','b','c'],current_pick:3};
  assert.equal(currentDrafter(draft),'a');
  assert.deepEqual(draftRoundOrder({...draft,format:'snake'}),['c','b','a']);
  assert.deepEqual(draft.turn_order,['a','b','c']);
});
