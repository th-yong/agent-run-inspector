import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamOf, teamModel, teamLayout, teamRoute, readTeamView, saveTeamView } from '../web/team-model.js';
import { W_MS, PENDING_MS } from '../web/bot-calls.js';
import { teamState } from '../web/team-view.js';

const now = 200_000_000;
const bot = (name, mail = [], extra = {}) => ({ id: name, bot: `acme-team-${name.toLowerCase()}`, botName: name, lastWrite: now, status: 'ok', mail, ...extra });
const mail = (id, from, type = 'status', at = now - 1000, extra = {}) => ({ id, from, type, at, subject: id, ...extra });

test('team key follows display-name first word, otherwise two folder pieces', () => {
  assert.equal(teamOf(bot('Lead')), 'acme-team');
  assert.equal(teamOf(bot('demo-arena Builder')), 'demo-arena');
  assert.equal(teamOf(bot('QA', [], { bot: 'solo' })), 'solo');
  assert.equal(teamOf(bot('  demo-arena   QA  ')), 'demo-arena');
});

test('paired replies count in the return direction and clear pending, with the existing time window', () => {
  const sessions = [bot('Lead', [mail('answer', 'Dev', 'reply', now - 100, { requestId: 'q' })]),
    bot('Dev', [mail('q', 'Lead', 'question'), mail('old', 'Lead', 'status', now - W_MS - 1)])];
  const m = teamModel(sessions, now);
  assert.equal(m.edges.length, 2);
  const forward = m.edges.find(e => e.from === 'Lead');
  assert.equal(forward.activity.recent.length, 1);
  assert.equal(forward.activity.pending.length, 0);
  assert.equal(m.edges.find(e => e.from === 'Dev').kind, 'reply');
  assert.equal(m.nodes.length, 2);
});

test('pending-only requests remain until 24h, status is never pending, replies remove old requests', () => {
  const old = now - W_MS - 2;
  const sessions = [bot('Lead'), bot('QA', [mail('q', 'Lead', 'question', old), mail('s', 'Lead', 'status', old)])];
  assert.equal(teamModel(sessions, now).edges[0].activity.pending.length, 1);
  assert.equal(teamModel(sessions, now).edges[0].activity.recent.length, 0);
  assert.equal(teamModel(sessions, old + PENDING_MS + 1).nodes.length, 0);
  sessions[0].mail.push(mail('reply', 'QA', 'reply', old + 1, {requestId:'q'}));
  assert.equal(teamModel(sessions, now).edges.length, 0);
});

test('unknown senders are external pills without edges; inactive running bots stay hidden', () => {
  const m = teamModel([bot('QA', [mail('legacy', 'Old name')]), bot('Dev', [], {status:'running'})], now);
  assert.deepEqual(m.external, ['Old name']);
  assert.deepEqual(m.nodes.map(n => n.name), ['QA']);
  assert.deepEqual(m.edges, []);
});

test('dominant kind is handoff > question > reply > status among active messages', () => {
  const s = [bot('Lead'), bot('QA', [mail('1','Lead'), mail('2','Lead','reply'), mail('old','Lead','handoff',now-PENDING_MS-1)])];
  assert.equal(teamModel(s,now).edges[0].kind,'reply');
  s[1].mail.push(mail('3','Lead','question'));
  assert.equal(teamModel(s,now).edges[0].kind,'question');
  s[1].mail.push(mail('4','Lead','handoff'));
  assert.equal(teamModel(s,now).edges[0].kind,'handoff');
});

test('largest complete roster stays left; role order and positions survive activity changes and input reorder', () => {
  const names = ['QA','Dev','Reviewer','Designer','Planner','Lead'];
  const s = names.map(n=>bot(n,[mail(n, n==='Lead'?'Dev':'Lead')]));
  s.push(bot('demo-arena Builder',[mail('ext','Lead')]));
  const first = teamModel(s,now);
  assert.deepEqual(first.layout.nodes.slice(0,6).map(n=>n.name), ['Lead','Planner','Designer','Reviewer','Dev','QA']);
  assert.equal(first.layout.teams[0].key,'acme-team');
  const next = teamModel([...s].reverse().map(b=>b.botName==='QA'?{...b,mail:[]}:b),now+W_MS+1);
  assert.deepEqual(next.layout, first.layout);
  assert.equal(next.nodes.length,0);
  const lead = first.nodes.find(n=>n.name==='Lead');
  assert.equal(lead.w,164); assert.equal(lead.h,54);
});

test('more than eight teammates use a stable two-row grid with no overlapping boxes', () => {
  const roster = Array.from({length:12},(_,i)=>({name:`Member${i}`,team:'acme-team'}));
  const l = teamLayout(roster);
  assert.equal(new Set(l.nodes.map(n=>n.y)).size,2);
  for(const a of l.nodes) for(const b of l.nodes) if(a!==b)
    assert.ok(a.x+a.w<=b.x || b.x+b.w<=a.x || a.y+a.h<=b.y || b.y+b.h<=a.y);
});

test('secondary team labels drop their team prefix and two-node teams have at least 120px centre spacing', () => {
  const s = ['Lead', 'Dev', 'QA'].map(n => bot(n, [mail(n, n === 'Lead' ? 'Dev' : 'Lead')]));
  s.push(bot('demo-arena Builder', [mail('other', 'Lead')]), bot('demo-arena QA', [mail('other2', 'Lead')]));
  const m = teamModel(s, now);
  assert.equal(m.nodes.find(n => n.name === 'demo-arena Builder').label, 'Builder');
  assert.equal(m.nodes.find(n => n.name === 'demo-arena QA').label, 'QA');
  assert.equal(m.nodes.find(n => n.name === 'Lead').label, 'Lead');
  const side = m.nodes.filter(n => n.team === 'demo-arena');
  assert.ok(Math.abs(side[0].y - side[1].y) >= 120);
});

test('routes trim endpoints outside node rectangles and separate opposite directions', () => {
  const a={x:0,y:0,w:164,h:54}, b={x:300,y:200,w:164,h:54};
  const ab=teamRoute(a,b), ba=teamRoute(b,a);
  assert.notEqual(ab.d,ba.d);
  assert.ok(ab.start.x > a.x+a.w || ab.start.y > a.y+a.h);
  assert.ok(ab.end.x < b.x || ab.end.y < b.y);
  assert.ok(ab.label.x>ab.start.x && ab.label.x<ab.end.x);
  assert.match(ab.d,/Q/);
});

test('view preference survives storage and fails safely to Work', () => {
  let value; const storage={getItem:()=>value,setItem:(_,v)=>{value=v;}};
  assert.equal(readTeamView(storage),'work');
  saveTeamView('team',storage); assert.equal(readTeamView(storage),'team');
  value='corrupt'; assert.equal(readTeamView(storage),'work');
  const denied={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
  assert.equal(readTeamView(denied),'work'); assert.doesNotThrow(()=>saveTeamView('team',denied));
});

test('Team state does not revive stale running agents after a turn ended or while waiting on work items', () => {
  const s=bot('Dev',[],{status:'running',agents:[{name:'root',depth:0,status:'running',now:'Read',nowStart:now-1000}]});
  assert.deepEqual(teamState(s,now),{running:true,text:'Read'});
  assert.equal(teamState({...s,status:'ok'},now).running,false);
  assert.equal(teamState({...s,waiting:1},now).running,false);
  assert.match(teamState({...s,status:'ok',lastWrite:now-240000},now).text,/Idle · active 4m ago/);
});
