// Runs inside the Amazon tab (injected by chrome.scripting.executeScript). Must be self-contained:
// it is serialised and nothing from this module's scope is available there.

/** Scroll until the page stops growing so lazy-loaded rows and sections exist in the DOM, then return the HTML. */
export async function preparePage(kind) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const startY = window.scrollY;
  const measure = () =>
    kind === 'list' ? document.querySelectorAll('#gridItemRoot').length * 100000 + document.body.scrollHeight
    : kind === 'author' ? document.querySelectorAll('[data-testid="product-grid-item"]').length * 100000 + document.body.scrollHeight
    : document.body.scrollHeight;
  if (kind === 'detail') {
    // Amazon fills in the reviews and the "Customers say" block only when they scroll into view, and a jump straight to
    // the bottom goes past them: walk down a screen at a time, then give the reviews a moment to appear.
    const step = Math.max(300, Math.floor(window.innerHeight * 0.8));
    for (let y = 0, i = 0; i < 80; i++) {
      y += step;
      window.scrollTo(0, y);
      await sleep(250);
      if (y >= document.body.scrollHeight - window.innerHeight) break;
    }
    const reviews = document.querySelector('#reviewsMedley, #cm-cr-dp-review-list, [data-hook=reviews-medley-footer]');
    if (reviews) {
      reviews.scrollIntoView();
      for (let i = 0; i < 12 && !document.querySelector('[data-hook=review]'); i++) await sleep(350);
    }
  }
  let last = -1;
  let stable = 0;
  for (let i = 0; i < (kind === 'author' ? 80 : 40) && stable < 3; i++) {
    window.scrollTo(0, document.body.scrollHeight);
    await sleep(350);
    const m = measure();
    if (m === last) stable++;
    else {
      stable = 0;
      last = m;
    }
  }
  window.scrollTo(0, startY);
  return {
    html: '<!DOCTYPE html>' + document.documentElement.outerHTML,
    url: location.href,
    rows: document.querySelectorAll('#gridItemRoot').length,
  };
}

/**
 * Injected while a sample session runs. Shows a small control in the page and, about once a second, tells the
 * extension where the reader is so it can take a screenshot. Self-contained, like preparePage.
 */
export function sampleLoop(session) {
  if (/** @type {any} */ (window).__cadrelMarketSample) return;
  const bar = document.createElement('div');
  bar.setAttribute('style', 'position:fixed;left:12px;bottom:12px;z-index:2147483647;background:#1d1d1b;color:#fff;font:13px system-ui,sans-serif;padding:8px 12px;border-radius:8px;box-shadow:0 2px 10px #0006;display:flex;gap:10px;align-items:center');
  const label = document.createElement('span');
  label.textContent = 'Cadrel Market: open the sample and turn the pages';
  const stop = document.createElement('button');
  stop.textContent = 'Finish';
  stop.setAttribute('style', 'font:inherit;padding:2px 10px;border-radius:5px;border:0;cursor:pointer');
  bar.append(label, stop);
  document.documentElement.appendChild(bar);

  const readerRect = () => {
    const dpr = window.devicePixelRatio || 1;
    let best = null;
    for (const f of document.querySelectorAll('iframe')) {
      const r = f.getBoundingClientRect();
      const cs = getComputedStyle(f);
      if (r.width < 300 || r.height < 300 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (!/read\.amazon\.com|kindle|reader/i.test(f.src || f.id || '')) continue;
      if (!best || r.width * r.height > best.w * best.h) best = { left: r.left * dpr, top: r.top * dpr, width: r.width * dpr, height: r.height * dpr, w: r.width, h: r.height };
    }
    return best && { left: Math.max(0, best.left), top: Math.max(0, best.top), width: best.width, height: best.height };
  };

  let port = null;
  let timer = /** @type {any} */ (0);
  let done = false;
  const connect = () => {
    port = chrome.runtime.connect({ name: 'cadrel-market-sample' });
    port.postMessage({ type: 'hello', session });
    port.onMessage.addListener((m) => {
      if (m.type === 'status') label.textContent = m.text;
      if (m.type === 'stopped') end();
    });
    port.onDisconnect.addListener(() => {
      if (!done) setTimeout(connect, 500); // the extension's worker was restarted: reconnect, the session continues
    });
  };
  const end = () => {
    done = true;
    clearInterval(timer);
    bar.remove();
    delete /** @type {any} */ (window).__cadrelMarketSample;
    try { port && port.disconnect(); } catch { /* already gone */ }
  };
  stop.addEventListener('click', () => { try { port.postMessage({ type: 'finish' }); } catch { /* reconnecting */ } });
  /** @type {any} */ (window).__cadrelMarketSample = { end };
  connect();
  const note = (event, e) => { try { port.postMessage({ type: 'log', level: 'error', event, detail: String((e && e.message) || e) }); } catch { /* reconnecting */ } };
  timer = setInterval(() => {
    let rect = null;
    try { rect = readerRect(); } catch (e) { note('reader detection failed', e); }
    try { port.postMessage({ type: 'tick', rect }); } catch { /* reconnecting */ }
  }, 900);
}

/**
 * Reads an open Reddit page: scrolls (and, on a thread, opens the collapsed replies) so more of it exists in the DOM, then
 * returns the HTML of the posts and comments. Self-contained, like preparePage.
 * @param {'subreddit' | 'thread'} kind
 */
export async function prepareRedditPage(kind) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const startY = window.scrollY;
  const deadline = Date.now() + 150000; // Chrome ends a background task that runs for five minutes
  const clicked = new WeakSet();
  const more = kind === 'thread' ? 'shreddit-comment-tree faceplate-partial button, shreddit-comment faceplate-partial button, .morecomments > a' : null;
  const openReplies = async () => {
    let n = 0;
    for (const b of /** @type {NodeListOf<HTMLElement>} */ (more ? document.querySelectorAll(more) : [])) {
      if (clicked.has(b) || n >= 8 || Date.now() > deadline) continue;
      clicked.add(b);
      b.click();
      n++;
      await sleep(600);
    }
    return n;
  };

  // The current site may drop posts that have scrolled far away, so each one is copied as it is seen. The copies go into an
  // inert document, where Reddit's own elements do not come to life.
  const inert = document.implementation.createHTMLDocument('');
  const found = new Map();
  const collect = () => {
    for (const el of document.querySelectorAll(kind === 'thread' ? 'shreddit-post, shreddit-comment' : 'shreddit-post')) {
      const id = el.getAttribute('thingid') || el.id;
      if (!id) continue;
      const copy = /** @type {Element} */ (inert.importNode(el, true));
      for (const reply of copy.querySelectorAll('shreddit-comment')) reply.remove(); // replies are kept on their own, linked by parentid
      found.set(id, { html: copy.outerHTML, created: Date.parse(el.getAttribute('created-timestamp') ?? '') });
    }
  };
  const count = () => found.size + document.querySelectorAll('.thing[data-fullname]').length;

  // On a subreddit sorted by New, a week is enough. Other orders are not by date, so they get a fixed number of screens.
  const newest = /\/new\/?$/.test(location.pathname);
  const cutoff = Date.now() - 8 * 86400000;
  const rounds = kind === 'thread' ? 120 : newest ? 150 : 25;
  let still = 0;
  let last = 0;
  for (let i = 0; i < rounds && still < 5 && Date.now() < deadline; i++) {
    collect();
    const opened = await openReplies();
    window.scrollTo(0, kind === 'thread' && !opened ? document.body.scrollHeight : window.scrollY + window.innerHeight);
    await sleep(400);
    collect();
    const n = count();
    const atEnd = window.scrollY + window.innerHeight >= document.body.scrollHeight - 5;
    still = n === last && !opened && atEnd ? still + 1 : 0;
    last = n;
    // the last few, not just one: pinned posts at the top are old
    const tail = [...found.values()].slice(-5);
    if (kind === 'subreddit' && newest && tail.length === 5 && tail.every((p) => p.created < cutoff)) break;
  }
  window.scrollTo(0, startY);
  // old.reddit.com keeps everything in the page, and its nesting says which comment replies to which
  const html = found.size
    ? '<!DOCTYPE html><html><body>' + [...found.values()].map((f) => f.html).join('\n') + '</body></html>'
    : '<!DOCTYPE html>' + document.documentElement.outerHTML;
  return { html, url: location.href };
}
