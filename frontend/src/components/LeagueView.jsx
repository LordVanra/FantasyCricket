import React, { useState, useEffect } from 'react';
import api from '../api/api';
import { useNotify } from '../hooks/useNotify';

const LeagueView = ({ currentUser, currentLeague, onLeagueChange }) => {
    const [leagues, setLeagues] = useState([]);
    const [busy,setBusy]=useState(false);
    const [joinCode, setJoinCode] = useState('');
    const [createName, setCreateName] = useState('');
    const { notify } = useNotify();

    const loadLeagues = async () => {
        try {
            const data = await api.getLeagues();
            setLeagues(data);
        } catch (error) {
            notify('Could not load leagues: ' + error.message, 'error');
        }
    };

    useEffect(() => {
        loadLeagues();
    }, []);

    const handleCreateLeague = async () => {
        const name = createName.trim();
        if (!name) return notify('Enter a league name', 'error');
        setBusy(true);
        try {
            const league = await api.createLeague(name);
            await api.joinLeague(currentUser.id, league.id);
            notify(`League "${name}" created! Code: ${league.code}`, 'success');
            setCreateName('');
            loadLeagues();
            onLeagueChange(league.id);
        } catch (error) {
            notify('Failed to create league: ' + error.message, 'error');
        } finally {setBusy(false);}
    };

    const handleJoinLeague = async () => {
        const code = joinCode.trim().toUpperCase();
        if (!code) return notify('Enter a league code', 'error');
        setBusy(true);
        try {
            const leagueToJoin = await api.joinLeagueByCode(code);
            notify(`Joined "${leagueToJoin.name}"!`, 'success');
            setJoinCode('');
            loadLeagues();
            onLeagueChange(leagueToJoin.id);
        } catch (error) {
            notify('Failed to join league: ' + error.message, 'error');
        } finally {setBusy(false);}
    };

    const handleSwitchLeague = async (leagueId) => {
        try {
            await api.joinLeague(currentUser.id, leagueId);
            notify('Switched league!', 'success');
            onLeagueChange(leagueId);
        } catch (error) {
            notify('Failed to switch league: ' + error.message, 'error');
        }
    };

    return (
        <section id="league-view" className="view tab-content">
            <header className="page-heading"><h2>Leagues</h2><p>Play against your own group. Join with an invite code or start a league.</p></header>
            <div className="league-layout">
                {currentLeague && <div className="card league-current-card">
                    <div className="league-current-header">
                        <h3>Your League</h3>
                        <span id="current-league-name" className="league-name-display">
                            {currentLeague ? currentLeague.name : '-'}
                        </span>
                    </div>
                    {currentLeague && <p className="dim">Invite code: <strong>{currentLeague.code}</strong></p>}
                    {leagues.length > 1 && <label>Your leagues <select value={currentLeague?.id || ''} onChange={e=>handleSwitchLeague(e.target.value)}>{leagues.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
                </div>}
                <div className="league-actions-grid">
                    <div className="league-form-section">
                        <h3>Join a League</h3>
                        <p className="dim">Enter the league invite code to join</p>
                        <div className="form-group">
                            <input
                                type="text"
                                aria-label="League invite code" placeholder="League invite code" onKeyDown={e=>{if(e.key==='Enter' && !busy)handleJoinLeague();}}
                                value={joinCode}
                                onChange={(e) => setJoinCode(e.target.value)}
                            />
                        </div>
                        <button className="btn btn-primary" disabled={busy || !joinCode.trim()} onClick={handleJoinLeague}>Join League</button>
                    </div>
                    <div className="league-form-section">
                        <h3>Create a League</h3>
                        <p className="dim">Start your own league and invite friends</p>
                        <div className="form-group">
                            <input
                                type="text"
                                aria-label="New league name" placeholder="League name" maxLength={80} onKeyDown={e=>{if(e.key==='Enter' && !busy)handleCreateLeague();}}
                                value={createName}
                                onChange={(e) => setCreateName(e.target.value)}
                            />
                        </div>
                        <button className="btn btn-secondary" disabled={busy || !createName.trim()} onClick={handleCreateLeague}>Create League</button>
                    </div>
                </div>

            </div>
        </section>
    );
};

export default LeagueView;
