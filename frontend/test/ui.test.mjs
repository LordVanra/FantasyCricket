import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

test('player pool, league onboarding and commissioner controls render without a browser',async()=>{
 const server=await createServer({server:{middlewareMode:true},appType:'custom'});
 try {
  const {NotifyProvider}=await server.ssrLoadModule('/src/hooks/useNotify.jsx');
  const render=(Component,props)=>renderToStaticMarkup(React.createElement(NotifyProvider,null,React.createElement(Component,props)));
  const {default:Draft}=await server.ssrLoadModule('/src/components/DraftPanel.jsx');
  const draft=render(Draft,{draftState:{format:'snake',is_active:true,current_pick:3,turn_order:['a','b','c'],picks:[]},countdown:30,currentUser:{id:'c'},usersList:[{id:'a',username:'Alice'},{id:'b',username:'Bob'},{id:'c',username:'Carol'}]});
  assert.match(draft,/Snake draft/); assert.match(draft,/Round 2 of 15/);
  assert.match(draft,/Waiting for Carol/);
  assert.match(draft,/draft-order-chip active current-user/);
  const {default:Gate}=await server.ssrLoadModule('/src/components/LeagueGate.jsx');
  for(const [tab,title] of [['dashboard','Your squad'],['trade','Trades'],['fixtures','Gameweeks'],['scoreboard','Standings']]) {
   const html=render(Gate,{tab,league:null,children:React.createElement('p',null,'Protected content')});
   assert.match(html,new RegExp(title)); assert.match(html,/Join or create a league/); assert.doesNotMatch(html,/Protected content/);
  }
  assert.match(render(Gate,{tab:'account',league:null,children:React.createElement('p',null,'Account settings')}),/Account settings/);
  assert.match(render(Gate,{tab:'league',league:null,children:React.createElement('p',null,'League forms')}),/League forms/);
  assert.match(render(Gate,{tab:'dashboard',league:{id:'l'},children:React.createElement('p',null,'Squad content')}),/Squad content/);
  const {default:Pool}=await server.ssrLoadModule('/src/components/PlayerList.jsx');
  const pool=render(Pool,{players:[{name:'Available batter',team:'A',playerType:'batsman',batting:[],bowling:[],fielding:[],matches:[]}],draftedPlayers:[],mySquad:[],currentUser:{id:'a'},draftState:{is_active:false,current_pick:30,picks:[]},isDraftActive:false});
  assert.match(pool,/Player pool/);assert.match(pool,/Add player/);assert.match(pool,/Available players only/);
  const {default:Leagues}=await server.ssrLoadModule('/src/components/LeagueView.jsx');
  const leagues=render(Leagues,{currentUser:{id:'a'},currentLeague:null});
  assert.match(leagues,/Join a League/);assert.doesNotMatch(leagues,/Available Leagues/);
  const {default:Commissioner}=await server.ssrLoadModule('/src/components/CommissionerPanel.jsx');
  assert.match(render(Commissioner,{isCommissioner:true,currentLeague:{id:'l'},currentUser:{id:'a'}}),/Season schedule/);
  const {default:Fixtures}=await server.ssrLoadModule('/src/components/Fixtures.jsx');
  assert.doesNotMatch(render(Fixtures,{currentLeague:{id:'l'},currentUser:{id:'a'},usersList:[],isCommissioner:false}),/Locked XI|First IPL team round|Number of gameweeks/);
 } finally {await server.close();}
});
