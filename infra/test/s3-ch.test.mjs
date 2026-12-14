import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createS3Client, s3EndpointForRegion, validateRetentionDays } from '../s3-ch.mjs';

const ACCESS_KEY = 'test-access-key';
const SECRET_KEY = 'test-secret-key';
const SIGNING_REGION = 'us-east-1';

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return createHmac('sha256', key).update(data).digest();
}

function rfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function xmlEscape(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function verifySigV4(req, bodyBuffer, signingRegion = SIGNING_REGION) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const rawQuery = url.search.startsWith('?') ? url.search.slice(1) : '';
  const queryPairs = rawQuery
    ? rawQuery.split('&').map((part) => {
      const idx = part.indexOf('=');
      const k = idx === -1 ? part : part.slice(0, idx);
      const v = idx === -1 ? '' : part.slice(idx + 1);
      return [decodeURIComponent(k), decodeURIComponent(v)];
    })
    : [];

  const authHeader = req.headers.authorization;
  let credential;
  let amzDate;
  let signedHeadersList;
  let providedSignature;
  let payloadHash;
  let canonicalQueryPairs = queryPairs;

  if (authHeader) {
    const match = /^AWS4-HMAC-SHA256 Credential=([^,]+),\s*SignedHeaders=([^,]+),\s*Signature=([0-9a-f]{64})$/.exec(authHeader);
    if (!match) return { ok: false, reason: 'Malformed Authorization header' };
    [, credential, signedHeadersList, providedSignature] = match;
    amzDate = req.headers['x-amz-date'];
    payloadHash = req.headers['x-amz-content-sha256'];
    if (payloadHash !== sha256Hex(bodyBuffer)) return { ok: false, reason: 'Payload hash mismatch' };
  } else {
    const map = new Map(queryPairs);
    if (map.get('X-Amz-Algorithm') !== 'AWS4-HMAC-SHA256') return { ok: false, reason: 'Missing auth' };
    credential = map.get('X-Amz-Credential');
    amzDate = map.get('X-Amz-Date');
    signedHeadersList = map.get('X-Amz-SignedHeaders');
    providedSignature = map.get('X-Amz-Signature');
    payloadHash = 'UNSIGNED-PAYLOAD';
    canonicalQueryPairs = queryPairs.filter(([k]) => k !== 'X-Amz-Signature');
  }

  const credParts = credential?.split('/');
  if (!credParts || credParts.length !== 5 || credParts[0] !== ACCESS_KEY || credParts[2] !== signingRegion ||
    credParts[3] !== 's3' || credParts[4] !== 'aws4_request') {
    return { ok: false, reason: 'Invalid credential scope' };
  }
  const dateStamp = credParts[1];
  if (!amzDate || !amzDate.startsWith(dateStamp)) return { ok: false, reason: 'Date mismatch' };

  const canonicalQuery = canonicalQueryPairs
    .map(([k, v]) => [rfc3986(k), rfc3986(v)])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  const signedHeaders = signedHeadersList.split(';');
  const canonicalHeaders = signedHeaders
    .map((h) => `${h}:${String(req.headers[h] ?? '').trim().replace(/\s+/g, ' ')}\n`)
    .join('');

  const canonicalRequest = [
    req.method,
    url.pathname,
    canonicalQuery,
    canonicalHeaders,
    signedHeadersList,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${signingRegion}/s3/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${SECRET_KEY}`, dateStamp), signingRegion), 's3'), 'aws4_request');
  const expectedSig = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  if (expectedSig !== providedSignature) {
    return { ok: false, reason: `Signature mismatch (expected ${expectedSig}, got ${providedSignature})` };
  }
  return { ok: true };
}

async function startMockS3(t, options = {}) {
  const buckets = new Map();
  const requests = [];

  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);

    const url = new URL(req.url, `http://${req.headers.host}`);
    requests.push({ method: req.method, path: url.pathname, search: url.search, headers: { ...req.headers }, body });

    const auth = verifySigV4(req, body, options.signingRegion ?? SIGNING_REGION);
    if (!auth.ok) {
      res.writeHead(403, { 'content-type': 'application/xml' });
      res.end(`<Error><Code>SignatureDoesNotMatch</Code><Message>${xmlEscape(auth.reason)}</Message></Error>`);
      return;
    }

    const trimmed = url.pathname.replace(/^\/+/, '');
    const slash = trimmed.indexOf('/');
    const bucket = slash === -1 ? decodeURIComponent(trimmed) : decodeURIComponent(trimmed.slice(0, slash));
    const key = slash === -1 ? '' : trimmed.slice(slash + 1).split('/').map(decodeURIComponent).join('/');

    if (!bucket) {
      res.writeHead(400).end();
      return;
    }

    if (options.onRequest) {
      const handled = await options.onRequest(req, res, { url, bucket, key, body, buckets });
      if (handled) return;
    }

    const params = url.searchParams;

    // Bucket-level operations
    if (!key) {
      const store = buckets.get(bucket);
      if (req.method === 'HEAD') {
        res.writeHead(store ? 200 : 404).end();
        return;
      }
      if (req.method === 'PUT' && params.has('lifecycle')) {
        if (!store) {
          res.writeHead(404, { 'content-type': 'application/xml' });
          res.end('<Error><Code>NoSuchBucket</Code></Error>');
          return;
        }
        const expectedMd5 = createHash('md5').update(body).digest('base64');
        if (req.headers['content-md5'] !== expectedMd5) {
          res.writeHead(400, { 'content-type': 'application/xml' });
          res.end('<Error><Code>InvalidDigest</Code><Message>Content-MD5 mismatch</Message></Error>');
          return;
        }
        store.lifecycleXml = body.toString('utf8');
        res.writeHead(200).end();
        return;
      }
      if (req.method === 'GET' && params.has('lifecycle')) {
        if (!store) {
          res.writeHead(404, { 'content-type': 'application/xml' });
          res.end('<Error><Code>NoSuchBucket</Code></Error>');
          return;
        }
        if (!store.lifecycleXml) {
          res.writeHead(404, { 'content-type': 'application/xml' });
          res.end('<Error><Code>NoSuchLifecycleConfiguration</Code></Error>');
          return;
        }
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end(store.lifecycleXml);
        return;
      }
      if (req.method === 'PUT') {
        if (store) {
          const code = options.conflictCode ?? 'BucketAlreadyOwnedByYou';
          res.writeHead(409, { 'content-type': 'application/xml' });
          res.end(`<Error><Code>${code}</Code></Error>`);
          return;
        }
        buckets.set(bucket, { objects: new Map(), versions: [], lifecycleXml: undefined });
        res.writeHead(200).end();
        return;
      }
      if (req.method === 'GET' && params.get('list-type') === '2') {
        if (!store) {
          res.writeHead(404, { 'content-type': 'application/xml' });
          res.end('<Error><Code>NoSuchBucket</Code></Error>');
          return;
        }
        const prefix = params.get('prefix') ?? '';
        const token = params.get('continuation-token');
        const all = [...store.objects.entries()]
          .filter(([k]) => k.startsWith(prefix))
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        const maxKeys = options.maxKeysPerList ?? 1000;
        const start = token ? Number(token) : 0;
        const page = all.slice(start, start + maxKeys);
        const isTruncated = start + maxKeys < all.length;
        const nextToken = isTruncated ? String(start + maxKeys) : '';
        const contentsXml = page.map(([k, v]) => (
          `<Contents><Key>${xmlEscape(k)}</Key><LastModified>${v.lastModified}</LastModified><Size>${v.body.length}</Size></Contents>`
        )).join('');
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end(`<ListBucketResult><IsTruncated>${isTruncated}</IsTruncated>${
          isTruncated ? `<NextContinuationToken>${xmlEscape(nextToken)}</NextContinuationToken>` : ''
        }${contentsXml}</ListBucketResult>`);
        return;
      }
      if (req.method === 'GET' && params.has('versions')) {
        if (!store) {
          res.writeHead(404, { 'content-type': 'application/xml' });
          res.end('<Error><Code>NoSuchBucket</Code></Error>');
          return;
        }
        const versionXml = store.versions.map((v) => {
          const tag = v.isDeleteMarker ? 'DeleteMarker' : 'Version';
          return `<${tag}><Key>${xmlEscape(v.key)}</Key><VersionId>${xmlEscape(v.versionId)}</VersionId></${tag}>`;
        }).join('');
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end(`<ListVersionsResult><IsTruncated>false</IsTruncated>${versionXml}</ListVersionsResult>`);
        return;
      }
      if (req.method === 'DELETE') {
        if (!store) {
          res.writeHead(404, { 'content-type': 'application/xml' });
          res.end('<Error><Code>NoSuchBucket</Code></Error>');
          return;
        }
        if (store.objects.size > 0 || store.versions.length > 0) {
          res.writeHead(409, { 'content-type': 'application/xml' });
          res.end('<Error><Code>BucketNotEmpty</Code></Error>');
          return;
        }
        buckets.delete(bucket);
        res.writeHead(204).end();
        return;
      }
      res.writeHead(405).end();
      return;
    }

    // Object-level operations
    const store = buckets.get(bucket);
    if (!store) {
      res.writeHead(404, { 'content-type': 'application/xml' });
      res.end('<Error><Code>NoSuchBucket</Code></Error>');
      return;
    }
    if (req.method === 'PUT') {
      const metadata = {};
      for (const [h, val] of Object.entries(req.headers)) {
        if (h.startsWith('x-amz-meta-')) metadata[h.slice('x-amz-meta-'.length)] = String(val);
      }
      store.objects.set(key, {
        body,
        contentType: req.headers['content-type'] ?? 'application/octet-stream',
        metadata,
        lastModified: '2026-12-13T12:00:00.000Z',
      });
      res.writeHead(200).end();
      return;
    }
    if (req.method === 'GET') {
      const obj = store.objects.get(key);
      if (!obj) {
        res.writeHead(404, { 'content-type': 'application/xml' });
        res.end('<Error><Code>NoSuchKey</Code></Error>');
        return;
      }
      const metaHeaders = Object.fromEntries(Object.entries(obj.metadata).map(([k, v]) => [`x-amz-meta-${k}`, v]));
      res.writeHead(200, { 'content-type': obj.contentType, ...metaHeaders });
      res.end(obj.body);
      return;
    }
    if (req.method === 'DELETE') {
      const versionId = params.get('versionId');
      if (versionId) {
        store.versions = store.versions.filter((v) => !(v.key === key && v.versionId === versionId));
      } else {
        store.objects.delete(key);
      }
      res.writeHead(204).end();
      return;
    }
    res.writeHead(405).end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  return { endpoint: `http://127.0.0.1:${port}`, buckets, requests };
}

test('s3EndpointForRegion maps supported Swiss regions and rejects others', () => {
  assert.equal(s3EndpointForRegion('dc3-a'), 'https://s3.gva1.infomaniak.cloud');
  assert.equal(s3EndpointForRegion('dc4-a'), 'https://s3.gva2.infomaniak.cloud');
  assert.throws(() => s3EndpointForRegion('us-east-1'), /region/i);
  assert.throws(() => s3EndpointForRegion(''), /region/i);
  assert.throws(() => s3EndpointForRegion(undefined), /region/i);
});

test('validateRetentionDays defaults to 30 and enforces integer bounds 1..90', () => {
  assert.equal(validateRetentionDays(undefined), 30);
  assert.equal(validateRetentionDays(null), 30);
  assert.equal(validateRetentionDays(''), 30);
  assert.equal(validateRetentionDays(1), 1);
  assert.equal(validateRetentionDays(45), 45);
  assert.equal(validateRetentionDays(90), 90);
  assert.equal(validateRetentionDays('15'), 15);

  for (const invalid of [0, -1, 91, 1.5, NaN, Infinity, '0', '91', '15.5', 'abc', true, {}]) {
    assert.throws(() => validateRetentionDays(invalid), /retention/i, `Expected rejection for ${String(invalid)}`);
  }
});

test('createS3Client signs requests with SigV4 and handles headBucket, putObject, getObject, deleteObject', async (t) => {
  const s3 = await startMockS3(t);
  s3.buckets.set('tenant-b', { objects: new Map(), versions: [] });

  const client = createS3Client({
    endpoint: s3.endpoint,
    accessKey: ACCESS_KEY,
    secretKey: SECRET_KEY,
    signingRegion: SIGNING_REGION,
  });

  assert.equal(await client.headBucket('missing-bucket'), false);
  assert.equal(await client.headBucket('tenant-b'), true);

  const key = 'backups/2026-12-13/file with spaces & (parens)!.dump';
  const payload = Buffer.from('PGDMP-binary-\x00\xff-payload', 'latin1');
  await client.putObject('tenant-b', key, payload, {
    contentType: 'application/octet-stream',
    metadata: { sha256: 'abc123', tenant: 'societe-a' },
  });

  const fetched = await client.getObject('tenant-b', key);
  assert.deepEqual(fetched, payload);

  const stored = s3.buckets.get('tenant-b').objects.get(key);
  assert.equal(stored.metadata.sha256, 'abc123');
  assert.equal(stored.metadata.tenant, 'societe-a');

  // Verify putObject request actually carried RFC 3986 path encoding and Authorization header
  const putReq = s3.requests.find((r) => r.method === 'PUT');
  assert.equal(putReq.path, '/tenant-b/backups/2026-12-13/file%20with%20spaces%20%26%20%28parens%29%21.dump');
  assert.match(putReq.headers.authorization, /^AWS4-HMAC-SHA256 Credential=/);

  await client.deleteObject('tenant-b', key);
  await client.deleteObject('tenant-b', key); // idempotent on 404
  await assert.rejects(() => client.getObject('tenant-b', key), /404/);
});

test('ensureBucket creates bucket, sets 3 lifecycle rules with Content-MD5, and verifies retention', async (t) => {
  const s3 = await startMockS3(t);
  const client = createS3Client({ endpoint: s3.endpoint, accessKey: ACCESS_KEY, secretKey: SECRET_KEY });

  await client.ensureBucket('tenant-backups');
  assert.equal(await client.headBucket('tenant-backups'), true);

  const lifecycle = s3.buckets.get('tenant-backups').lifecycleXml;
  assert.match(lifecycle, /<ID>expire-gaia-backups<\/ID>[\s\S]*<Prefix>backups\/<\/Prefix>[\s\S]*<Status>Enabled<\/Status>[\s\S]*<Days>30<\/Days>/);
  assert.match(lifecycle, /<ID>expire-gaia-restore-staging<\/ID>[\s\S]*<Prefix>restore\/<\/Prefix>[\s\S]*<Status>Enabled<\/Status>[\s\S]*<Days>1<\/Days>/);
  assert.match(lifecycle, /<ID>abort-incomplete-multipart<\/ID>[\s\S]*<Prefix><\/Prefix>[\s\S]*<Status>Enabled<\/Status>[\s\S]*<DaysAfterInitiation>1<\/DaysAfterInitiation>/);

  const putLifecycleReq = s3.requests.find((r) => r.method === 'PUT' && r.search === '?lifecycle');
  assert.ok(putLifecycleReq, 'Expected PUT ?lifecycle request');
  assert.equal(putLifecycleReq.headers['content-md5'], createHash('md5').update(putLifecycleReq.body).digest('base64'));
  assert.ok(putLifecycleReq.headers['x-amz-content-sha256']);

  // Idempotent on BucketAlreadyOwnedByYou (409) and updates retention
  await client.ensureBucket('tenant-backups', 45);
  assert.match(s3.buckets.get('tenant-backups').lifecycleXml, /<ID>expire-gaia-backups<\/ID>[\s\S]*<Days>45<\/Days>/);
});

test('ensureBucket rejects BucketAlreadyExists (409) and tampered lifecycle verification', async (t) => {
  const s3Exists = await startMockS3(t, { conflictCode: 'BucketAlreadyExists' });
  s3Exists.buckets.set('taken', { objects: new Map(), versions: [] });
  const c1 = createS3Client({ endpoint: s3Exists.endpoint, accessKey: ACCESS_KEY, secretKey: SECRET_KEY });
  await assert.rejects(() => c1.ensureBucket('taken', 30), /BucketAlreadyExists/);

  const s3BadVerify = await startMockS3(t, {
    onRequest(req, res, { url }) {
      if (req.method === 'GET' && url.searchParams.has('lifecycle')) {
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end('<LifecycleConfiguration><Rule><ID>expire-gaia-backups</ID><Status>Disabled</Status><Expiration><Days>30</Days></Expiration></Rule></LifecycleConfiguration>');
        return true;
      }
      return false;
    },
  });
  const c2 = createS3Client({ endpoint: s3BadVerify.endpoint, accessKey: ACCESS_KEY, secretKey: SECRET_KEY });
  await assert.rejects(() => c2.ensureBucket('b1', 30), /lifecycle/i);

  const badLifecycleCases = [
    {
      label: 'missing expire-gaia-restore-staging',
      xml: '<LifecycleConfiguration><Rule><ID>expire-gaia-backups</ID><Status>Enabled</Status><Expiration><Days>30</Days></Expiration></Rule><Rule><ID>abort-incomplete-multipart</ID><Status>Enabled</Status><AbortIncompleteMultipartUpload><DaysAfterInitiation>1</DaysAfterInitiation></AbortIncompleteMultipartUpload></Rule></LifecycleConfiguration>',
    },
    {
      label: 'disabled expire-gaia-restore-staging',
      xml: '<LifecycleConfiguration><Rule><ID>expire-gaia-backups</ID><Status>Enabled</Status><Expiration><Days>30</Days></Expiration></Rule><Rule><ID>expire-gaia-restore-staging</ID><Status>Disabled</Status><Expiration><Days>1</Days></Expiration></Rule><Rule><ID>abort-incomplete-multipart</ID><Status>Enabled</Status><AbortIncompleteMultipartUpload><DaysAfterInitiation>1</DaysAfterInitiation></AbortIncompleteMultipartUpload></Rule></LifecycleConfiguration>',
    },
    {
      label: 'wrong days on expire-gaia-restore-staging',
      xml: '<LifecycleConfiguration><Rule><ID>expire-gaia-backups</ID><Status>Enabled</Status><Expiration><Days>30</Days></Expiration></Rule><Rule><ID>expire-gaia-restore-staging</ID><Status>Enabled</Status><Expiration><Days>2</Days></Expiration></Rule><Rule><ID>abort-incomplete-multipart</ID><Status>Enabled</Status><AbortIncompleteMultipartUpload><DaysAfterInitiation>1</DaysAfterInitiation></AbortIncompleteMultipartUpload></Rule></LifecycleConfiguration>',
    },
    {
      label: 'missing abort-incomplete-multipart',
      xml: '<LifecycleConfiguration><Rule><ID>expire-gaia-backups</ID><Status>Enabled</Status><Expiration><Days>30</Days></Expiration></Rule><Rule><ID>expire-gaia-restore-staging</ID><Status>Enabled</Status><Expiration><Days>1</Days></Expiration></Rule></LifecycleConfiguration>',
    },
    {
      label: 'disabled abort-incomplete-multipart',
      xml: '<LifecycleConfiguration><Rule><ID>expire-gaia-backups</ID><Status>Enabled</Status><Expiration><Days>30</Days></Expiration></Rule><Rule><ID>expire-gaia-restore-staging</ID><Status>Enabled</Status><Expiration><Days>1</Days></Expiration></Rule><Rule><ID>abort-incomplete-multipart</ID><Status>Disabled</Status><AbortIncompleteMultipartUpload><DaysAfterInitiation>1</DaysAfterInitiation></AbortIncompleteMultipartUpload></Rule></LifecycleConfiguration>',
    },
    {
      label: 'wrong days on abort-incomplete-multipart',
      xml: '<LifecycleConfiguration><Rule><ID>expire-gaia-backups</ID><Status>Enabled</Status><Expiration><Days>30</Days></Expiration></Rule><Rule><ID>expire-gaia-restore-staging</ID><Status>Enabled</Status><Expiration><Days>1</Days></Expiration></Rule><Rule><ID>abort-incomplete-multipart</ID><Status>Enabled</Status><AbortIncompleteMultipartUpload><DaysAfterInitiation>7</DaysAfterInitiation></AbortIncompleteMultipartUpload></Rule></LifecycleConfiguration>',
    },
  ];
  for (const { label, xml } of badLifecycleCases) {
    const mock = await startMockS3(t, {
      onRequest(req, res, { url }) {
        if (req.method === 'GET' && url.searchParams.has('lifecycle')) {
          res.writeHead(200, { 'content-type': 'application/xml' });
          res.end(xml);
          return true;
        }
        return false;
      },
    });
    const client = createS3Client({ endpoint: mock.endpoint, accessKey: ACCESS_KEY, secretKey: SECRET_KEY });
    await assert.rejects(() => client.ensureBucket('b1', 30), /lifecycle/i, `Expected rejection for ${label}`);
  }
});

test('listObjects paginates with NextContinuationToken and decodes XML entities', async (t) => {
  const s3 = await startMockS3(t, { maxKeysPerList: 2 });
  const client = createS3Client({ endpoint: s3.endpoint, accessKey: ACCESS_KEY, secretKey: SECRET_KEY });
  await client.ensureBucket('listed');

  await client.putObject('listed', 'backups/a&b.dump', Buffer.from('1'));
  await client.putObject('listed', 'backups/c<d>.dump', Buffer.from('22'));
  await client.putObject('listed', 'backups/e"f\'g.dump', Buffer.from('333'));
  await client.putObject('listed', 'other/ignore.txt', Buffer.from('4444'));

  const listed = await client.listObjects('listed', 'backups/');
  assert.deepEqual(
    listed.map((o) => ({ key: o.key, size: o.size, lastModified: o.lastModified })),
    [
      { key: 'backups/a&b.dump', size: 1, lastModified: '2026-12-13T12:00:00.000Z' },
      { key: 'backups/c<d>.dump', size: 2, lastModified: '2026-12-13T12:00:00.000Z' },
      { key: 'backups/e"f\'g.dump', size: 3, lastModified: '2026-12-13T12:00:00.000Z' },
    ],
  );
  const listCalls = s3.requests.filter((r) => r.method === 'GET' && r.search.includes('list-type=2'));
  assert.equal(listCalls.length, 2);
});

test('deleteBucket removes all objects and versions or is a no-op if bucket is absent', async (t) => {
  const s3 = await startMockS3(t);
  const client = createS3Client({ endpoint: s3.endpoint, accessKey: ACCESS_KEY, secretKey: SECRET_KEY });

  await client.deleteBucket('non-existent'); // no-op

  await client.ensureBucket('to-delete');
  await client.putObject('to-delete', 'backups/1.dump', Buffer.from('one'));
  await client.putObject('to-delete', 'backups/2.dump', Buffer.from('two'));
  s3.buckets.get('to-delete').versions.push(
    { key: 'backups/1.dump', versionId: 'v1', isDeleteMarker: false, lastModified: '2026-12-13T12:00:00.000Z' },
    { key: 'backups/1.dump', versionId: 'dm1', isDeleteMarker: true, lastModified: '2026-12-13T12:01:00.000Z' },
  );

  await client.deleteBucket('to-delete');
  assert.equal(await client.headBucket('to-delete'), false);
});

test('presignGetUrl produces a valid SigV4 query-authenticated GET URL within 60..3600 seconds', async (t) => {
  const s3 = await startMockS3(t);
  const client = createS3Client({ endpoint: s3.endpoint, accessKey: ACCESS_KEY, secretKey: SECRET_KEY });
  await client.ensureBucket('presign-b');
  const data = Buffer.from('restore-artifact-bytes');
  await client.putObject('presign-b', 'restore/stage (1).dump', data);

  const signedUrl = client.presignGetUrl('presign-b', 'restore/stage (1).dump', 900);
  const parsed = new URL(signedUrl);
  assert.equal(parsed.pathname, '/presign-b/restore/stage%20%281%29.dump');
  assert.equal(parsed.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.equal(parsed.searchParams.get('X-Amz-Expires'), '900');
  assert.equal(parsed.searchParams.get('X-Amz-SignedHeaders'), 'host');
  assert.match(parsed.searchParams.get('X-Amz-Signature') ?? '', /^[0-9a-f]{64}$/);

  const res = await fetch(signedUrl);
  assert.equal(res.status, 200);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), data);

  for (const bad of [59, 3601, 120.5, NaN, '900']) {
    assert.throws(() => client.presignGetUrl('presign-b', 'k', bad), /expiresSeconds|60\.\.3600/i);
  }
});
