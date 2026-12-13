import assert from 'node:assert/strict';

export async function fundFirstMember(request, cookie, { envelope = 1000, limit = envelope, budget } = {}) {
  const effectiveLimit = budget !== undefined ? budget : limit;
  const { members } = await (await request('/api/admin/users', { cookie })).json();
  const startsOn = new Date().toISOString().slice(0, 10);
  const endsOn = new Date(Date.parse(startsOn) + 28 * 86_400_000).toISOString().slice(0, 10);
  const { cycleId } = await (await request('/api/credits/initialize', {
    auth: true, body: { startsOn, endsOn, envelope },
  })).json();
  if (effectiveLimit !== null) {
    assert.equal((await request('/api/admin/credits/limits', {
      method: 'PUT', cookie, body: { cycleId, limits: [{ memberId: members[0].id, previousLimit: null, limit: effectiveLimit }] },
    })).status, 200);
  }
  return { memberId: members[0].id, cycleId, startsOn, endsOn };
}
