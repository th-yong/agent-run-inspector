// Redaction (server side only). One place decides what leaves the server:
//   off    nothing hidden
//   basic  message bodies, tool inputs (key names only), tasks, commands and error text hidden,
//          and a Codex title (its first prompt)
//   strict basic + session title, project, branch, cwd and the log folder paths
// The level is fixed when the server starts (--redact).
import { MSG } from '../strings.js';

export const MODES = ['off', 'basic', 'strict'];

const PATH_LIKE = /[\\/]|^~|^[A-Za-z]:|\.[A-Za-z0-9]{1,6}$/;
/** True when an object key looks like a file path (keys can be sensitive too). */
export const pathLikeKey = (k) => PATH_LIKE.test(k);

const hiddenText = (v) => (typeof v === 'string' ? MSG.charsHidden(v.length) : MSG.hidden);

// A preview ({ text, length, truncated, keys? }) becomes { hidden, length, keys? } without any body.
function hidePreview(p) {
  if (!p) return p;
  const out = { hidden: true, length: p.length };
  if (Array.isArray(p.keys)) out.keys = p.keys.map((k) => (pathLikeKey(k) ? MSG.hidden : k));
  return out;
}

function hideSpan(s, mode) {
  const out = { ...s };
  delete out.task;
  delete out.command;
  if (out.error) out.error = { ...out.error, message: hiddenText(out.error.message), hidden: true };
  if (mode === 'strict' && out.kind === 'session') out.name = MSG.hidden;
  return out;
}

function hideSummary(s) {
  const out = { ...s, project: MSG.hidden };
  delete out.title;
  if (out.hostName) out.hostName = MSG.remote; // which computer, by name, is for the user only
  delete out.cwd;
  delete out.branch;
  return out;
}

export function createRedactor({ mode = 'off' } = {}) {
  if (!MODES.includes(mode)) throw new Error(`Unknown redact mode: ${mode}`);
  const current = mode;

  const isOn = () => current !== 'off';
  const isStrict = () => current === 'strict';

  const summary = (s) => {
    if (isStrict()) return hideSummary(s);
    if (!isOn() || !s.promptTitle) return s;
    const { title, ...rest } = s;
    return rest;
  };
  const span = (s) => (isOn() ? hideSpan(s, current) : s);

  /**
   * The one function every API response goes through.
   * kind: 'sessions' | 'session' | 'detail' | 'roots' | 'event'
   */
  function apply(kind, body) {
    if (!isOn()) return body;
    switch (kind) {
      case 'sessions':
        return { ...body, sessions: body.sessions.map(summary) };
      case 'live': { // running sessions for the menu bar and Home: their recent calls are spans; strict hides item titles
        const one = (s) => ({ ...summary(s), ...(s.recent ? { recent: s.recent.map(span) } : {}),
          ...(s.workerBlocks && isStrict() ? { workerBlocks: s.workerBlocks.map(worker => ({ ...worker, workspace: MSG.hidden })) } : {}),
          ...(s.agents ? { agents: s.agents.map(({ task, ...a }) => a) } : {}), // a task is a message body
          ...(s.items && isStrict() ? { items: s.items.map((i) => ({ ...i, title: MSG.hidden })) } : {}),
          ...(s.mail ? { mail: s.mail.map(hideMail) } : {}) });
        return { ...body, sessions: body.sessions.map(one), ...(body.today ? { today: body.today.map(one) } : {}), ...(body.bots ? { bots: body.bots.map(one) } : {}) };
      }
      case 'team': // the Orca plugin's summary, built from a redacted 'live' body; strict: a line quotes a subject or a title
        return isStrict() ? { ...body, bots: body.bots.map((b) => (b.lineKind === 'running' || b.lineKind === 'idle' ? b : { ...b, line: MSG.hidden })), mail: body.mail.map(hideMail) } : body;
      case 'session':
        return {
          ...body,
          summary: summary(body.summary),
          spans: body.spans.map(span),
          markers: body.markers.map((m) => (m && typeof m === 'object' ? hideMarker(m) : m)),
          ...(body.mail ? { mail: body.mail.map(hideMail) } : {}),
        };
      case 'detail':
        return {
          ...body,
          ...(isStrict() && body.kind === 'session' ? { name: MSG.hidden } : {}),
          input: hidePreview(body.input),
          output: hidePreview(body.output),
          ...(body.error ? { error: { ...body.error, message: hiddenText(body.error.message), hidden: true } } : {}),
        };
      case 'event': // one SSE payload: { type: 'span' | 'session' | 'totals' | 'resync', ... }
        if (body.type === 'span') return { ...body, span: span(body.span) };
        if (body.type === 'session') return { ...body, summary: summary(body.summary) };
        return body;
      case 'roots':
        return isStrict() ? { ...body, roots: body.roots.map(({ path, ...rest }) => rest) } : body;
      case 'activity': // Orca work items: messages and notes are bodies; strict also hides titles and PRs
        return { items: body.items.map((i) => ({
          ...i,
          ...(isStrict() ? { title: MSG.hidden, prs: i.prs.map(() => MSG.hidden) } : {}),
          events: i.events.map(({ text, note, files, task, links, ...e }) => ({
            ...e,
            ...(text !== undefined ? { text: hiddenText(text), hidden: true } : {}),
            ...(note !== undefined ? { note: hiddenText(note) } : {}),
            ...(files ? { files: files.map(() => MSG.hidden) } : {}),
            ...(links ? { links: isStrict() ? links.map(() => MSG.hidden) : links } : {}),
          })),
        })) };
      case 'hostAdd': // the answer to the banner's button: no address or command on a shared screen
        return isStrict() ? { ok: body.ok, ...(body.kind ? { kind: body.kind } : {}), ...(body.name ? { name: MSG.remote } : {}) } : body;
      case 'hosts': // remote computers: names and addresses are the user's own, hidden for screen sharing
        return isStrict() ? {
          hosts: body.hosts.map(({ where, state, ...h }) => ({ ...h, name: MSG.remote, state: { status: state?.status, kind: state?.kind, lastSync: state?.lastSync, load: state?.load } })),
          candidates: body.candidates.map(({ where, ...c }) => ({ ...c, name: MSG.remote })),
          suggest: [],
        } : body;
      default:
        return body;
    }
  }

  return { mode: () => current, apply };
}

// Markers are small timeline points; drop any free text they carry.
// a bot message's subject and body are message text (an answer attached to a request has a body too); who sent it,
// its kind and times stay
const brief = (a) => a && { from: a.from, at: a.at };
// item: the work item an open request's stage reads (its title and Waiting note are message text)
const hideMail = ({ body, answer, later, item, ...m }) => ({ ...m, subject: MSG.hidden, ...(answer ? { answer: brief(answer) } : {}), ...(later ? { later: brief(later) } : {}),
  ...(item ? { item: (({ title: _, wait: __, ...i }) => ({ ...i, title: MSG.hidden }))(item) } : {}) });

function hideMarker(m) {
  const out = { ...m };
  for (const k of ['text', 'message', 'title', 'summary', 'content']) if (k in out) delete out[k];
  return out;
}
