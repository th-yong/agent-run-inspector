import { S } from './strings.js';
import { toSearch } from './state.js';
import { teamModel, teamRoute } from './team-model.js';
import { activityOf, botDot, ago, KINDS } from './bot-calls.js';
import { nowOf } from './mini.js';

const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(SVG, tag); for (const [k,v] of Object.entries(attrs)) n.setAttribute(k,String(v)); return n; };
const reduced = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const clock = (t) => new Date(t).toLocaleTimeString("en-GB", {hour:'2-digit',minute:'2-digit'});
const since = (t) => new Date(t).toLocaleString("en-US", {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});

export function teamState(s, now) {
  const running = s.status === 'running' && !s.waiting && (s.agents ?? []).some(a => a.status === 'running');
  const current = running ? nowOf(s.agents ?? []) : null;
  return { running, text: running ? current?.tool ?? current?.agent.task ?? S.home.thinking
    : `${S.home.idleBot} · ${S.home.active(ago(Math.max(0, now - (s.lastWrite ?? now))))}` };
}

export function createTeamNavigation(session, { canOpenWork = () => false, onWork, onOpen }) {
  if (!session?.id) return null;
  const inWork = canOpenWork(session.id);
  const nav = el(inWork ? 'button' : 'a', 'team-open-work', inWork ? S.team.openWork : S.team.openTimeline);
  nav.dataset.focus = inWork ? 'work' : 'timeline';
  if (inWork) { nav.type = 'button'; nav.addEventListener('click', () => onWork(session)); }
  else {
    nav.href = toSearch({ s: session.id, tab: 'timeline' });
    nav.addEventListener('click', e => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault(); onOpen(session.id);
    });
  }
  return nav;
}

export function createTeamView({ onWork, onOpen, canOpenWork = () => false }) {
  const root = el('div','team-view');
  const viewport = el('div','team-viewport');
  const stage = el('div','team-stage');
  const nodeLayer = el('div','team-nodes');
  const svg = svgEl('svg',{class:'team-edges'});
  const defs = svgEl('defs');
  for (const kind of KINDS) {
    const tip = svgEl('marker',{id:`team-tip-${kind}`,markerWidth:8,markerHeight:8,refX:6,refY:4,orient:'auto',markerUnits:'userSpaceOnUse',class:`k-${kind}`});
    tip.append(svgEl('path',{d:'M2 1 L6 4 L2 7',class:'bc-tip'}));
    const dot = svgEl('marker',{id:`team-dot-${kind}`,markerWidth:4,markerHeight:4,refX:2,refY:2,markerUnits:'userSpaceOnUse',class:`k-${kind}`});
    dot.append(svgEl('circle',{cx:2,cy:2,r:2,fill:'var(--k)'}));
    const ring = svgEl('marker',{id:`team-ring-${kind}`,markerWidth:8,markerHeight:8,refX:4,refY:4,markerUnits:'userSpaceOnUse',class:'k-question'});
    ring.append(svgEl('circle',{cx:4,cy:4,r:3,class:'bc-ring'}));
    defs.append(tip,dot,ring);
  }
  svg.append(defs);
  const labels = el('div','team-labels');
  const other = el('div','team-other');
  const empty = el('div','team-empty',S.team.empty);
  const panel = el('aside','team-panel'); panel.hidden=true; panel.setAttribute('aria-label',S.team.team);
  // Nodes precede SVG edges in keyboard order, independently of their visual stacking.
  stage.append(labels,nodeLayer,svg,other); viewport.append(stage); root.append(viewport,empty,panel);
  const legend = el('div','team-legend');
  for (const kind of KINDS) {
    const item = el('span',`k-${kind}`);
    const mark=svgEl('svg',{width:23,height:8,'aria-hidden':'true'});
    mark.append(svgEl('path',{d:'M1 4 H18',class:'bc-line'}),svgEl('path',{d:'M17 1 L21 4 L17 7',class:'bc-tip'}));
    item.append(mark,S.calls.kind[kind]); legend.append(item);
  }
  const pending=el('span',''); pending.append(el('i','bc-ring-i'),S.team.pending);
  legend.append(pending,el('span','team-window',S.team.lastHour));
  const nodes = new Map(), edges = new Map(), seen = new Set();
  let model=null, selected=null, opener=null, initialized=false;
  const timers = new Set();

  function close(restore=true) {
    if (!selected) return;
    const back=opener; selected=null; opener=null; panel.hidden=true;
    paintSelection();
    if (restore) (back?.isConnected ? back : nodes.values().next().value?.button)?.focus();
  }
  function paintSelection() {
    root.classList.toggle('team-selected',Boolean(selected));
    const edge=selected?.type==='edge' ? model?.edges.find(e=>e.key===selected.key) : null;
    const related=new Set(edge ? [edge.from,edge.to] : selected ? [selected.key] : []);
    if (selected?.type==='node') for(const e of model.edges) if(e.from===selected.key || e.to===selected.key) { related.add(e.from);related.add(e.to); }
    for(const [name,n] of nodes) {
      n.button.classList.toggle('related',related.has(name));
      n.button.classList.toggle('selected',selected?.type==='node' && selected.key===name);
      n.button.setAttribute('aria-expanded',String(selected?.type==='node' && selected.key===name));
    }
    for(const [key,e] of edges) {
      const data=model.edges.find(e=>e.key===key);
      e.g.classList.toggle('related',selected?.type==='edge' ? selected.key===key : data?.from===selected?.key || data?.to===selected?.key);
      e.g.setAttribute('aria-expanded',String(selected?.type==='edge' && selected.key===key));
    }
  }
  function open(type,key,from,keyboard) {
    selected={type,key}; opener=from; panel.hidden=false; paintPanel(); paintSelection();
    panel.querySelector('button')?.focus({ focusVisible: keyboard });
  }
  function section(title,mail,pending=false) {
    if (!mail.length) return [];
    const h=el('h3','team-section',title);
    const list=el('div','team-messages');
    for(const m of mail) {
      const row=el('button','team-message'); row.type='button'; row.dataset.focus=`mail:${m.id ?? `${m.from}:${m.to}:${m.at}`}`;
      const who=el('span','team-message-who'); who.append(el('span','team-message-kind',S.calls.kind[m.type]),' ',el('span','team-message-name',m.from),' → ',el('span','team-message-name',m.to));
      row.append(who,el('time','team-message-time',pending ? S.calls.waiting(ago(Date.now()-m.at)) : clock(m.at)),el('span','team-subject',m.subject ?? ''));
      row.addEventListener('click',()=>onOpen(m.sid)); list.append(row);
    }
    return [h,list];
  }
  function paintPanel() {
    if (!selected || !model) return;
    const now=Date.now();
    const n=selected.type==='node' ? model.nodes.find(n=>n.name===selected.key) : null;
    const e=selected.type==='edge' ? model.edges.find(e=>e.key===selected.key) : null;
    if (!n && !e) { close(panel.contains(document.activeElement)); return; }
    const focus=panel.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    const focusVisible=Boolean(focus && document.activeElement.matches(':focus-visible'));
    const closeButton=el('button','team-close','×'); closeButton.type='button';closeButton.dataset.focus='close';closeButton.setAttribute('aria-label',S.team.close);closeButton.addEventListener('click',()=>close());
    const hd=el('div','team-panel-head');
    const title=n ? n.name : `${e.from} → ${e.to}`;
    hd.append(botDot(n ? n.name : e.from),el('h2','',title),closeButton);
    panel.setAttribute('aria-label',title);
    const mail=n ? model.mail.filter(m=>m.from!==m.to && (m.from===n.name || m.to===n.name)) : e.msgs;
    const a=activityOf(mail,now);
    const content=[hd];
    if(n) content.push(el('div','team-panel-state',teamState(n.session,now).text));
    content.push(...section(S.calls.pendingH,a.pending,true));
    if(n) content.push(...section(S.team.received,a.lastHour.filter(m=>m.to===n.name)),...section(S.team.sent,a.lastHour.filter(m=>m.from===n.name)));
    else content.push(...section(S.calls.lastW,a.lastHour));
    if(a.total) content.push(el('div','team-total',S.calls.total(a.total,since(a.since))));
    if(n) {
      const nav=createTeamNavigation(n.session,{canOpenWork,onWork:s=>{close(false);onWork(s);},onOpen:id=>{close(false);onOpen(id);}});
      if(nav)content.push(nav);
    }
    panel.replaceChildren(...content);
    if(focus) ([...panel.querySelectorAll('[data-focus]')].find(n=>n.dataset.focus===focus) ?? closeButton).focus({focusVisible});
  }
  root.addEventListener('keydown',e=>{if(e.key==='Escape' && selected){e.preventDefault();e.stopPropagation();close();}});
  root.addEventListener('click',e=>{if(!e.target.closest('.team-node,.team-edge,.team-panel'))close();});

  function update(sessions,now=Date.now()) {
    model=teamModel(sessions,now);
    const has=model.nodes.length>0;
    viewport.hidden=!has;empty.hidden=has;legend.hidden=!has;
    if(!has) { if(selected)close(panel.contains(document.activeElement)); return; }
    const visibleTeams=new Set(model.nodes.map(n=>n.team));
    const boxes=model.layout.teams.filter(t=>visibleTeams.has(t.key));
    const width=Math.max(...boxes.map(t=>t.x+t.width)), height=Math.max(...boxes.map(t=>t.y+t.height));
    stage.style.width=`${width}px`;stage.style.height=`${height+42}px`;
    svg.setAttribute('width',width);svg.setAttribute('height',height);
    labels.replaceChildren(...boxes.map(t=>{const label=el('span',`team-label${t.primary?'':' secondary'}`,t.key);label.style.left=`${t.x+16}px`;label.style.top=`${t.y+8}px`;return label;}));
    const keep=new Set();
    for(const n of model.nodes) {
      keep.add(n.name); let card=nodes.get(n.name);
      if(!card) {
        const button=el('button','team-node');button.type='button';button.dataset.name=n.name;
        const name=el('span','team-node-name');name.append(botDot(n.name),el('span','',n.label));
        const state=el('span','team-node-state');button.append(name,state);
        button.addEventListener('click',e=>open('node',n.name,button,e.detail===0));
        card={button,state,name};nodes.set(n.name,card);nodeLayer.append(button);
      }
      const state=teamState(n.session,now);
      card.button.style.left=`${n.x}px`;card.button.style.top=`${n.y}px`;
      card.button.classList.toggle('running',state.running);
      card.button.setAttribute('aria-label',S.team.nodeLabel(n.name,state.text));
      card.name.lastElementChild.textContent=n.label;card.button.title=S.team.nodeLabel(n.name,state.text);
      card.state.textContent=state.running ? state.text : state.text.replace(' · active ', ' · ');card.state.title=state.text;
    }
    for(const [key,n] of nodes) if(!keep.has(key)){n.button.remove();nodes.delete(key);}
    // Only reorder on roster changes; moving a focused button during a poll would drop keyboard focus.
    const ordered=model.nodes.map(n=>nodes.get(n.name).button);
    if(ordered.some((n,i)=>nodeLayer.children[i]!==n)) { const focused=document.activeElement;nodeLayer.replaceChildren(...ordered);if(ordered.includes(focused))focused.focus(); }
    const labelBoxes=[];
    const keepEdges=new Set();const at=new Map(model.nodes.map(n=>[n.name,n]));
    for(const e of model.edges) {
      keepEdges.add(e.key);let edge=edges.get(e.key);
      if(!edge) {
        const g=svgEl('g',{class:'team-edge',tabindex:0,role:'button'});
        const hit=svgEl('path',{class:'team-edge-hit'}),line=svgEl('path',{class:'bc-line'}),label=svgEl('text',{class:'team-edge-label'});
        g.append(hit,line,label);svg.append(g);edge={g,hit,line,label};edges.set(e.key,edge);
        g.addEventListener('click',ev=>open('edge',e.key,g,ev.detail===0));
        g.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();open('edge',e.key,g,true);}});
      }
      const route=teamRoute(at.get(e.from),at.get(e.to));
      const recent=e.activity.recent.length,pending=e.activity.pending.length,only=!recent;
      edge.g.setAttribute('class',`team-edge k-${e.kind}${only?' pending-only':now-e.latest<120e3?' fresh':''}`);
      const counts=KINDS.map(k=>[k,e.activity.recent.filter(m=>m.type===k).length]).filter(([,n])=>n).map(([k,n])=>`${S.calls.kind[k]} ${n}`).join(', ');
      edge.g.setAttribute('aria-label',S.team.edgeLabel(e.from,e.to,counts,pending));
      for(const p of [edge.hit,edge.line])p.setAttribute('d',route.d);
      edge.line.style.setProperty('--team-edge-width',recent>=3?'2.4':'1.5');
      edge.line.setAttribute('marker-start',`url(#team-dot-${e.kind})`);edge.line.setAttribute('marker-end',`url(#team-${only?'ring':'tip'}-${e.kind})`);
      edge.label.setAttribute('x',route.label.x);edge.label.setAttribute('y',route.label.y+4);
      edge.label.textContent=only?'':`×${recent}${pending?` ○${pending}`:''}`;
      if (!only) {
        let box=edge.label.getBBox();
        if(labelBoxes.some(b=>box.x < b.x+b.width+4 && box.x+box.width+4 > b.x && box.y < b.y+b.height+4 && box.y+box.height+4 > b.y)) {
          const alternate=teamRoute(at.get(e.from),at.get(e.to),.33).label;
          edge.label.setAttribute('x',alternate.x);edge.label.setAttribute('y',alternate.y+4);box=edge.label.getBBox();
        }
        labelBoxes.push(box);
      }
      const fresh=e.activity.recent.some(m=>now-m.at<120e3 && !seen.has(m.id ?? `${m.from}:${m.to}:${m.at}`));
      if(initialized && fresh && !reduced()) {
        const dot=svgEl('circle',{r:1.75,fill:'var(--k)',class:'team-travel','aria-hidden':'true'});
        const motion=svgEl('animateMotion',{dur:'900ms',path:route.d,begin:'indefinite',calcMode:'spline',keyTimes:'0;1',keySplines:'.42 0 .58 1',fill:'freeze'});
        dot.append(motion);edge.g.append(dot);motion.beginElement?.();
        const timer=setTimeout(()=>{dot.remove();timers.delete(timer);},950);timers.add(timer);
      }
    }
    for(const [key,e] of edges)if(!keepEdges.has(key)){e.g.remove();edges.delete(key);}
    seen.clear();for(const m of model.mail)seen.add(m.id ?? `${m.from}:${m.to}:${m.at}`);initialized=true;
    other.style.top=`${height}px`;other.replaceChildren();other.hidden=!model.external.length;
    if(model.external.length)other.append(el('span','',S.team.other),...model.external.map(name=>el('span','team-external',name)));
    paintPanel();paintSelection();
  }
  return {el:root,legend,update,close,destroy(){for(const t of timers)clearTimeout(t);root.remove();legend.remove();}};
}
