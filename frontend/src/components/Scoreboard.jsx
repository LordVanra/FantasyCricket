import React, { useState, useEffect } from 'react';
import api from '../api/api';

const Scoreboard = ({ currentLeague, refreshTrigger }) => {
    const [standings, setStandings] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error,setError]=useState('');

    useEffect(() => {
        let cancelled=false,timer;
        setStandings([]);setLoading(true);setError('');
        const load=async()=>{
            if(!currentLeague) return;
            try {const rows=await api.getLeagueStandings(currentLeague.id);if(!cancelled){setStandings(rows);setError('');}}
            catch(e){if(!cancelled)setError(e.message);}
            finally{if(!cancelled){setLoading(false);timer=setTimeout(load,30000);}}
        };
        load();return()=>{cancelled=true;clearTimeout(timer);};
    },[currentLeague?.id,refreshTrigger]);

    return (
        <section id="scoreboard-view" className="tab-content">
            <div className="card">
                <h3>Group-stage standings</h3>
                <p className="hint">{standings.length>=4?'Top four qualify for semifinals.':'Top two qualify for the final.'} Ranked by league points, then net fantasy points. Playoff results do not alter this table.</p>
                {error && <p role="alert">{error}</p>}
                <div className="table-container">
                    <table className="w-full text-left">
                        <thead>
                            <tr>
                                <th>Pos</th>
                                <th>Team</th>
                                <th>P</th>
                                <th>W</th>
                                <th>L</th>
                                <th>D</th>
                                <th>Pts</th>
                                <th>Net Pts</th>
                            </tr>
                        </thead>
                        <tbody id="scoreboard-body">
                            {loading && (
                                <tr>
                                    <td colSpan="8" className="text-center">Loading...</td>
                                </tr>
                            )}
                            {!loading && standings.length === 0 && (
                                <tr>
                                    <td colSpan="8" className="text-center dim">No standings available</td>
                                </tr>
                            )}
                            {!loading && standings.map((team, index) => (
                                <tr key={team.user_id}>
                                    <td>{index + 1}</td>
                                    <td className="font-bold">{team.username}</td>
                                    <td>{team.played}</td>
                                    <td>{team.won}</td>
                                    <td>{team.lost}</td>
                                    <td>{team.drawn}</td>
                                    <td className="font-bold">{team.points}</td>
                                    <td className="text-sm dim">{(team.net_points || 0).toFixed(1)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </section>
    );
};

export default Scoreboard;
