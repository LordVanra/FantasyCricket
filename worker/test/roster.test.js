import test from 'node:test';
import assert from 'node:assert/strict';
import {claimFreeAgent,emptyLeague} from '../src/domain.js';
test('free-agent claims enforce completed drafts, ownership, squad cap and preserve saved XIs',()=>{
 const s=emptyLeague('l','L','CODE',{id:'a',username:'Alice'});s.members.push({id:'b',username:'Bob'});
 const stats={players:{New:{},Owned:{}}};
 assert.throws(()=>claimFreeAgent(s,'a','New',stats),/Complete the draft/);
 s.draft={is_active:false,current_pick:30};
 s.teams.a={starting_11:['Owned']};s.drafted=[{user_id:'b',player_id:'Owned'}];
 assert.throws(()=>claimFreeAgent(s,'a','Owned',stats),/already rostered/);
 assert.throws(()=>claimFreeAgent(s,'a','Missing',stats),/Unknown/);
 assert.throws(()=>claimFreeAgent(s,'outsider','New',stats),/Join/);
 claimFreeAgent(s,'a','New',stats);
 assert.deepEqual(s.teams.a.starting_11,['Owned']);
 assert.throws(()=>claimFreeAgent(s,'b','New',stats),/already rostered/);
 s.drafted=Array.from({length:15},(_,i)=>({user_id:'b',player_id:'B'+i}));
 assert.throws(()=>claimFreeAgent(s,'b','New',stats),/full/);
});
