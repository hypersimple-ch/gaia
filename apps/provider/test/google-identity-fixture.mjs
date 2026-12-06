// External Google identity only; the shared callback, proof and admission remain real.
export const email = 'ada@example.test';
export function googleIdentityFixture(authorizationOrigin = 'https://accounts.google.com') {
  return {
    authorizationUrl({ state }) { return `${authorizationOrigin}/o/oauth2/v2/auth?state=${state}`; },
    async identity({ code }) {
      if (code === 'unverified') throw new Error('Identity not verified');
      return {
        subject: ['other-subject', 'other-valid'].includes(code) ? 'google-other' : 'google-ada',
        email: ['wrong-email', 'renamed', 'other-valid'].includes(code) ? 'other@example.test' : email,
      };
    },
  };
}
