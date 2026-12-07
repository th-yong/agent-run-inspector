import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiHandler } from '../src/server/api.js';
import { createRedactor } from '../src/model/redact.js';

async function requestTeam(query, mode='off') {
  const now=Date.now();
  const all=Array.from({length:12},(_,i)=>({id:`bot${i}`,bot:`demo-team-${i}`,botName:`Bot${i}`,status:'ok',lastWrite:now,cwd:'/private/demo',title:'Private title'}));
  all.push({...all[0],id:'older',lastWrite:now-100000});
  all.push({id:'ancient',bot:'demo-team-idle',botName:'Idle',status:'ok',lastWrite:now-3*86400e3});
  all.push({id:'yesterday',bot:'demo-team-night',botName:'Night',status:'ok',lastWrite:now-23*3600e3});
  const opened=[];
  const index={list:()=>all,open(id){opened.push(id);return {summary:all.find(s=>s.id===id),spans:[],mail:[{id:`q-${id}`,from:'Bot0',type:'question',at:now-1000,subject:'Private subject',body:'Card text'}]};}};
  const handler=createApiHandler({index,redactor:createRedactor({mode})});
  let body;
  const res={writeHead(){},end(text){body=JSON.parse(text);},setHeader(){}};
  await handler({url:`/api/live?today=1${query}`,method:'GET'},res);
  return {body,opened};
}

test('Team opt-in supplies the bot roster beyond Work cap, including yesterday and without reopening ancient logs',async()=>{
  const {body,opened}=await requestTeam('&team=1');
  assert.equal(body.today.length,8);
  assert.equal(body.bots.length,14);
  assert.equal(body.bots.find(b=>b.id==='yesterday').mail.length,1);
  assert.ok(!opened.includes('ancient'));
  assert.ok(!body.bots.some(b=>b.id==='older'));
  assert.equal(body.bots.find(b=>b.id==='ancient').mail,undefined);
  assert.equal(body.today[0].mail[0].body,'Card text','the Team cards read it');
});
test('Work requests do not open bot logs beyond their existing eight sessions',async()=>{
  const {body,opened}=await requestTeam('');
  assert.equal(body.bots,undefined);
  assert.ok(body.today[0].mail.length && !JSON.stringify(body).includes('Card text'),'Work polls carry no message bodies');
  assert.ok(!opened.includes('bot11') && !opened.includes('yesterday') && !opened.includes('ancient'));
});
test('Team bots follow strict redaction for paths, titles and mail subjects',async()=>{
  const {body}=await requestTeam('&team=1','strict');
  assert.ok(Array.isArray(body.bots));
  assert.ok(!JSON.stringify(body).includes('Private'));
  assert.ok(!JSON.stringify(body).includes('/private/demo'));
});

test('Team polls fit the 32-session LRU alongside live, today and reply lookups without reparsing unchanged sessions', async () => {
  for (const running of [0, 16, 21]) {
    const now = Date.now();
    const all = [
      ...Array.from({ length: running }, (_, i) => ({ id: `run${i}`, status: 'running', lastWrite: now })),
      ...Array.from({ length: 8 }, (_, i) => ({ id: `past${i}`, bot: `past-${i}`, botName: `Past${i}`, status: 'ok', lastWrite: now })),
      ...Array.from({ length: 2 }, (_, i) => ({ id: `caller${i}`, bot: `caller-${i}`, botName: `Caller${i}`, status: 'ok', lastWrite: now - 120000 })),
      ...Array.from({ length: 50 }, (_, i) => ({ id: `extra${i}`, bot: `extra-${i}`, botName: `Extra${i}`, status: 'ok', lastWrite: now - 180000 })),
    ];
    const cache = new Map(); const parses = []; const opened = new Set();
    let reverse = false;
    const index = { list: () => reverse ? [...all].reverse() : all, open(id) {
      opened.add(id);
      if (cache.has(id)) { const value = cache.get(id); cache.delete(id); cache.set(id, value); return value; }
      parses.push(id);
      const summary = all.find(s => s.id === id);
      const value = { summary, spans: [], mail: id.startsWith('past') ? [{ id: `q-${id}`, from: `Caller${Number(id.slice(4)) % 2}`, type: 'question', at: now - 600000, subject: 'Question' }] : [] };
      cache.set(id, value);
      while (cache.size > 32) cache.delete(cache.keys().next().value);
      return value;
    } };
    const handler = createApiHandler({ index });
    let body;
    const res = { writeHead() {}, setHeader() {}, end(text) { body = JSON.parse(text); } };
    const poll = () => handler({ url: '/api/live?today=1&team=1', method: 'GET' }, res);
    await poll();
    assert.ok(opened.size <= 32, `${running} running: opened ${opened.size} sessions`);
    assert.ok([...opened].filter(id => id.startsWith('extra')).length <= 8, 'Team has a fixed extra-open cap too');
    assert.equal(body.bots.length, 60, 'metadata roster remains complete for stable positions');
    const firstParses = parses.length;
    reverse = true;
    await poll();
    assert.equal(parses.length, firstParses, 'an unchanged second poll reuses the same sessions despite listing order');
  }
});
