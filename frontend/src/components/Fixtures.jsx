import React, { useEffect, useState } from 'react';
import api from '../api/api';
import MatchDetail from './MatchDetail';
import SeasonSetup from './SeasonSetup';

const time = value => value ? new Date(value).toLocaleString() : 'Awaiting schedule';
export default function Fixtures({ currentLeague, currentUser, usersList, isCommissioner, onUpdateScoresTrigger }) {
    const [data,setData]=useState({matches:[],weeks:[]});
    const [loading,setLoading]=useState(true),[error,setError]=useState('');
    const [selected,setSelected]=useState(null),[refresh,setRefresh]=useState(0);
    const [modal,setModal]=useState(null);
    const leagueId=currentLeague?.id;
    useEffect(()=>{setSelected(null);},[leagueId]);
    useEffect(()=>{
        if(!leagueId) return;
        let stopped=false,timer;
        setLoading(true);setData({matches:[],weeks:[]});setModal(null);
        const load=async()=>{
            try {
                const [matches,weeks]=await Promise.all([api.getFixtures(leagueId),api.getGameweeks(leagueId)]);
                if(!stopped){setData({matches,weeks});setError('');setLoading(false);}
            } catch(e){if(!stopped){setError(e.message);setLoading(false);}}
            finally {if(!stopped)timer=setTimeout(load,30000);}
        };
        load();return()=>{stopped=true;clearTimeout(timer);};
    },[leagueId,currentUser?.id,refresh]);
    const reload=()=>{setRefresh(n=>n+1);onUpdateScoresTrigger?.();};
    const week=data.weeks.find(w=>w.number===selected) || data.weeks.find(w=>['live','awaiting_qualification'].includes(w.status)) || data.weeks.find(w=>w.status==='upcoming') || data.weeks.at(-1);
    const matches=week?data.matches.filter(m=>m.round_number===week.number):data.matches;
    const name=id=>usersList.find(u=>u.id===id)?.username || 'Unknown';
    const open=match=>setModal(match);
    if(modal) return <MatchDetail match={data.matches.find(m=>m.id===modal.id) || modal} week={data.weeks.find(w=>w.number===modal.round_number)} name={name} onClose={()=>setModal(null)}/>;
    return <section id="fixtures-view" className="tab-content gameweeks-view">
        <div className="card">
            <h2>Head-to-head gameweeks</h2>
            <p>One opponent. One match per IPL team. Each round uses the assigned IPL match for that team, even if a player missed earlier games.</p>
            <p className="hint">Rounds can overlap and last more or less than seven days. Your dashboard XI is saved for each matchup when its round begins. A missed appearance scores zero. Results update after the stats import; they are not ball-by-ball live.</p>
            <p className="hint">Win: 2 league points · Draw: 1 · Loss: 0. Ties in the table use net fantasy points.</p>
            <p className="hint">Up to 12 group rounds. With 2–3 managers, the top two reach the final. With 4+, semifinals are 1 vs 4 and 2 vs 3. Playoffs use the following IPL team rounds; tied playoff scores favor the higher group seed.</p>
            {error && <p role="alert">{error}</p>}
            {loading && <p>Loading gameweeks…</p>}
            {!loading && !data.weeks.length && data.matches.length>0 && <p>These are fixtures from the previous scoring system. Existing results are preserved. A completed season cannot be replaced.</p>}
            {isCommissioner && !loading && <SeasonSetup key={leagueId} leagueId={leagueId} onCreated={reload}/>}
            {!isCommissioner && !loading && !data.weeks.length && <p>Your commissioner can generate the schedule once the draft is complete.</p>}
            {!!data.weeks.length && <label>Gameweek <select value={week?.number} onChange={e=>setSelected(Number(e.target.value))}>
                {data.weeks.map(w=><option key={w.number} value={w.number}>{w.stage==='semifinal'?'Semifinals':w.stage==='final'?'Final':`Gameweek ${w.number}`} · IPL round {w.ipl_round} · {w.status}</option>)}
            </select></label>}
        </div>
        {week && <div className="card">
            <h3>{week.stage==='semifinal'?'Semifinals':week.stage==='final'?'Final':`Gameweek ${week.number}`} · {week.status}</h3>
            <p>Lineup deadline: <strong>{time(week.lock_at)}</strong> (your local time)</p>
            <p>Expected finish: <strong>{time(new Date(Math.max(...week.team_matches.map(m=>Date.parse(m.startTime)))+4*3600000).toISOString())}</strong> · estimate; results finalize after all scorecards are imported.</p>
            {week.status==='awaiting_qualification' && <p>Waiting for the previous round’s results to confirm qualifiers. This round’s XI has already been saved.</p>}
            <p>{week.completed_teams || 0}/{week.team_matches.length} IPL team results imported</p>
            <details><summary>Which IPL match counts for each team?</summary>
                <ul>{week.team_matches.map(m=><li key={m.team}><strong>{m.team}</strong>: match {week.ipl_round} · {time(m.startTime)} · <a href={m.url} target="_blank" rel="noreferrer">Scorecard</a></li>)}</ul>
            </details>
        </div>}
        <div className="card">
            <h3>{week?'Matchups':'Fixtures'}</h3>
            {week && (!week.stage || week.stage==='group') && !matches.some(m=>[m.team_a_id,m.team_b_id].includes(currentUser.id)) && <p>You have a bye this gameweek. No head-to-head league points are awarded.</p>}
            {week?.stage && week.stage!=='group' && matches.length>0 && !matches.some(m=>[m.team_a_id,m.team_b_id].includes(currentUser.id)) && <p>You have not qualified for this round. You can follow the matchups below.</p>}
            {!matches.length && <p>{week?.stage==='semifinal'?'Top four seeds qualify after the group stage.':week?.stage==='final'?'Finalists will appear once the preceding round is complete.':'No matchups yet.'}</p>}
            {matches.map(m=><button type="button" key={m.id} className="match-card matchup-link" onClick={()=>open(m)}>
                <strong>{name(m.team_a_id)}</strong>
                <div className="match-score">{m.status==='pending'?'—':m.team_a_score} : {m.status==='pending'?'—':m.team_b_score}<div className="match-status">{m.status} · View both XIs →</div>{m.stage && m.stage!=='group' && m.winner_id && <small>Winner: {name(m.winner_id)}{m.tiebreak ? ' · Higher seed advances' : ''}</small>}
                <small>{m.finalized_at ? `Finalized ${time(m.finalized_at)}` : week ? `Expected finish ${time(new Date(Math.max(...week.team_matches.map(t=>Date.parse(t.startTime)))+4*3600000).toISOString())}` : 'Finish date unavailable'}</small></div>
                <strong>{name(m.team_b_id)}</strong>
            </button>)}
        </div>
    </section>;
}
