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
  const index={list:()=>all,open(id){opened.push(id);return {summary:all.find(s=>s.id===id),spans:[],mail:[{id:`q-${id}`,from:'Bot0',type:'question',at:now-1000,subject:'Private subject'}]};}};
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
});
test('Work requests do not open bot logs beyond their existing eight sessions',async()=>{
  const {body,opened}=await requestTeam('');
  assert.equal(body.bots,undefined);
  assert.ok(!opened.includes('bot11') && !opened.includes('yesterday') && !opened.includes('ancient'));
});
test('Team bots follow strict redaction for paths, titles and mail subjects',async()=>{
  const {body}=await requestTeam('&team=1','strict');
  assert.ok(Array.isArray(body.bots));
  assert.ok(!JSON.stringify(body).includes('Private'));
  assert.ok(!JSON.stringify(body).includes('/private/demo'));
});
