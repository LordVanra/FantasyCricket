import { check, ensureDefaultLineups, commissioner, validateLineup, fixtures, playerPoints, standings, now } from './domain.js';

// The ordinal belongs to the IPL team, never to the player's appearances.
export function teamRoundPlan(stats, ordinal) {
  const teams = stats.rosterTeams?.length ? stats.rosterTeams : Object.keys(stats.teams || {});
  check(teams.length >= 2, 'Competition squads are not loaded');
  const schedule = (stats.schedule || []).filter(m => m.leagueStage !== false);
  return teams.map(team => {
    const games = schedule.filter(m => m.teams?.includes(team)).sort((a,b) => Date.parse(a.startTime) - Date.parse(b.startTime) || a.url.localeCompare(b.url));
    const game = games[ordinal - 1];
    check(game && Number.isFinite(Date.parse(game.startTime)), 'The full schedule for this IPL team round is not available yet');
    return { team, url: game.url, startTime: game.startTime };
  });
}
export function automaticSeasonPlan(memberCount, availableRounds = 14) {
  check(memberCount >= 2, 'At least two managers are required');
  const playoffs = memberCount >= 4 ? 2 : 1;
  const capacity = Math.min(12, availableRounds - playoffs);
  check(capacity >= 1, 'Not enough scheduled IPL team rounds remain for group matches and playoffs');
  const cycle = memberCount % 2 ? memberCount : memberCount - 1;
  // Prefer complete cycles so every pairing and bye occurs equally often.
  const count = cycle <= capacity ? Math.floor(capacity / cycle) * cycle : capacity;
  return { count, playoffs, cycle, completeCycles: cycle <= capacity };
}
export function createAutomaticGameweeks(s, actor, stats, historical = false, clock = Date.now()) {
  commissioner(s, actor);
  const available=[];
  for(let ordinal=1; ordinal<=14; ordinal++) {
    let plan;
    try { plan=teamRoundPlan(stats,ordinal); } catch { break; }
    if(historical || Math.min(...plan.map(m=>Date.parse(m.startTime))) > clock) available.push(ordinal);
  }
  const {count}=automaticSeasonPlan(s.members.length,available.length);
  return createGameweeks(s,actor,stats,count,available[0],clock,historical);
}
export function createGameweeks(s, actor, stats, count, firstRound, clock = Date.now(), historical = false) {
  commissioner(s, actor);
  check(!s.draft?.is_active && s.drafted.length > 0, 'Complete the draft first');
  check(!s.gameweeks?.some(w => Date.parse(w.lock_at) <= clock), 'A started season cannot be replaced');
  check(!s.matches.some(m => m.status === 'completed'), 'Completed results cannot be replaced');
  const playoffRounds = s.members.length >= 4 ? 2 : 1;
  check(Number.isInteger(count) && count >= 1 && count <= 12 && Number.isInteger(firstRound) && firstRound >= 1 && firstRound + count + playoffRounds - 1 <= 14, 'Choose at most 12 group rounds and reserve IPL team rounds for playoffs (maximum 14 total)');
  ensureDefaultLineups(s, stats);
  for (const m of s.members) validateLineup(s, m.id, s.teams[m.id]?.starting_11 || [], stats);
  const weeks = Array.from({length:count+playoffRounds}, (_, i) => {
    const teamMatches = teamRoundPlan(stats, firstRound + i);
    const lockAt = new Date(Math.min(...teamMatches.map(m => Date.parse(m.startTime)))).toISOString();
    check(historical || Date.parse(lockAt) > clock, 'This IPL round has already started. Use historical results or wait for a future season');
    return { stage: i < count ? 'group' : i === count && playoffRounds === 2 ? 'semifinal' : 'final', number: i+1, ipl_round: firstRound+i, lock_at: lockAt, status:'upcoming', team_matches:teamMatches,
      lineups:Object.fromEntries(s.members.map(m => [m.id, [...s.teams[m.id].starting_11]])) };
  });
  fixtures(s, actor, count);
  s.matches.forEach(m=>m.stage='group');
  s.gameweeks = weeks; s.scoring_version = 3; s.historical = historical;
  if (historical) advanceGameweeks(s, stats, clock);
  return weeks;
}
export function saveGameweekLineup(s, actor, number, lineup, stats, clock=Date.now()) {
  const w=s.gameweeks?.find(w=>w.number===number);
  check(w, 'Gameweek not found',404);
  check(clock < Date.parse(w.lock_at), 'This gameweek lineup is locked',409);
  validateLineup(s, actor, lineup, stats);
  w.lineups[actor]=[...lineup];
  return w.lineups[actor];
}
function scoreForMatch(player, url, slot) {
  const single = Object.fromEntries(['batting','bowling','fielding'].map(type=>[type,(player?.[type] || []).filter(e=>e.matchUrl===url)]));
  return playerPoints(single,1,slot);
}
export function advanceGameweeks(s, stats, clock=Date.now()) {
  if (!s.gameweeks) return;
  const schedule = new Map((stats.schedule || []).map(m=>[m.url,m]));
  const imported = new Set((stats.matches || []).map(m=>m.url));
  for(const w of s.gameweeks) {
    if(w.status==='completed') continue;
    // Keep fixture identities stable: a postponement must not score one game twice.
    w.team_matches = w.team_matches.map(m=>({...m,startTime:schedule.get(m.url)?.startTime || m.startTime}));
    // Never move a lock later: postponements must not reopen a previously locked XI.
    const starts=w.team_matches.map(m=>Date.parse(schedule.get(m.url)?.startTime || m.startTime));
    const earlier=Math.min(Date.parse(w.lock_at),...starts);
    w.lock_at=new Date(earlier).toISOString();
    const seedPlayoffs=()=>{
    if (w.stage && w.stage !== 'group' && !s.matches.some(m=>m.round_number===w.number)) {
      const groups=s.gameweeks.filter(g=>g.stage==='group');
      if (!groups.every(g=>g.status==='completed')) return;
      s.playoff_seeds ||= standings(s).map(r=>r.user_id);
      let pairs;
      if (w.stage==='semifinal') pairs=[[s.playoff_seeds[0],s.playoff_seeds[3]],[s.playoff_seeds[1],s.playoff_seeds[2]]];
      else {
        const semis=s.matches.filter(m=>m.stage==='semifinal');
        if (s.gameweeks.some(g=>g.stage==='semifinal') && (semis.length!==2 || semis.some(m=>m.status!=='completed'))) return;
        pairs=[semis.length ? semis.map(m=>m.winner_id) : s.playoff_seeds.slice(0,2)];
      }
      for (const [a,b] of pairs) s.matches.push({id:crypto.randomUUID(),league_id:s.id,round_number:w.number,stage:w.stage,team_a_id:a,team_b_id:b,team_a_score:0,team_b_score:0,status:'pending'});
    }
    };
    seedPlayoffs();
    if(clock < earlier) continue;
    if(!w.locked_lineups) {
      w.locked_lineups={}; w.player_teams={};
      for(const m of s.members) {
        const lineup=w.lineups[m.id] || [];
        try { validateLineup(s,m.id,lineup,stats); w.locked_lineups[m.id]=[...lineup]; }
        catch { w.locked_lineups[m.id]=[]; }
        for(const name of w.locked_lineups[m.id]) w.player_teams[name]=stats.players[name]?.team;
      }
    }
    if(w.stage && w.stage!=='group' && !s.matches.some(m=>m.round_number===w.number)) { w.status='awaiting_qualification'; continue; }
    const completed=m=>schedule.get(m.url)?.completed===true && imported.has(m.url);
    w.completed_teams=w.team_matches.filter(completed).length;
    const finished=w.completed_teams===w.team_matches.length;
    w.status=finished?'completed':'live';
    for(const match of s.matches.filter(m=>m.round_number===w.number)) {
      match.breakdowns={};
      for(const id of [match.team_a_id,match.team_b_id]) {
        const lineup=w.locked_lineups[id] || [];
        const players=lineup.map((name,index)=> {
          const team=w.player_teams[name];
          const fixture=w.team_matches.find(m=>m.team===team);
          const available=fixture && completed(fixture);
          const player=stats.players[name];
          const result=scoreForMatch(available?player:null,fixture?.url,index+1);
          const appeared=available && ['batting','bowling','fielding'].some(type=>player?.[type]?.some(e=>e.matchUrl===fixture.url));
          return { player_name:name, team, match_url:fixture?.url, appearance_status:available?(appeared?'played':'did_not_play'):'awaiting_result', ...result };
        });
        match.breakdowns[id]={match_id:match.id,user_id:id,round_number:w.number,starting_11:[...lineup],players,team_total:Math.round(players.reduce((n,p)=>n+p.points,0)*10)/10,status:w.status,missing_lineup:lineup.length!==11};
      }
      match.team_a_score=match.breakdowns[match.team_a_id].team_total;
      match.team_b_score=match.breakdowns[match.team_b_id].team_total;
      match.status=w.status;
      match.lock_at=w.lock_at;
      if(finished) {
        match.winner_id=match.team_a_score===match.team_b_score?null:match.team_a_score>match.team_b_score?match.team_a_id:match.team_b_id;
        if (w.stage && w.stage !== 'group' && !match.winner_id) {
          match.winner_id=s.playoff_seeds.indexOf(match.team_a_id)<s.playoff_seeds.indexOf(match.team_b_id)?match.team_a_id:match.team_b_id;
          match.tiebreak='Higher group-stage seed';
        }
        if(w.stage==='final') s.champion_id=match.winner_id;
        match.finalized_at=now();
      }
    }
  }
}
export function removeFromFutureLineups(s, names, clock=Date.now()) {
  for(const w of s.gameweeks || []) if(Date.parse(w.lock_at)>clock) for(const id of Object.keys(w.lineups)) w.lineups[id]=w.lineups[id].filter(n=>!names.includes(n));
}
