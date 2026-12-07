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
// other request goes on as usual. Returns the requests the page has not made yet: a screen that never made
// one has not reached its state.
export async function answerRequests(page, answers, espace) {
  const expected = new Map(Object.entries(answers));
  const made = new Set();
  await page.route('**/*', (route) => {
    const request = route.request();
    const key = `${request.method()} ${new URL(request.url()).pathname}`;
    const answer = expected.get(key);
    if (!answer) return route.fallback();
    made.add(key);
    if (answer === held) return undefined;
    const body = typeof answer.body === 'function' ? answer.body(espace) : answer.body;
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return { notMade: () => [...expected.keys()].filter((key) => !made.has(key)) };
}
