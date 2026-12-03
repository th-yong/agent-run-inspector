// textChunks: a session file read piece by piece (src/index/summary.js) parses exactly like the whole text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { textChunks } from '../src/index/summary.js';
import { buildSessionTree } from '../src/adapters/claude-code/agents.js';

const storeOf = (files) => ({ readRange: (id, at, n) => files[id].subarray(at, at + n) });

test('textChunks: pieces end at line ends, join to the whole text, keep multi-byte characters and over-long lines', () => {
  const text = '{"a":"한글 ✓"}\n{"b":1}\n' + `{"long":"${'x'.repeat(40)}"}\n` + '{"c":"끝"}'; // no line end at the end
  const buf = Buffer.from(text);
  for (const piece of [1, 3, 7, 16, 1000]) {
    const parts = [...textChunks(storeOf({ f: buf }), 'f', buf.length, piece)];
    assert.equal(parts.join(''), text, `piece ${piece}`);
    for (const p of parts.slice(0, -1)) assert.ok(p.endsWith('\n'), `piece ${piece}: ${JSON.stringify(p)}`);
  }
  assert.deepEqual([...textChunks(storeOf({ f: Buffer.alloc(0) }), 'f', 0)], []);
});

test('buildSessionTree: the same tree from pieces as from whole texts', () => {
  const dir = fileURLToPath(new URL('./fixtures/claude-code/projects/-synthetic-demo-app/', import.meta.url));
  const sid = '00000000-0000-4000-8000-0000000000a1';
  const subs = readdirSync(`${dir}${sid}/subagents/`).filter((f) => f.endsWith('.jsonl')).sort();
  const files = { main: readFileSync(`${dir}${sid}.jsonl`), ...Object.fromEntries(subs.map((f) => [f, readFileSync(`${dir}${sid}/subagents/${f}`)])) };
  const store = storeOf(files);
  const tree = (whole) => buildSessionTree({
    main: whole ? { fileId: sid, text: files.main.toString() } : { fileId: sid, chunks: textChunks(store, 'main', files.main.length, 500) },
    subagents: subs.map((f, i) => ({
      fileId: `${sid}-sub${i}`, agentId: f.slice('agent-'.length, -'.jsonl'.length), aliases: [],
      meta: JSON.parse(readFileSync(`${dir}${sid}/subagents/${f.replace(/\.jsonl$/, '.meta.json')}`, 'utf8')),
      ...(whole ? { text: files[f].toString() } : { chunks: textChunks(store, f, files[f].length, 500) }),
    })),
    now: Date.parse('2026-06-01T00:00:00Z'),
  });
  assert.deepEqual(tree(false), tree(true));
});
