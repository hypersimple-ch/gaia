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
// prepared espace d'entreprise. A body that is a string is answered as text, as a server answers an
// unexpected error.
export const answered = (status, body) => Object.freeze({ status, body });

// The body of an answer, for this prepared espace: JSON, or a text.
export const bodyOf = (answer, espace) => (typeof answer.body === 'function' ? answer.body(espace) : answer.body);

// An event stream answered with these events (`[type, data]`, the data as JSON), or with those this function
// gives from the prepared espace, and kept open after them, as a server still streaming: the page reads it
// with EventSource. Playwright can only answer a request whole, and a stream that ends makes EventSource
// report a lost connection, then reconnect; so the page's own EventSource gives these events, in the page,
// for the addresses streamed here, and only those.
export const streamed = (events) => Object.freeze({ events });

// What replaces EventSource in the page, given the events of each stream answered (« GET /path?query » or
// « GET /path », as in answerRequests), and the binding that tells which streams the page opened.
function answerStreams({ streams, opened }) {
  const Native = window.EventSource;
  const states = { CONNECTING: 0, OPEN: 1, CLOSED: 2 };
  const handled = ['open', 'message', 'error'];
  class AnsweredEventSource extends EventTarget {
    constructor(url, events, key) {
      super();
      Object.assign(this, states, { url: new URL(url, location.href).href, withCredentials: false, readyState: states.CONNECTING,
        onopen: null, onmessage: null, onerror: null });
      window[opened](key);
      setTimeout(() => {
        if (this.readyState === states.CLOSED) return;
        this.readyState = states.OPEN;
        this.emit(new Event('open'));
        for (const [type, data] of events) {
          if (this.readyState === states.CLOSED) return;
          this.emit(new MessageEvent(type, { data, origin: location.origin }));
        }
      });
    }
    emit(event) {
      this.dispatchEvent(event);
      if (handled.includes(event.type)) this[`on${event.type}`]?.call(this, event);
    }
    close() { this.readyState = states.CLOSED; }
  }
  window.EventSource = Object.assign(function EventSource(url, init) {
    const { pathname, search } = new URL(url, location.href);
    const key = [`GET ${pathname}${search}`, `GET ${pathname}`].find((name) => Object.hasOwn(streams, name));
    return key ? new AnsweredEventSource(url, streams[key], key) : new Native(url, init);
  }, states);
}

// The events of a stream, as EventSource gives them: their type, and their data written as JSON.
const eventsOf = ({ events }, espace) => (typeof events === 'function' ? events(espace) : events)
  .map(([type, data]) => [type, JSON.stringify(data)]);

// The name of an answer a request takes, among `names`: « METHOD /path?query » for that query only, then
// « METHOD /path?parameter » for any query that has this parameter, whatever its value (as Next.js adds
// `_rsc` to the page it refreshes), then « METHOD /path » for any query; undefined if none.
function answerFor(names, method, { pathname, search, searchParams }) {
  const own = names.filter((name) => name.startsWith(`${method} ${pathname}`));
  return own.find((name) => name === `${method} ${pathname}${search}`)
    ?? own.find((name) => {
      const query = name.slice(`${method} ${pathname}`.length);
      return /^\?[^=&]+$/.test(query) && searchParams.has(query.slice(1));
    })
    ?? own.find((name) => name === `${method} ${pathname}`);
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
  const streams = Object.fromEntries([...expected].filter(([, answer]) => answer.events).map(([key, answer]) => [key, eventsOf(answer, espace)]));
  if (Object.keys(streams).length) {
    const opened = '__gaiaDesignCheckStreamOpened';
    await page.exposeFunction(opened, record);
    await page.addInitScript(answerStreams, { streams, opened });
  }
  await page.route('**/*', (route) => {
    const request = route.request();
    const key = answerFor([...expected.keys()], request.method(), new URL(request.url()));
    if (!key) return route.fallback();
    const answer = expected.get(key);
    record(key);
    if (answer === held) return undefined;
    // A stream fetched rather than opened with EventSource: its events, whole.
    if (answer.events) {
      return route.fulfill({ status: 200, contentType: 'text/event-stream',
        body: eventsOf(answer, espace).map(([type, data]) => `event: ${type}\ndata: ${data}\n\n`).join('') });
    }
    if (answer.kept) return route.fulfill({ status: 204 });
    const body = bodyOf(answer, espace);
    if (typeof body === 'string') return route.fulfill({ status: answer.status, contentType: 'text/plain; charset=UTF-8', body });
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
