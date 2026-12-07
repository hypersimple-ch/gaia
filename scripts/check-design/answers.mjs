// How the browser answers a request in place of the espace d'entreprise, so that a screen shows a state the
// espace does not give by itself: a loading or pending state, frozen while the server response is held; an
// empty list, a removed access or an accepted action, answered from the espace's own data. A request the
// browser answers never reaches the espace, which stays as it was prepared.

// A request held: it is never answered, and the screen waits for it as long as it is inspected.
export const held = Object.freeze({ held: true });

// A request answered with this status and this JSON body, or with the body this function gives from the
// prepared espace d'entreprise.
export const answered = (status, body) => Object.freeze({ status, body });

// Answers, on this page, the requests that `answers` names (« METHOD /path », query left aside); every
// other request goes on as usual. `notMade` gives the requests the page has not made yet, once it has
// waited for them a while (`timeout`, in milliseconds): a page may ask once it already shows the state, as
// React fetches in an effect, after painting. A screen that never made one has not reached its state.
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
  await page.route('**/*', (route) => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname}`;
    const answer = expected.get(key);
    if (!answer) return route.fallback();
    record(key);
    if (answer === held) return undefined;
    const body = typeof answer.body === 'function' ? answer.body(espace) : answer.body;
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
