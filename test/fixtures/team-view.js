if(new URLSearchParams(location.search).get('theme')==='light')document.documentElement.dataset.theme='light';
import { createHome } from '/home.js';
import { laneModel } from '/team-model.js';
const now=Date.now();let seq=0;
const mail=(from,type,subject,age=5,extra={})=>({id:'demo-'+(++seq),from,type,subject,at:now-age*60000,...extra});
const names=['Lead','Planner','Designer','Reviewer','Dev','QA','demo-arena Builder','demo-arena QA'];
const sessions=names.map((name,i)=>({id:'demo-'+name,bot:i<6?'sample-team-'+i:'demo-arena-'+i,botName:name,title:'Demo workflow',source:'claude-code',project:'demo',status:[1,2,4].includes(i)?'running':'ok',lastWrite:now-240000,start:now-3600000,end:now-240000,models:['claude-opus-5-5'],agents:[{id:'root'+i,name,depth:0,status:[1,2,4].includes(i)?'running':'ok',start:now-3600000,end:now-240000,calls:5,now:['Review scope','Writing team-view spec','Team view mockup','Review notes','Implementing Team view','Checking keyboard'][i]??'Review changes',nowStart:now-60000}],mail:[]}));
const S=sessions;
S[1].mail=[mail('Lead','handoff','Outline the new dashboard',52,{body:'One page for the weekly numbers: what shipped, what is waiting, who is blocked. Keep it to the cards we already have.'})];
S[0].mail=[mail('Planner','status','Re: Outline the new dashboard',30,{body:'Outline is in the spec folder: three sections, no new cards. Open questions are at the end.'}),mail('QA','status','#139 QA ok',14)]; // a status that closes the handoff (rule b)
S[2].mail=[mail('Planner','handoff','Draw the Team view',40),mail('Planner','question','Which label position?',22)];
S[1].mail.push(mail('Designer','reply','Re: Which label position?',18,{requestId:S[2].mail[1].id,body:'Inside the bar when it fits, to its left when it does not. Never over another label.'})); // a reply (rule a)
S[3].mail=[mail('Dev','handoff','Review PR #140',12)];
S[4].mail=[mail('Planner','handoff','Build the Team view',47,{body:'Swimlanes from the design rules: one row per bot, a bar per request, earlier hours by paging. Screenshots at three widths.'}),mail('Reviewer','question','Check focus order',6,{body:'Does Tab reach every bar before the pager, and does Esc keep focus where it was?'})];
S[5].mail=[mail('Reviewer','handoff','Test PR #139',35),mail('Dev','handoff','Review #164',250),mail('Former tester','status','Old sender record',20)];
S[3].mail.push(mail('QA','reply','Re: Test PR #139',15,{requestId:S[5].mail[0].id,body:'All green on dark and light; one flaky test filed separately.'}));
S[6].mail=[mail('demo-arena QA','question','Review the local release',25)];
S[7].mail=[mail('demo-arena Builder','status','The build is ready',8)];
if(new URLSearchParams(location.search).get('dense')==='1'){ // real-data density (~74 an hour): the density rules' scenario
for(const x of S)x.mail=[];const at=Object.fromEntries(names.map((n,i)=>[n,S[i]]));
let r=7;const rnd=()=>(r=r*16807%2147483647)/2147483647;const own=['Planner','Designer','Reviewer','Dev','QA'];
const put=(from,to,type,subject,age,extra)=>{const m=mail(from,type,subject,age,extra);at[to].mail.push(m);return m;};
for(let i=0;i<40;i++){const f=own[Math.floor(rnd()*5)];put(f,'Lead','status',`Progress note ${i+1}`,+(rnd()*58+1).toFixed(1));}
[33.2,32.6,32.1,31.4].forEach((a,i)=>put('Dev','Lead','status',`Build step ${i+1} done`,a)); // a burst of 4 within 2 min
for(let i=0;i<5;i++)put(own[Math.floor(rnd()*5)],'Lead','reply',`Re: note ${i+1}`,+(rnd()*58+1).toFixed(1)); // replies to no request
const REQ=[['Lead','Planner','handoff','Plan the release',56,41],['Planner','Dev','handoff','Build the export',49,22],['Dev','Reviewer','handoff','Review the export',21,14],
['Reviewer','QA','handoff','Run the release checks',12,null],['Reviewer','Designer','handoff','Polish the empty state',13,6],['Planner','Designer','question','Which icon size?',38,35],
['Dev','Designer','question','Density rules?',5,null],['QA','Dev','question','Is the flag on?',27,24],['demo-arena Builder','demo-arena QA','handoff','Check the build',44,30],
['demo-arena QA','demo-arena Builder','handoff','Fix the flaky test',18,9],['Lead','Reviewer','question','Ready for review?',52,50],['Lead','QA','handoff','Smoke test',58,46],['Planner','Reviewer','handoff','Review the plan',30,20],['Designer','Planner','question','Copy for the tooltip?',16,15]];
for(const [f,t,k,sub,age,close] of REQ){const q=put(f,t,k,sub,age);if(close!=null)put(t,f,'reply','Re: '+sub,close,{requestId:q.id});}
}
if(new URLSearchParams(location.search).get('superseded')==='1'){ // a follow-up replaces a request; an idle bot owes an answer
for(const x of S)x.mail=[];
S[2].mail=[mail('Reviewer','handoff','[demo] #12 Designer: polish the empty state',42),mail('Reviewer','handoff','[demo] #12 new head 3f1c2aa, test this one',38)];
S[3].mail=[mail('Designer','reply','Re: [demo] #12 new head 3f1c2aa, test this one',9,{requestId:S[2].mail[1].id})];
S[5].mail=[mail('Lead','handoff','[demo] #13 QA: release checks',14)]; // QA's agent is not running: "To answer"
}
if(new URLSearchParams(location.search).get('parallel')==='1'){ // a work whose third step goes to two bots at once: one trunk
for(const x of S)x.mail=[];
const a=mail('Lead','handoff','Sidebar plugin',40);S[4].mail=[a];
const b=mail('Dev','handoff','Review the sidebar',26,{via:a.id});S[3].mail=[b];S[4].mail.push(mail('Reviewer','reply','Re: Review the sidebar',16,{requestId:b.id}));
S[5].mail=[mail('Reviewer','handoff','Test the sidebar',15,{via:b.id})];S[2].mail=[mail('Reviewer','question','Check the sidebar spacing',14.8,{via:b.id})];
}
if(new URLSearchParams(location.search).get('real')==='1'){ // real-traffic shape (made up): bursts, broadcasts, mostly under a minute, idle stretches
for(const x of S)x.mail=[];const at=Object.fromEntries(names.map((n,i)=>[n,S[i]]));
const ask=(age,from,to,subject,took,type='handoff')=>[].concat(to).forEach((t,i)=>{const q=mail(from,type,subject,age-i*0.05);at[t].mail.push(q);if(took!=null)at[from].mail.push(mail(t,'reply','Re: '+subject,age-i*0.05-took,{requestId:q.id}));});
const team=['Planner','Designer','Reviewer','Dev','QA'];
ask(58.8,'Reviewer','Dev','[demo] #156 후속 2건',.4);ask(57,'Dev','Reviewer','Re: [demo] #156 후속 2건',.6);
ask(56.2,'Reviewer',['QA','Designer'],'리뷰: acme/demo#156',.5);ask(55.6,'Lead',team,'부하 기준 변경: 10 → 12',.3);
ask(54.4,'Lead',team,'부하 기준 다시 변경: 20',.3);ask(53.8,'Designer','Reviewer','Re: 리뷰: acme/demo#156',.2);
ask(53.6,'Planner','Dev','[demo] #156 문구 확인',.2);ask(53.5,'QA','Dev','[demo] #156 재현 순서',.2);ask(53.4,'Designer','Dev','[demo] #156 여백 확인',.2);ask(53.3,'Lead','Dev','[demo] #156 일정',.2);
ask(44.9,'Dev','Reviewer','[demo] #157 B안 구현',.5);ask(42.6,'Reviewer','QA','리뷰: acme/demo#157',4.6);ask(40.4,'Lead','Designer','[demo] 업데이트 창 버전 표시',1.2,'question');
ask(30.2,'Reviewer','Designer','[demo] #157 디자인 확인',6.5);ask(29.9,'Reviewer','QA','리뷰: acme/demo#157 재확인',3.4);
ask(23.6,'Designer','Dev','[demo] #157 blocking 1건',.8);ask(22.5,'Dev','Reviewer','Re: [demo] #157 blocking 1건',.4);
ask(14.8,'Dev','Reviewer','[demo] #157 새 head 6ce00d9',.3);ask(14,'Reviewer','QA','리뷰: acme/demo#157 재확인 2',2.1);ask(13.7,'Reviewer','Designer','[demo] #157 디자인 재확인',3);
ask(7.2,'Lead','Designer','[demo] B안 실데이터 개선');ask(5.9,'Lead','Dev','[demo] Team view B 후속');ask(2.7,'Planner','QA','[demo] 테스트 계획 확인',.2,'question');
}
window.fixture={fail:new URLSearchParams(location.search).get('fail')==='1',sessions,empty:false,calls:[],opened:[],windows:[],reply(){S[3].mail.push(mail('Dev','reply','Re: Check focus order',0,{requestId:S[4].mail[1].id}));}};
// earlier hours: the same made-up team, every message moved back by whole hours (an hour ago and before is "past")
const pastWindow=async({from,to})=>{window.fixture.windows.push({from,to});if(window.fixture.delay)await new Promise((r)=>setTimeout(r,window.fixture.delay));if(window.fixture.fail)throw new Error('made-up failure');const back=Math.round((now-to)/3600000)*3600000;
 const h=back/3600000;const re=(id)=>id&&`${id}-${h}h`; // each earlier hour its own messages (ids), as real hours have
 // plus the made-up messages that really fall in that hour (an ask open over an hour: its box is in the hour before)
 const shifted=sessions.map(s=>({...s,mail:[...s.mail.map(x=>({...x,at:x.at-back,id:re(x.id),...(x.requestId?{requestId:re(x.requestId)}:{}),...(x.via?{via:re(x.via)}:{})})),...(h>0?s.mail.filter(x=>x.at>=from&&x.at<=to):[])]}));
 // an earlier hour's copy of a request still open now was answered back then (3 min on): one open block per work, not one an hour
 const answered=new Set(sessions.flatMap(s=>s.mail.map(x=>x.requestId)));const by=Object.fromEntries(shifted.map(s=>[s.botName,s]));
 if(h>0)for(const s of sessions)for(const x of s.mail)if((x.type==='handoff'||x.type==='question')&&!answered.has(x.id)&&by[x.from])by[x.from].mail.push({id:re(x.id)+'r',from:s.botName,type:'reply',subject:'Re: '+x.subject,at:x.at-back+3*60000,requestId:re(x.id)});
 const m=laneModel(shifted,Date.now(),{from,to});return {lanes:{...m,rows:m.rows.map(({session,...r})=>({...r,sid:session.id}))},first:now-(Number(new URLSearchParams(location.search).get('hours'))||6)*3600000};}; // ?hours=12: a longer history to scroll
const home=createHome({focusBot:new URLSearchParams(location.search).get('bot'),fetchTeamWindow:pastWindow,onOpen:(...args)=>window.fixture.opened.push(args),fetchLive:async team=>{window.fixture.calls.push(team);const s=window.fixture.empty?[]:sessions;return {sessions:s.filter(s=>s.status==='running'),today:s.filter(s=>s.status!=='running').slice(0,2),...(team?{bots:s}:{})};},fetchSystem:async()=>({t:Date.now(),history:[],cpu:.12,cores:8,mem:{used:.32,total:16*2**30},load:[1.2,1.1,1.0]})});
document.querySelector('#fixture').append(home.el);home.start();window.home=home;
