import test, {mock} from 'node:test';
mock.method(globalThis,'fetch',async()=>Response.json({success:true,action:'signup',hostname:'example.com',challenge_ts:new Date(Date.now()).toISOString()}));
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker, { mutate } from '../src/index.js';
import { emptyLeague, startDraft, pick, trade, actOnTrade, fixtures, playerPoints, finalizeScores, standings, validateLineup } from '../src/domain.js';

const players = Object.fromEntries(Array.from({ length: 66 }, (_, i) => [`P${i}`, { name: `P${i}`, playerType: i % 11 < 4 ? 'batsman' : i % 11 < 8 ? 'bowler' : 'allrounder', batting: [{ matchUrl: 'm1', matchNumber: 1, runs: 10, fours: 1, sixes: 1 }] }]));
const stats = { players, matches: [] };
const alice = { id: 'a', username: 'alice' }, bob = { id: 'b', username: 'bob' };
function league() { const s = emptyLeague('l', 'League', 'CODE', alice); s.members.push(bob); return s; }
function dbAdapter() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0002_signup_security.sql', import.meta.url), 'utf8'));
  const adapter = { prepare(sql) {
    const build = args => ({ bind: (...values) => build(values),
      first: async () => db.prepare(sql).get(...args) || null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }) });
    return build([]);
  }, async batch(queries) {
    db.exec('BEGIN');
    try { const result = []; for (const q of queries) result.push(await q.run()); db.exec('COMMIT'); return result; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  } };
  return adapter;
}
test('draft validates turn, player existence and duplicates before changing ownership', () => {
  const s = league(); startDraft(s, 'a', ['a', 'b'], stats);
  assert.throws(() => pick(s, 'b', 'b', 'P1', 0, stats), /turn/);
  assert.throws(() => pick(s, 'a', 'a', 'missing', 0, stats), /Unknown/);
  assert.equal(s.drafted.length, 0);
  pick(s, 'a', 'a', 'P1', 0, stats);
  assert.equal(s.draft.current_pick, 1);
  assert.throws(() => pick(s, 'b', 'b', 'P1', 1, stats), /already drafted/);
  assert.throws(() => pick(s, 'a', 'a', 'P2', 0, stats), /mismatch/);
});
test('trade validates recipient and current ownership; acceptance updates both teams', () => {
  const s = league();
  s.drafted = [{ player_id: 'P1', user_id: 'a' }, { player_id: 'P2', user_id: 'b' }];
  s.teams = { a: { starting_11: ['P1'] }, b: { starting_11: ['P2'] } };
  const t = trade(s, 'a', { receiverId: 'b', offered: ['P1'], requested: ['P2'] });
  assert.throws(() => actOnTrade(s, 'a', t.id, 'accepted'), /authorized/);
  actOnTrade(s, 'b', t.id, 'accepted');
  assert.equal(s.drafted[0].user_id, 'b'); assert.equal(s.drafted[1].user_id, 'a');
  assert.deepEqual(s.teams.a.starting_11, []);
  assert.throws(() => actOnTrade(s, 'b', t.id, 'accepted'), /pending/);
});
test('fielding-only appearances count for scoring', () => {
  assert.equal(playerPoints({ fielding: [{ matchUrl: 'm', matchNumber: 1, catches: 2 }] }, 1).points, 16);
  assert.equal(playerPoints(players.P0, 2).points, 0);
});
test('lineups reject duplicate, unowned and insufficient-role players', () => {
  const s = league(), lineup = Array.from({ length: 11 }, (_, i) => `P${i}`);
  s.drafted = lineup.map(player_id => ({ player_id, user_id: 'a' }));
  assert.doesNotThrow(() => validateLineup(s, 'a', lineup, stats));
  assert.throws(() => validateLineup(s, 'a', Array(11).fill('P0'), stats), /different/);
  assert.throws(() => validateLineup(s, 'b', lineup, stats), /own/);
  const onlyBatsmen = { players: Object.fromEntries(lineup.map(p => [p, { playerType: 'batsman' }])) };
  assert.throws(() => validateLineup(s, 'a', lineup, onlyBatsmen), /bowlers/);
});
test('stale trade cannot transfer a player now owned by someone else', () => {
  const s = league(); s.drafted = [{ player_id: 'P1', user_id: 'a' }, { player_id: 'P2', user_id: 'b' }];
  const t = trade(s, 'a', { receiverId: 'b', offered: ['P1'], requested: ['P2'] });
  s.drafted[0].user_id = 'b';
  assert.throws(() => actOnTrade(s, 'b', t.id, 'accepted'), /ownership changed/);
  assert.equal(t.status, 'pending');
});
test('15 picks per member completes the draft without allowing extra picks', () => {
  const s = league(); startDraft(s, 'a', ['a', 'b'], stats);
  for (let i = 0; i < 30; i++) {
    const id = [0, 3].includes(i % 4) ? 'a' : 'b'; pick(s, id, id, `P${i}`, i, stats);
  }
  assert.equal(s.draft.is_active, false);
  assert.equal(s.drafted.filter(p => p.user_id === 'a').length, 15);
  assert.throws(() => pick(s, 'a', 'a', 'P30', 30, stats), /not active/);
});
test('round robin handles odd teams without self matches', () => {
  const s = league(); s.members.push({ id: 'c', username: 'charlie' });
  fixtures(s, 'a', 3);
  assert.equal(s.matches.length, 3);
  assert.equal(new Set(s.matches.map(m => [m.team_a_id, m.team_b_id].sort().join())).size, 3);
  assert.throws(() => fixtures(s, 'b', 1), /Commissioner/);
});
test('scoring is due-gated, immutable and keeps lineup snapshots', () => {
  const s = league(); fixtures(s, 'a', 1);
  for (const [id, offset] of [['a', 0], ['b', 11]]) {
    const lineup = Array.from({ length: 11 }, (_, i) => `P${offset + i}`);
    s.teams[id] = { starting_11: lineup };
    s.drafted.push(...lineup.map(player_id => ({ player_id, user_id: id })));
  }
  assert.equal(finalizeScores(s, 'a', stats, 0), 0);
  s.matches[0].score_due_at = '2000-01-01T00:00:00Z';
  assert.equal(finalizeScores(s, 'a', stats, 0), 1);
  assert.equal(s.matches[0].team_a_score, 171.1);
  s.teams.a.starting_11 = [];
  assert.equal(finalizeScores(s, 'a', { players: {} }, 0), 0);
  assert.equal(s.matches[0].breakdowns.a.starting_11.length, 11);
  assert.equal(standings(s)[0].points, 1);
});
test('concurrent database picks commit exactly one winner', async () => {
  const db = dbAdapter(), s = league(); startDraft(s, 'a', ['a', 'b'], stats);
  await db.prepare('INSERT INTO leagues(id,code,state) VALUES(?,?,?)').bind(s.id, s.code, JSON.stringify(s)).run();
  const results = await Promise.allSettled(['P1', 'P2'].map(p => mutate(db, 'l', s => pick(s, 'a', 'a', p, 0, stats))));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const saved = JSON.parse((await db.prepare('SELECT state FROM leagues WHERE id=?').bind('l').first()).state);
  assert.equal(saved.chat.length, 1);
  assert.equal(saved.drafted.length, 1); assert.equal(saved.draft.current_pick, 1);
});
test('HTTP auth, sessions, server authority, stats upload and logout', async () => {
  const env = { DB: dbAdapter(), AUTH_LIMITER: { limit: async () => ({ success: true }) }, TURNSTILE_SECRET_KEY:'unit-secret',TURNSTILE_SITE_KEY:'unit-site',TURNSTILE_HOSTNAMES:'example.com', STATS_SYNC_TOKEN: 'test-token' };
  let cookie = '';
  async function request(op, params = {}, extra = {}) {
    if(op==='signUp')params={...params,turnstileToken:crypto.randomUUID()};
    const r = await worker.fetch(new Request('https://example.com/api/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, ...extra }, body: JSON.stringify({ op, params }) }), env);
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, data: await r.json() };
  }
  assert.equal((await request('getLeagues')).status, 401);
  const credentials = { email: 'alice@fantasy-app.internal', password: 'Password123!' };
  assert.equal((await request('signUp', credentials)).status, 200);
  assert.equal((await request('signUp', credentials)).status, 409);
  assert.equal((await request('signIn', { ...credentials, password: 'wrong-password' })).status, 401);
  assert.equal((await request('signIn', credentials)).status, 200);
  assert.match(cookie, /^fantasy_session=/);
  assert.equal((await request('getUser')).data.username, 'alice');
  assert.equal((await request('changePassword',{newPassword:'NewPassword123!'})).status,400);
  assert.equal((await request('changePassword',{newPassword:'NewPassword123!',currentPassword:'wrong'})).status,403);
  assert.equal((await request('deleteAccount',{currentPassword:'wrong'})).status,403);
  const previousSession=cookie;
  await request('signIn',credentials);
  assert.equal((await request('changePassword',{newPassword:'NewPassword123!',currentPassword:'Password123!'})).status,200);
  const revoked=await worker.fetch(new Request('https://example.com/api/rpc',{method:'POST',headers:{'Content-Type':'application/json',Cookie:previousSession},body:JSON.stringify({op:'getUser'})}),env);
  assert.equal(await revoked.json(),null);

  await request('getDefaultLeague');
  assert.deepEqual((await request('getLeagues')).data, []);
  assert.equal((await request('joinLeague', {leagueId:'default'})).status,403);
  assert.equal((await request('ensureUserProfile', {leagueId:'default'})).status,403);
  assert.equal((await request('joinLeagueByCode', {code:'NOT-A-CODE'})).status,404);
  await request('joinLeagueByCode', { code: ' default ' });
  assert.equal((await request('getLeagues')).data[0].commissioner_id, (await request('getUser')).data.id);
  assert.equal((await request('saveUserTeam', { leagueId: 'default', userId: 'other', starting11: [] })).status, 403);
  assert.equal((await request('getLeagues', {}, { Origin: 'https://evil.example' })).status, 403);
  env.APP_ORIGINS = 'https://fantasycricketgame.vercel.app';
  assert.equal((await request('getLeagues', {}, { Origin: 'https://fantasycricketgame.vercel.app' })).status, 200);
  assert.equal((await request('getLeagues', {}, { Origin: 'https://fantasycricketgame.vercel.app.evil.example' })).status, 403);
  const uploaded = await worker.fetch(new Request('https://example.com/api/admin/stats', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-token' }, body: JSON.stringify(stats) }), env);
  assert.equal(uploaded.status, 200);
  const fullStats = { ...stats, tournament: 'season-test', teams: { Alpha: ['m1'], Beta: ['m1'] }, matches: [{ url: 'm1' }] };
  const upload = data => worker.fetch(new Request('https://example.com/api/admin/stats', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-token' }, body: JSON.stringify(data) }), env);
  assert.equal((await upload(fullStats)).status, 200);
  assert.equal((await upload({ ...fullStats, matches: [] })).status, 409);
  assert.equal((await upload({ ...fullStats, teams: { Alpha: ['m1'] } })).status, 409);
  assert.equal(Object.keys((await request('getTournamentStats')).data.players).length, 66);
  assert.equal((await request('getDraftChat', { leagueId: 'default' })).data.length, 0);
  assert.equal((await request('sendDraftChat', { leagueId: 'default', message: 'Before draft' })).status, 409);
  await mutate(env.DB, 'default', state => { state.draft = { is_active: true }; });
  assert.equal((await request('sendDraftChat', { leagueId: 'default', message: '   ' })).status, 400);
  assert.equal((await request('sendDraftChat', { leagueId: 'default', message: 'x'.repeat(1001) })).status, 400);
  const chat = await request('sendDraftChat', { leagueId: 'default', message: '<b>My pick</b>', username: 'imposter' });
  assert.equal(chat.status, 200); assert.equal(chat.data.username, 'alice');
  assert.equal(chat.data.message, '<b>My pick</b>');
  assert.equal((await request('sendDraftChat', { leagueId: 'default', message: 'spam' })).status, 429);
  assert.equal((await request('getDraftChat', { leagueId: 'default' })).data.length, 1);
  await mutate(env.DB, 'default', state => { state.draft.is_active = false; });
  assert.equal((await request('sendDraftChat', { leagueId: 'default', message: 'After draft' })).status, 409);
  const other = emptyLeague('private', 'Private league', 'PRIVATE', { id: 'other', username: 'other' });
  await env.DB.prepare('INSERT INTO leagues(id,code,state) VALUES(?,?,?)').bind(other.id, other.code, JSON.stringify(other)).run();
  assert.equal((await request('getDraftChat', { leagueId: 'private' })).status, 403);
  assert.equal((await request('sendDraftChat', { leagueId: 'private', message: 'intrusion' })).status, 403);
  await request('signOut'); assert.equal((await request('getUser')).data, null);
});

test('players with no appearances can fill an entire draft', () => {
  const s = league();
  const preseason = { players: Object.fromEntries(Object.entries(players).map(([name, p]) => [name, { ...p, batting: [], bowling: [], fielding: [], matches: [] }])), matches: [] };
  startDraft(s, 'a', ['a', 'b'], preseason);
  for (let i = 0; i < 30; i++) { const id = [0, 3].includes(i % 4) ? 'a' : 'b'; pick(s, id, id, 'P' + i, i, preseason); }
  assert.equal(s.drafted.length, 30); assert.equal(s.draft.is_active, false);
  assert.equal(playerPoints(preseason.players.P0, 1).points, 0);
});

test('manual and automatic picks create exactly one attributed announcement, including final pick', () => {
  const s = league(); startDraft(s, 'a', ['a', 'b'], stats);
  s.draft.auto_draft_user_ids = ['b'];
  for (let i = 0; i < 30; i++) {
    const target = [0, 3].includes(i % 4) ? 'a' : 'b';
    pick(s, 'a', target, 'P' + i, i, stats);
    assert.equal(s.chat[i].message, (target === 'a' ? 'alice' : 'bob') + ' picked: P' + i);
    assert.equal(s.chat[i].kind, 'draft_pick');
    assert.equal(s.chat[i].user_id, target);
  }
  assert.equal(s.chat.length, 30);
  assert.throws(() => pick(s, 'a', 'b', 'P29', 29, stats));
  assert.equal(s.chat.length, 30);
  startDraft(s, 'a', ['a', 'b'], stats);
  assert.equal(s.chat.length, 0);
});

test('HTTP gameweek lifecycle: setup, locked lineups and automatic scheduled scoring', async () => {
  const env={DB:dbAdapter(),AUTH_LIMITER:{limit:async()=>({success:true})},TURNSTILE_SECRET_KEY:'unit-secret',TURNSTILE_SITE_KEY:'unit-site',TURNSTILE_HOSTNAMES:'example.com',STATS_SYNC_TOKEN:'test-token'};
  const realNow=Date.now; let clock=realNow(); Date.now=()=>clock;
  const clients=[];
  function client(){let cookie='';return async(op,params={})=>{
    if(op==='signUp')params={...params,turnstileToken:crypto.randomUUID()};
    const r=await worker.fetch(new Request('https://example.com/api/rpc',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify({op,params})}),env);
    if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return{status:r.status,data:await r.json()};
  };}
  const upload=async data=>worker.fetch(new Request('https://example.com/api/admin/stats',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer test-token'},body:JSON.stringify(data)}),env);
  try{
    for(const name of ['one','two']){const call=client(),credentials={email:name+'@fantasy-app.internal',password:'Password123!'};const user=(await call('signUp',credentials)).data.user;await call('signIn',credentials);clients.push({call,user});}
    const [a,b]=clients,league=(await a.call('createLeague',{name:'Gameweeks'})).data;
    for(const c of clients)await c.call('joinLeagueByCode',{code:league.code});
    const tournament={tournament:'test',teams:{A:[],B:[]},rosterTeams:['A','B'],matches:[],schedule:[{url:'match1',teams:['A','B'],startTime:new Date(clock+60000).toISOString(),completed:false,leagueStage:true}],players:Object.fromEntries(Object.entries(players).map(([name,p])=>[name,{...p,team:'A',batting:[{matchUrl:'match1',runs:5}]}]))};
    tournament.schedule.push({...tournament.schedule[0],url:'match2',startTime:new Date(clock+120000).toISOString()});
    assert.equal((await upload(tournament)).status,200);
    assert.equal((await upload({...tournament,schedule:[]})).status,409);
    await a.call('startDraft',{leagueId:league.id,turnOrder:clients.map(c=>c.user.id)});
    for(let i=0;i<30;i++){const index=[0,3].includes(i%4)?0:1,c=clients[index],n=Math.floor(i/2)+index*15;assert.equal((await c.call('makeDraftPick',{leagueId:league.id,userId:c.user.id,playerId:'P'+n,currentPick:i})).status,200);}
    for(let i=0;i<2;i++)assert.equal((await clients[i].call('saveUserTeam',{leagueId:league.id,starting11:Array.from({length:11},(_,j)=>'P'+(i*15+j))})).status,200);
    assert.equal((await b.call('createGameweeks',{leagueId:league.id,count:1,firstRound:1})).status,403);
    assert.equal((await a.call('createGameweeks',{leagueId:league.id,count:1,firstRound:1})).status,200);
    assert.equal((await a.call('getGameweeks',{leagueId:league.id})).data[0].lineup.length,11);
    const reordered=Array.from({length:11},(_,j)=>'P'+j).reverse();
    assert.equal((await a.call('saveUserTeam',{leagueId:league.id,starting11:reordered})).status,200);
    assert.deepEqual((await a.call('getGameweeks',{leagueId:league.id})).data[0].lineup,reordered);
    clock+=61000;
    assert.equal((await a.call('saveGameweekLineup',{leagueId:league.id,round:1,starting11:[]})).status,409);
    assert.equal((await a.call('getFixtures',{leagueId:league.id})).data[0].status,'live');
    const nextLineup=[...reordered].reverse();
    assert.equal((await a.call('saveUserTeam',{leagueId:league.id,starting11:nextLineup})).status,200);
    assert.deepEqual((await a.call('getGameweeks',{leagueId:league.id})).data[0].lineup,reordered);
    tournament.schedule[0].completed=true;tournament.matches=[{url:'match1'}];await upload(tournament);
    const jobs=[];await worker.scheduled({},env,{waitUntil:p=>jobs.push(p)});await Promise.all(jobs);
    const result=(await a.call('getFixtures',{leagueId:league.id})).data[0];assert.equal(result.status,'completed');assert.equal(result.team_a_score,57.1);
    assert.equal((await a.call('getLeagueStandings',{leagueId:league.id})).data[0].played,1);
    await a.call('saveUserTeam',{leagueId:league.id,starting11:reordered});
    assert.deepEqual((await a.call('getFixtures',{leagueId:league.id})).data[0],result);
    assert.equal((await a.call('claimFreeAgent',{leagueId:league.id,playerId:'P40'})).status,409);
    await a.call('releasePlayer',{leagueId:league.id,playerId:'P14'});
    assert.equal((await a.call('claimFreeAgent',{leagueId:league.id,playerId:'P40'})).status,200);
    assert.equal((await b.call('claimFreeAgent',{leagueId:league.id,playerId:'P40'})).status,409);
    assert.deepEqual((await a.call('getFixtures',{leagueId:league.id})).data[0],result);


  }finally{Date.now=realNow;}
});
