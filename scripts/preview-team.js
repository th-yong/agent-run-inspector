// Synthetic Home fixture for visual/keyboard review; never reads agent sessions or bot folders.
// Run: node scripts/preview-team.js [port], then visit http://127.0.0.1:<port>.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { WEB_FILES } from '../src/server/static.js';
import { CSP } from '../src/server/http.js';

const files = new Map(WEB_FILES.map(name => [`/${name}`, new URL(`../web/${name}`, import.meta.url)]));
files.set('/', new URL('../test/fixtures/team-view.html', import.meta.url));
files.set('/work', new URL('../test/fixtures/work-items.html', import.meta.url)); // Work view: bots' own work items
for (const f of ['team-view.js', 'work-items.js', 'fixture.css']) files.set(`/fixture/${f}`, new URL(`../test/fixtures/${f}`, import.meta.url));
const port = Number(process.argv[2] ?? 7428);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Expected a port from 1024 to 65535');
const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  const file = files.get(path);
  if (req.method !== 'GET' || !file) { res.writeHead(404); res.end(); return; }
  try {
    const data = await readFile(file);
    const type = file.pathname.endsWith('.js') ? 'text/javascript' : file.pathname.endsWith('.css') ? 'text/css' : file.pathname.endsWith('.png') ? 'image/png' : 'text/html';
    res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'content-security-policy': CSP }); // the app's own CSP: an inline style shows here too
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
server.listen(port, '127.0.0.1', () => process.stdout.write(`Synthetic Team preview: http://127.0.0.1:${port}\n`));
