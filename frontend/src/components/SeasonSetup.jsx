import React, { useEffect, useState } from 'react';
import api from '../api/api';

export default function SeasonSetup({ leagueId, onCreated }) {
    const [state,setState]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[historical,setHistorical]=useState(false);
    const [revision,setRevision]=useState(0);
    useEffect(()=>{
        let cancelled=false; setState(null);setError('');
        Promise.all([api.getDraftState(leagueId),api.getGameweeks(leagueId),api.getFixtures(leagueId),api.getTournamentStats()])
            .then(([draft,weeks,matches,stats])=>{if(!cancelled)setState({draft,weeks,matches,stats});})
            .catch(e=>{if(!cancelled)setError(e.message);});
        return()=>{cancelled=true;};
    },[leagueId,revision]);
    const started=state?.weeks.some(w=>Date.parse(w.lock_at)<=Date.now()) || state?.matches.some(m=>m.status==='completed');
    const drafted=state?.draft && !state.draft.is_active && state.draft.picks?.length>0;
    return <div className="season-setup">
        <h3>Season schedule</h3>
        {error && <p role="alert">{error}</p>}
        {!state ? <p>Loading schedule…</p> : started ? <p className="hint">The season has started. Saved matchups and results are preserved.</p> : <form onSubmit={async e=>{
            e.preventDefault();setBusy(true);setError('');
            try {await api.createGameweeks(leagueId,historical);setRevision(n=>n+1);onCreated?.();}
            catch(e){setError(e.message);}finally{setBusy(false);}
        }}>
            <p className="hint">Round-robin matchups and playoffs are planned automatically within the IPL regular season. Full cycles keep opponents and byes balanced; large leagues use a partial cycle if necessary.</p>
            {!drafted && <p>Complete the draft before generating a schedule.</p>}
            <label><input type="checkbox" checked={historical} disabled={busy} onChange={e=>setHistorical(e.target.checked)}/> Replay historical results</label>
            {historical && <p className="hint">Past rounds use your current XI and finalize immediately. Save your XI and batting order first.</p>}
            {!!state.weeks.length && <p className="hint">Regenerating replaces all upcoming matchups and uses each manager’s current XI.</p>}
            <button className="btn btn-primary" disabled={busy || !drafted || !state.stats.schedule?.length}>{busy?'Generating…':state.weeks.length?'Regenerate schedule':'Generate schedule'}</button>
            {!state.stats.schedule?.length && <p className="hint">Waiting for the IPL schedule.</p>}
        </form>}
    </div>;
}
