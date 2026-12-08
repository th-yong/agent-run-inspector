import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('app.css braces are balanced', () => {
  assert.equal((css.match(/{/g) ?? []).length, (css.match(/}/g) ?? []).length);
});

test('every @media / @keyframes / @container block starts at the top level (a missing } would nest the rest)', () => {
  let depth = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') depth--;
    else if (css[i] === '@' && /^@(media|keyframes|container)/.test(css.slice(i, i + 12))) assert.equal(depth, 0, `nested at: ${css.slice(i, i + 50)}`);
  }
});

test('the Team story\'s steps and docked card stay one unit on a wide screen (content width capped)', () => {
  assert.match(css, /\.tl-s-wrap \{[^}]*max-width: 960px/);
});

test('Team bars: an opaque backing under every bar (web and plugin), kept opaque when the bar is dimmed, so a connector passes behind', () => {
  const plugin = readFileSync(new URL('../plugin/src/panel.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.tl-svg \.tl-bar rect\.tl-back \{ fill: var\(--panel\)/);
  assert.match(plugin, /\.svg \.bar rect\.back \{ fill: var\(--bg\)/);
  assert.match(css, /\.picking \.tl-bar:not\(\.in\) > :not\(\.tl-back\) \{ opacity/);
  assert.match(plugin, /\.picking \.bar:not\(\.in\) > :not\(\.back\) \{ opacity/);
  assert.doesNotMatch(css, /tl-wt-back/, '"waiting on …": a halo, no box (Designer, continuous scroll)');
  // the plugin's "waiting on …": a --bg stroke behind its letters (halo), no box over the folded bands
  assert.doesNotMatch(plugin, /wt-back/);
  assert.match(readFileSync(new URL('../plugin/src/panel.ts', import.meta.url), 'utf8'), /class: 'wt halo'/);
  assert.doesNotMatch(css + plugin, /\.picking \.(tl-)?bar:not\(\.in\) \{ opacity/, 'a dimmed group would make its backing see-through');
});

test('Team connectors pass behind an open bar\'s words left of it and behind a dimmed "+N" (web and plugin)', () => {
  const plugin = readFileSync(new URL('../plugin/src/panel.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.tl-left-back \{ fill: var\(--panel\)/);
  assert.match(plugin, /\.svg \.left-back \{ fill: var\(--bg\)/);
  assert.doesNotMatch(css + plugin, /\.picking \.(tl-)?crowd:not\(\.in\) \{ opacity/, 'a dimmed "+N" group would make its box see-through');
  for (const [src, view] of [['../web/team-view.js', 'tl-left-back'], ['../plugin/src/panel.ts', 'left-back']]) {
    const js = readFileSync(new URL(src, import.meta.url), 'utf8');
    assert.ok(js.indexOf(`class: '${view}'`) > 0 && js.indexOf(`class: '${view}'`) < js.indexOf("at(gLeft, `${k}:L`, 'text'"), `${src}: the backing is drawn before the words`);
  }
});
