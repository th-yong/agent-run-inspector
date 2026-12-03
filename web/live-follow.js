// Small helpers for a screen that stays open for hours: following the newest calls, the connection dot,
// and holding back redraws and polling while the tab is hidden. Testable without a browser.

/** True when the scroller sits at (or within `slack` px of) its end. */
export const nearBottom = ({ scrollTop, clientHeight, scrollHeight }, slack = 24) => scrollHeight - (scrollTop + clientHeight) <= slack;

/** Ids of calls (model or tool) not in `known` yet; they are added to it. The first call of this has no baseline: seed `known` yourself. */
export function freshCalls(known, spans) {
  const out = [];
  for (const s of spans) {
    if ((s.kind !== 'llm' && s.kind !== 'tool') || known.has(s.id)) continue;
    known.add(s.id);
    out.push(s.id);
  }
  return out;
}

/** One state for the header dot from every open stream: statuses are 'connected' | 'reconnecting' | undefined. */
export function liveState(streams) {
  const all = Object.values(streams).filter(Boolean);
  if (!all.length) return 'connecting';
  return all.every((s) => s === 'connected') ? 'connected' : 'reconnecting';
}

/** `request()` runs `flush` now, or once at `resume()` if the tab was hidden meanwhile. */
export function createFlushGate(isHidden, flush) {
  let pending = false;
  return {
    request() { if (isHidden()) pending = true; else flush(); },
    resume() { if (pending && !isHidden()) { pending = false; flush(); } },
  };
}

/** Poll only while visible; returning to the page refreshes once before the next delay.
 * A pending request finishes first. Return false from `poll` to stop (e.g. lost authentication).
 */
export function startVisiblePolling(poll, delay, page = document) {
  let timer = null, busy = false, pending = false, stopped = false;
  const hidden = () => page.visibilityState === 'hidden';
  const clear = () => { clearTimeout(timer); timer = null; };
  function stop() {
    stopped = true; pending = false; clear();
    page.removeEventListener('visibilitychange', visibility);
  }
  async function run() {
    if (stopped || hidden()) return;
    if (busy) { pending = true; return; }
    clear(); busy = true; pending = false;
    try {
      if (await poll() === false) stop();
    } catch { /* A failed refresh retries at the normal interval. */ }
    finally {
      busy = false;
      if (!stopped && !hidden()) {
        if (pending) run();
        else timer = setTimeout(run, delay);
      }
    }
  }
  function visibility() {
    clear();
    if (hidden()) pending = false;
    else run();
  }
  page.addEventListener('visibilitychange', visibility);
  run();
  return stop;
}
