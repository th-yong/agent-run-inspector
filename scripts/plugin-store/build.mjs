// node build.mjs <plugin/src> <out>: the panel as plain JS, with a stub `orca` on fake data (plugin/src/fake.ts)
import { stripTypeScriptTypes } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync } from 'node:fs'
const [src, out] = process.argv.slice(2); mkdirSync(out, { recursive: true })
for (const f of readdirSync(src)) {
  if (f.endsWith('.test.ts') || f.endsWith('.d.ts')) continue
  if (f.endsWith('.ts')) {
    let js = stripTypeScriptTypes(readFileSync(`${src}/${f}`, 'utf8'))
    js = js.replace(/from '(\.\/[\w-]+)'/g, "from '$1.js'").replace(/import '(\.\/[\w-]+)'/g, "import '$1.js'")
    writeFileSync(`${out}/${f.replace(/\.ts$/, '.js')}`, js)
  } else if (/\.(js|css)$/.test(f)) copyFileSync(`${src}/${f}`, `${out}/${f}`)
}
writeFileSync(`${out}/stub.js`, `const N0 = Date.now(), OFF = new Date(N0).setHours(17, 20, 0, 0) - N0; Date.now = ((n) => () => n() + OFF)(Date.now) // a fixed clock: 17:20 today
const { fakeBusy, fakeLanes, fakeSystem, fakeTeam } = await import('./fake.js')
const M = 60_000, Q = new URLSearchParams(location.search), T0 = Date.now()
const sys = () => { const s = fakeSystem(Date.now(), Q.has('hot') || Q.has('big')), k = Q.has('big') ? 5.5 : 1; return { ...s, load: s.load.map((v) => v * k), history: s.history.map((h) => ({ ...h, load: h.load * k })) } }
const team = () => { const now = Date.now(), t = fakeTeam(now); return { ...t, counts: { ...t.counts, pending: 2 }, lanes: fakeBusy(now) } } // pending = the 2 open asks the shot lists
globalThis.orca = { shell: { openExternal() {} }, plugin: { on() {}, request: async (m, a) => {
  await new Promise((r) => setTimeout(r, 30))
  if (m === 'team.get') return Q.has('missing') ? { status: 'missing', team: null, install: { phase: 'idle', ari: false } } : { status: 'ok', team: team(), ...(Q.has('sys') ? { system: sys() } : {}) } // sys: the resource line (hot: load 20+, big: 100+)
  if (m === 'team.watch') return new Promise(() => {})
  if (m === 'team.window') return { lanes: fakeLanes(Date.now(), a.to - 30 * M), first: T0 - 2 * 60 * M }
  return {}
} } }
if (Q.has('dark')) document.documentElement.classList.add('dark')
await import('./panel.js')
`)
writeFileSync(`${out}/index.html`, `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"><style>:root.dark{--orca-background:#1a1c1e;--orca-foreground:#eeedf0;--orca-muted-foreground:#a1a3a9;--orca-border:#2f3135;--orca-muted:#25262a}#immersive-translate-popup{display:none!important}</style><script type="module" src="stub.js"></script></head><body><div id="root"></div></body></html>`)
console.log('built', out)
