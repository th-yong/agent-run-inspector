// Team presentation only: pairing and time-window rules belong to bot-calls.js.
import { callGraph, activityOf, showsRow } from './bot-calls.js';

const ORDER = ['lead', 'planner', 'designer', 'reviewer', 'dev', 'qa'];
const KIND_ORDER = ['handoff', 'question', 'reply', 'status'];
const VIEW_KEY = 'ari.home.flowView';
export function readTeamView(storage) {
  try { return (storage ?? globalThis.localStorage)?.getItem(VIEW_KEY) === 'team' ? 'team' : 'work'; } catch { return 'work'; }
}
export function saveTeamView(view, storage) {
  try { (storage ?? globalThis.localStorage)?.setItem(VIEW_KEY, view); } catch { /* storage is optional */ }
}
export function teamOf(s) {
  const words = (s.botName ?? s.bot ?? '').trim().split(/\s+/);
  return words.length > 1 ? words[0] : (s.bot ?? '').split('-').slice(0, 2).join('-');
}
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const roleOrder = (n) => { const i = ORDER.indexOf(n.name.toLowerCase().split(/\s+/).at(-1)); return i < 0 ? ORDER.length : i; };
const byRole = (a, b) => roleOrder(a) - roleOrder(b) || compare(a.name, b.name);

/** Coordinates depend on the complete roster, never on traffic or running state. */
export function teamLayout(roster) {
  const groups = new Map();
  for (const n of roster) { if (!groups.has(n.team)) groups.set(n.team, []); groups.get(n.team).push(n); }
  const sorted = [...groups].sort((a, b) => b[1].length - a[1].length || compare(a[0], b[0]));
  const nodes = []; const teams = [];
  const mainWidth = Math.max(660, sorted[0]?.[1].length > 8 ? Math.ceil(sorted[0][1].length / 2) * 188 + 32 : 0);
  let sideY = 0; let height = 560;
  sorted.forEach(([key, members], groupIndex) => {
    const x = groupIndex ? mainWidth + 28 : 0;
    const y = groupIndex ? sideY : 0;
    const list = [...members].sort(byRole);
    const grid = list.length > 8;
    const width = groupIndex ? Math.max(list.length < 3 ? 320 : 460, grid ? Math.ceil(list.length / 2) * 188 + 32 : 0) : mainWidth;
    const h = grid ? 244 : groupIndex && list.length < 3 ? 76 + list.length * 120 : 560;
    teams.push({ key, x, y, width, height: h, primary: groupIndex === 0 });
    list.forEach((n, i) => {
      let cx, cy;
      if (grid) { const cols = Math.ceil(list.length / 2); cx = 106 + i % cols * 188; cy = 82 + Math.floor(i / cols) * 96; }
      else if (groupIndex && list.length < 3) { cx = width / 2; cy = 86 + i * 120; }
      else {
        const a = -Math.PI / 2 + i * Math.PI * 2 / Math.max(6, list.length);
        cx = width / 2 + (width / 2 - 105) * Math.cos(a);
        cy = 284 + 205 * Math.sin(a);
      }
      nodes.push({ name: n.name, label: groupIndex ? n.name.replace(/^\S+\s+/, '') : n.name, team: key, x: Math.round(x + cx - 82), y: Math.round(y + cy - 27), w: 164, h: 54 });
    });
    if (groupIndex) sideY += h + 24;
    height = Math.max(height, y + h);
  });
  return { nodes, teams, width: teams.length > 1 ? Math.max(...teams.map(t => t.x + t.width)) : mainWidth, height };
}

/** One directed quadratic curve, clipped six pixels outside each node. */
export function teamRoute(a, b, labelT = .66) {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const dx = bc.x - ac.x, dy = bc.y - ac.y, len = Math.hypot(dx, dy) || 1;
  const control = { x: (ac.x + bc.x) / 2 - dy / len * 44, y: (ac.y + bc.y) / 2 + dx / len * 44 };
  const clip = (c, box) => {
    const vx = control.x - c.x, vy = control.y - c.y;
    const scale = Math.min((box.w / 2 + 6) / (Math.abs(vx) || 1e-9), (box.h / 2 + 6) / (Math.abs(vy) || 1e-9));
    return { x: c.x + vx * scale, y: c.y + vy * scale };
  };
  const start = clip(ac, a), end = clip(bc, b);
  const t = labelT, u = 1 - t;
  const label = { x: u*u*start.x + 2*u*t*control.x + t*t*end.x, y: u*u*start.y + 2*u*t*control.y + t*t*end.y };
  return { start, end, control, label, d: `M${start.x} ${start.y} Q${control.x} ${control.y} ${end.x} ${end.y}` };
}

export function teamModel(sessions, now = Date.now()) {
  const graph = callGraph(sessions);
  const roster = new Map();
  for (const s of sessions) {
    if (!s.bot || s.routine) continue;
    const name = s.botName ?? s.bot;
    const prior = roster.get(name);
    if (!prior || (s.lastWrite ?? 0) > (prior.session.lastWrite ?? 0) ||
      (s.lastWrite === prior.session.lastWrite && compare(s.id, prior.session.id) < 0)) roster.set(name, { name, team: teamOf(s), session: s });
  }
  const layout = teamLayout([...roster.values()]);
  const pairs = new Map(); const active = new Set(); const external = new Set();
  for (const m of graph.mail) {
    if (m.from === m.to) continue;
    const key = `${m.from}\u0000${m.to}`;
    if (!pairs.has(key)) pairs.set(key, { key, from: m.from, to: m.to, msgs: [] });
    pairs.get(key).msgs.push(m);
  }
  const edges = [];
  for (const p of pairs.values()) {
    const activity = activityOf(p.msgs, now);
    if (!showsRow(activity)) continue;
    for (const name of [p.from, p.to]) { if (roster.has(name)) active.add(name); else external.add(name); }
    if (!roster.has(p.from) || !roster.has(p.to)) continue;
    const relevant = [...activity.recent, ...activity.pending];
    const kind = KIND_ORDER.find(k => relevant.some(m => m.type === k)) ?? 'status';
    edges.push({ ...p, activity, kind, latest: Math.max(...relevant.map(m => m.at)) });
  }
  edges.sort((a, b) => compare(a.key, b.key));
  const nodes = layout.nodes.filter(n => active.has(n.name)).map(n => ({ ...roster.get(n.name), ...n }));
  return { ...graph, edges, nodes, layout, external: [...external].sort(compare) };
}
