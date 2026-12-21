// How the browser answers a request in place of the espace d'entreprise, so that a screen shows a state the
// espace does not give by itself: a loading or pending state, frozen while the server response is held; an
// empty list, a removed access or an accepted action, answered from the espace's own data. A request the
// browser answers never reaches the espace, which stays as it was prepared.

// A request held: it is never answered, and the screen waits for it as long as it is inspected.
export const held = Object.freeze({ held: true });

// A form submitted natively, kept on its page: the browser answers 204 No Content, which ends the navigation
// without leaving the page (HTML: a 204 response is not shown). The page stays as it shows itself once
// submitted, as a held request would leave it. A held native navigation cannot serve: while it is pending,
// Playwright's click waits for it, and the page can be neither captured nor inspected (seen on #192).
export const kept = Object.freeze({ status: 204, kept: true });

// A request answered with this status and this JSON body, or with the body this function gives from the
// prepared espace d'entreprise and the request it answers (see requestOf). A body that is a string is answered
// as text, as a server answers an unexpected error, or as the type given (an image).
export const answered = (status, body, contentType) => Object.freeze({ status, body, ...(contentType && { contentType }) });

// The body of an answer, for this prepared espace and this request: JSON, or a text.
export const bodyOf = (answer, espace, request) => (typeof answer.body === 'function' ? answer.body(espace, request) : answer.body);

// A request as an answer made by a function reads it, answered under the name `name` (see answerFor): its
// method, its address (a URL), the segments of its path that the `*` of the name stand for (`params`, in order),
// the JSON it sends or the fields of the form it sends, as Playwright reads them (null if it sends none, or
// something else), its headers (names in lower case) and, for a
// stream, a signal aborted once the page closes it.
function requestOf(name, { method, url, body = null, headers = {}, signal }) {
  const pattern = name.slice(name.indexOf(' ') + 1).split('?')[0].split('/');
  const params = url.pathname.split('/').filter((segment, index) => pattern[index] === '*');
  return { method, url, params, body, headers, ...(signal && { signal }) };
}

// The JSON a request of Playwright sends, or null.
function jsonOf(request) {
  try { return request.postDataJSON() ?? null; } catch { return null; }
}

// An event stream answered with these events (`[type, data]`, the data as JSON), or with those this function
// gives from the prepared espace and the request (see requestOf), made each time the stream opens, and kept
// open after them, as a server still streaming: the page reads it with EventSource. The function may give an
// async iterable instead of a list, read as the page takes its events: a stream that comes at its own pace,
// as a server writes an answer. Its request has a `signal`, aborted once the page closes the stream.
// Playwright can only answer a request whole, and a stream that ends makes EventSource report a lost
// connection, then reconnect; so the page's own EventSource gives these events, in the page, for the
// addresses streamed here, and only those.
export const streamed = (events) => Object.freeze({ events });

// What replaces EventSource in the page, given the names of the streams answered (« GET /path?query » for
// that query, « GET /path » for any, where a `*` stands for one segment, as in answerFor), and the bindings
// that open a stream (`opened`, which says which streams the page opened, and from which document), give its
// next event, or nothing once it has given them all (`next`), and close it (`closed`); `matches` is
// pathMatches.
function answerStreams({ names, opened, next, closed }, matches) {
  const Native = window.EventSource;
  const states = { CONNECTING: 0, OPEN: 1, CLOSED: 2 };
  const handled = ['open', 'message', 'error'];
  // This document, as the streams it opens tell it.
  const documentId = `${Date.now()}-${Math.random()}`;
  class AnsweredEventSource extends EventTarget {
    constructor(url, key) {
      super();
      Object.assign(this, states, { url: new URL(url, location.href).href, withCredentials: false, readyState: states.CONNECTING,
        onopen: null, onmessage: null, onerror: null });
      this.stream = window[opened](key, this.url, documentId);
      void this.read();
    }
    async read() {
      const stream = await this.stream;
      if (this.readyState === states.CLOSED) return;
      this.readyState = states.OPEN;
      this.emit(new Event('open'));
      for (;;) {
        const event = await window[next](stream);
        if (!event || this.readyState === states.CLOSED) return;
        const [type, data] = event;
        this.emit(new MessageEvent(type, { data, origin: location.origin }));
      }
    }
    emit(event) {
      this.dispatchEvent(event);
      if (handled.includes(event.type)) this[`on${event.type}`]?.call(this, event);
    }
    close() {
      if (this.readyState === states.CLOSED) return;
      this.readyState = states.CLOSED;
      void this.stream.then((stream) => window[closed](stream));
    }
  }
  window.EventSource = Object.assign(function EventSource(url, init) {
    const { pathname, search } = new URL(url, location.href);
    const bare = names.filter((name) => !name.includes('?') && matches(name.slice('GET '.length), pathname));
    const key = names.find((name) => name === `GET ${pathname}${search}`)
      ?? bare.find((name) => !name.includes('*')) ?? bare[0];
    return key ? new AnsweredEventSource(url, key) : new Native(url, init);
  }, states);
}

// The events of a stream, as EventSource gives them, one after the other: their type, and their data written
// as JSON.
async function* eventsOf({ events }, espace, request) {
  for await (const [type, data] of (typeof events === 'function' ? events(espace, request) : events)) yield [type, JSON.stringify(data)];
}

// Whether the path of a name, where a `*` stands for any one segment, not empty, is this path.
export function pathMatches(pattern, pathname) {
  if (!pattern.includes('*')) return pattern === pathname;
  const expected = pattern.split('/');
  const given = pathname.split('/');
  return expected.length === given.length && expected.every((segment, index) => segment === given[index] || (segment === '*' && given[index] !== ''));
}

// The name of an answer a request takes, among `names`: « METHOD /path?query » for that query only, then
// « METHOD /path?parameter » for any query that has this parameter, whatever its value (as Next.js adds
// `_rsc` to the page it refreshes), then « METHOD /path » for any query; undefined if none. A name whose path
// has a `*` (« GET /api/threads/*/events ») stands for any one segment there, and is taken only if no name
// gives the path in full.
function answerFor(names, method, { pathname, search, searchParams }) {
  const parsed = names.map((name) => {
    const [, verb, path, query = ''] = name.match(/^(\S+) ([^?]*)(\?.*)?$/) ?? [];
    return { name, verb, path, query };
  }).filter(({ verb, path }) => verb === method && pathMatches(path, pathname));
  for (const own of [parsed.filter(({ path }) => !path.includes('*')), parsed.filter(({ path }) => path.includes('*'))]) {
    const found = own.find(({ query }) => query && query === search)
      ?? own.find(({ query }) => /^\?[^=&]+$/.test(query) && searchParams.has(query.slice(1)))
      ?? own.find(({ query }) => query === '');
    if (found) return found.name;
  }
  return undefined;
}

// Answers, on this page, the requests that `answers` names (see answerFor); every other request goes on as
// usual.
// `notMade` gives the requests the page has not made yet, once it has waited for them a while (`timeout`,
// in milliseconds): a page may ask once it already shows the state, as React fetches in an effect, after
// painting. A screen that never made one has not reached its state.
export async function answerRequests(page, answers, espace) {
  const expected = new Map(Object.entries(answers));
  const made = new Set();
  let allMade;
  const done = new Promise((resolve) => { allMade = resolve; });
  const record = (key) => {
    made.add(key);
    if (made.size === expected.size) allMade();
  };
  if (!expected.size) allMade();
  const names = [...expected].filter(([, answer]) => answer.events).map(([key]) => key);
  if (names.length) {
    // The streams the page has open, by number, and what aborts each.
    const open = new Map();
    let count = 0;
    const bindings = { opened: '__gaiaDesignCheckStreamOpened', next: '__gaiaDesignCheckStreamNext', closed: '__gaiaDesignCheckStreamClosed' };
    // A stream is no longer read once closed: what it waits for is aborted, and it ends where it stands.
    const close = (stream) => {
      const { events, controller } = open.get(stream) ?? {};
      open.delete(stream);
      controller?.abort();
      void events?.return().catch(() => {});
    };
    await page.exposeFunction(bindings.opened, (key, href, document) => {
      record(key);
      // A page that loads another document leaves the streams of the one before without closing them.
      for (const [stream, each] of open) if (each.document !== document) close(stream);
      const controller = new AbortController();
      const events = eventsOf(expected.get(key), espace, requestOf(key, { method: 'GET', url: new URL(href), signal: controller.signal }));
      open.set(++count, { events, controller, document });
      return count;
    });
    await page.exposeFunction(bindings.next, async (stream) => {
      const events = open.get(stream)?.events;
      if (!events) return null;
      // A stream that fails or is aborted has no more events.
      const { done, value } = await events.next().catch(() => ({ done: true }));
      return done ? null : value;
    });
    await page.exposeFunction(bindings.closed, close);
    // Written out whole, so that the page gets pathMatches too.
    await page.addInitScript(`(${answerStreams})(${JSON.stringify({ names, ...bindings })}, ${pathMatches});`);
  }
  await page.route('**/*', (route) => {
    const request = route.request();
    const key = answerFor([...expected.keys()], request.method(), new URL(request.url()));
    if (!key) return route.fallback();
    const answer = expected.get(key);
    record(key);
    if (answer === held) return undefined;
    const asked = requestOf(key, { method: request.method(), url: new URL(request.url()), body: jsonOf(request), headers: request.headers() });
    // A stream fetched rather than opened with EventSource: its events, whole.
    if (answer.events) {
      return (async () => {
        let body = '';
        for await (const [type, data] of eventsOf(answer, espace, { ...asked, signal: AbortSignal.timeout(30_000) })) body += `event: ${type}\ndata: ${data}\n\n`;
        await route.fulfill({ status: 200, contentType: 'text/event-stream', body });
      })().catch(() => route.abort('failed').catch(() => {}));
    }
    if (answer.kept) return route.fulfill({ status: 204 });
    const body = bodyOf(answer, espace, asked);
    if (typeof body === 'string') return route.fulfill({ status: answer.status, contentType: answer.contentType ?? 'text/plain; charset=UTF-8', body });
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return {
    async notMade({ timeout = 10_000 } = {}) {
      let timer;
      await Promise.race([done, new Promise((resolve) => { timer = setTimeout(resolve, timeout); })]);
      clearTimeout(timer);
      return [...expected.keys()].filter((key) => !made.has(key));
    },
  };
}
