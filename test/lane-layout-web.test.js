// The plugin passes the shared lane-layout.js its own window, font, box and drift sizes; the Team view's own calls
// must give what they gave before. web-main.json was recorded from main's web/lane-layout.js (v0.29.1, e3a6ee8) with
// the Team view's arguments over made-up busy hours; it is never regenerated from the working copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { barLayout, foldX } from '../web/lane-layout.js';

const M = 60e3; const H = 60 * M; const END = Date.UTC(2026, 11, 8, 9);
const WEB = { cw: 6.4, maxW: 170, drift: 60, minW: Math.ceil(18 + 4 * 6.4), keep: true }; // web/team-view.js
const NARROW = { ...WEB, maxW: 96, drift: 30 };
const BOTS = ['Lead', 'Planner', 'Designer', 'Dev', 'Reviewer', 'QA'];
const NAMES = ['Sidebar plugin', '리뷰 #156', 'Release checklist', '? Which width', '배포 확인 요청', 'Fix the empty state of the sidebar panel'];

/** A made-up hour: bursts with idle gaps between, a broadcast, open work at now; `seed` picks it. */
export function hour(seed) {
  let s = seed; const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const qs = [];
  for (let i = 0; i < 40; i++) {
    const burst = Math.floor(rnd() * 4); const at = END - H + (burst * 15 + rnd() * 6) * M;
    const from = BOTS[Math.floor(rnd() * 6)]; let to = BOTS[Math.floor(rnd() * 6)]; if (to === from) to = 'QA';
    const open = rnd() < 0.15; const took = rnd() * 9 * M;
    qs.push({ id: `q${i}`, from, to, kind: rnd() < 0.3 ? 'question' : 'handoff', at, end: open ? null : Math.min(END, at + took),
      label: NAMES[Math.floor(rnd() * NAMES.length)], tail: took >= M && !open ? ` · ${Math.round(took / M)}m` : '', ...(i % 7 === 0 ? { mark: '②' } : {}) });
  }
  return qs;
}

export function layouts() {
  const out = {};
  for (const seed of [1, 2, 3, 4]) for (const [name, o, w] of [['web', WEB, 1100], ['narrow', NARROW, 420]]) {
    const qs = hour(seed); const L = 4; const R = w - 10;
    const fx = foldX(qs.flatMap((q) => [q.at, q.end ?? q.at]), { from: END - H, to: END, left: L, right: R });
    out[`${seed}:${name}`] = { folds: fx.folds, ...barLayout(qs, { x: fx.x, left: L, right: R, ...o }) };
  }
  return JSON.parse(JSON.stringify(out));
}

test("the Team view's bars are main's (v0.29.1): the plugin's sizes are arguments only", () => {
  assert.deepEqual(layouts(), JSON.parse(readFileSync(new URL('./fixtures/lane-layout-web-main.json', import.meta.url), 'utf8')));
});
