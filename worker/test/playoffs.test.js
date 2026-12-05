import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyLeague,standings} from '../src/domain.js';
import {createGameweeks,advanceGameweeks} from '../src/gameweeks.js';
function setup(size) {
 const s=emptyLeague('l','League','CODE',{id:'u0',username:'User 0'});
 const stats={rosterTeams:['A','B'],teams:{A:[],B:[]},players:{},matches:[],schedule:Array.from({length:14},(_,i)=>({url:'m'+i,teams:['A','B'],startTime:new Date(2000000000000+i*86400000).toISOString(),completed:false,leagueStage:true}))};
 for(let u=0;u<size;u++) {
  if(u)s.members.push({id:'u'+u,username:'User '+u});
  const names=Array.from({length:11},(_,i)=>'P'+u+'-'+i);
  s.teams['u'+u]={starting_11:names};
  names.forEach((name,i)=>{s.drafted.push({user_id:'u'+u,player_id:name});stats.players[name]={team:'A',playerType:i<4?'batsman':i<8?'bowler':'allrounder',batting:[]};});
 }
 return {s,stats};
}
for (const size of [2,3,4,6]) test(`${size} managers get the correct playoff bracket and stable group standings`,()=>{
 const {s,stats}=setup(size);
 createGameweeks(s,'u0',stats,12,1,0);
 assert.equal(s.gameweeks.length,size>=4?14:13);
 stats.schedule.slice(0,12).forEach(m=>{m.completed=true;stats.matches.push({url:m.url});});
 advanceGameweeks(s,stats,2000000000000+14*86400000);
 const table=standings(s);
 const stage=size>=4?'semifinal':'final';
 const playoffs=s.matches.filter(m=>m.stage===stage);
 assert.equal(playoffs.length,size>=4?2:1);
 assert.deepEqual(playoffs.map(m=>[m.team_a_id,m.team_b_id]),size>=4?[['u0','u3'],['u1','u2']]:[['u0','u1']]);
 // All playoff XIs were captured even before results became available.
 assert(s.gameweeks.at(-1).locked_lineups);
 stats.schedule.slice(12).forEach(m=>{m.completed=true;stats.matches.push({url:m.url});});
 advanceGameweeks(s,stats,2000000000000+15*86400000);
 assert.equal(s.champion_id,'u0');
 assert.equal(s.matches.filter(m=>m.stage==='final').length,1);
 assert.deepEqual(standings(s),table);
 const snapshot=JSON.stringify(s);advanceGameweeks(s,stats,2000000000000+16*86400000);assert.equal(JSON.stringify(s),snapshot);
});
test('season limits reserve playoff rounds',()=>{
 const {s,stats}=setup(4);
 assert.throws(()=>createGameweeks(s,'u0',stats,13,1,0),/12 group/);
 assert.throws(()=>createGameweeks(s,'u0',stats,12,2,0),/reserve/);
});

test('automatic round robin maximizes complete cycles within twelve rounds',async()=>{
 const {automaticSeasonPlan,createAutomaticGameweeks}=await import('../src/gameweeks.js');
 for(const [members,count] of [[2,12],[3,12],[4,12],[5,10],[6,10],[7,7],[8,7],[12,11],[13,12],[20,12]]) assert.equal(automaticSeasonPlan(members).count,count);
 const {s,stats}=setup(5);
 createAutomaticGameweeks(s,'u0',stats,false,0);
 assert.equal(s.gameweeks.filter(w=>w.stage==='group').length,10);
 const pairings=new Map();const appearances={};
 for(const m of s.matches){const pair=[m.team_a_id,m.team_b_id].sort().join('/');pairings.set(pair,(pairings.get(pair)||0)+1);for(const id of [m.team_a_id,m.team_b_id])appearances[id]=(appearances[id]||0)+1;}
 assert.equal(pairings.size,10);assert([...pairings.values()].every(n=>n===2));assert(Object.values(appearances).every(n=>n===8));
 assert.deepEqual(s.gameweeks.slice(-2).map(w=>w.ipl_round),[11,12]);
 assert.throws(()=>automaticSeasonPlan(5,2),/Not enough/);
});

test('playoffs are visible before their deadline, and actual winners reach the final',()=>{
 const {s,stats}=setup(4);createGameweeks(s,'u0',stats,1,1,0);
 const start=Date.parse(stats.schedule[0].startTime);
 stats.schedule[0].completed=true;stats.matches=[{url:'m0'}];
 advanceGameweeks(s,stats,start+1000);
 const semis=s.matches.filter(m=>m.stage==='semifinal');
 assert.equal(semis.length,2);assert(semis.every(m=>m.status==='pending'));
 stats.players['P3-0'].batting=[{matchUrl:'m1',runs:100}];
 stats.players['P2-0'].batting=[{matchUrl:'m1',runs:80},{matchUrl:'m2',runs:50}];
 stats.schedule[1].completed=true;stats.matches.push({url:'m1'});
 advanceGameweeks(s,stats,start+86400000+1000);
 const final=s.matches.find(m=>m.stage==='final');
 assert.deepEqual([final.team_a_id,final.team_b_id],['u3','u2']);assert.equal(final.status,'pending');
 stats.schedule[2].completed=true;stats.matches.push({url:'m2'});advanceGameweeks(s,stats,start+2*86400000+1000);
 assert.equal(s.champion_id,'u2');
});
test('late group imports cannot let a manager edit an already-started playoff XI',()=>{
 const {s,stats}=setup(4);createGameweeks(s,'u0',stats,1,1,0);
 const start=Date.parse(stats.schedule[1].startTime);advanceGameweeks(s,stats,start+1000);
 const before=[...s.gameweeks[1].locked_lineups.u0];
 assert.equal(s.gameweeks[1].status,'awaiting_qualification');
 s.teams.u0.starting_11.reverse();s.gameweeks[1].lineups.u0.reverse();
 stats.schedule[0].completed=true;stats.matches=[{url:'m0'}];advanceGameweeks(s,stats,start+2000);
 assert.deepEqual(s.gameweeks[1].locked_lineups.u0,before);
 assert.deepEqual(s.matches.find(m=>m.stage==='semifinal').breakdowns.u0.starting_11,before);
});
test('postponements never reuse an assigned IPL match in another round',()=>{
 const {s,stats}=setup(4);createGameweeks(s,'u0',stats,2,1,0);
 const start=Date.parse(stats.schedule[0].startTime);
 stats.schedule[0].startTime=new Date(start+5*86400000).toISOString();
 advanceGameweeks(s,stats,start+86400000+1000);
 assert.deepEqual(s.gameweeks.map(w=>w.team_matches[0].url),['m0','m1','m2','m3']);
 assert.equal(s.gameweeks[0].lock_at,new Date(start).toISOString());
});
test('every league size fits the imported IPL regular schedule and excludes IPL playoffs',async()=>{
 const {readFileSync}=await import('node:fs');
 const real=JSON.parse(readFileSync(new URL('./fixtures/ipl-2026-schedule.json',import.meta.url),'utf8'));
 const {createAutomaticGameweeks}=await import('../src/gameweeks.js');
 for(let size=2;size<=20;size++) {
  const {s,stats}=setup(size);Object.assign(stats,real);
  Object.values(stats.players).forEach(p=>p.team=real.rosterTeams[0]);
  createAutomaticGameweeks(s,'u0',stats,true,0);
  const groups=s.gameweeks.filter(w=>w.stage==='group');
  assert(groups.length<=12);assert(s.gameweeks.length<=14);
  const perManager={};
  for(const w of groups){const seen=new Set();for(const m of s.matches.filter(m=>m.round_number===w.number)){assert.notEqual(m.team_a_id,m.team_b_id);for(const id of [m.team_a_id,m.team_b_id]){assert(!seen.has(id));seen.add(id);perManager[id]=(perManager[id]||0)+1;}}}
  assert(Object.values(perManager).every(n=>n<=12));
  for(const team of real.rosterTeams){const urls=s.gameweeks.map(w=>w.team_matches.find(m=>m.team===team).url);assert.equal(new Set(urls).size,urls.length);for(const url of urls)assert.equal(real.schedule.find(m=>m.url===url).leagueStage,true);}
 }
});
