import React from 'react';
const pages = {
 dashboard: ['Your squad', 'Join a league to draft your 15 players and choose a starting XI.'],
 trade: ['Trades', 'Player trades become available once you have a league and a squad.'],
 fixtures: ['Gameweeks', 'Your head-to-head fixtures and playoff bracket will appear here.'],
 scoreboard: ['Standings', 'Your league table will appear here when you join a league.'],
 commissioner: ['Commissioner', 'Create a league to manage its draft and season.'],
};
export default function LeagueGate({tab, league, onJoin, children}) {
 const page=pages[tab];
 if (league || !page) return children;
 return <section className="view empty-league"><h2>{page[0]}</h2><p>{page[1]}</p><button className="btn btn-secondary" onClick={onJoin}>Join or create a league</button></section>;
}
