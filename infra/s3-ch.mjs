import { createHash, createHmac } from 'node:crypto';

const S3_ENDPOINTS = {
  'dc3-a': 'https://s3.gva1.infomaniak.cloud',
  'dc4-a': 'https://s3.gva2.infomaniak.cloud',
};

const DEFAULT_RETENTION_DAYS = 30;
const MIN_RETENTION_DAYS = 1;
const MAX_RETENTION_DAYS = 90;

/**
 * Return the Infomaniak Object Storage endpoint URL for a supported Swiss region.
 * @param {string} region
 * @returns {string}
 */
export function s3EndpointForRegion(region) {
  if (typeof region !== 'string' || !Object.hasOwn(S3_ENDPOINTS, region)) {
    throw new Error(`Unsupported Swiss S3 region "${String(region)}": expected dc3-a or dc4-a.`);
  }
  return S3_ENDPOINTS[region];
}

/**
 * Validate backup retention in days (integer in 1..90, defaulting to 30).
 * @param {number|string|null|undefined} days
 * @returns {number}
 */
export function validateRetentionDays(days) {
  if (days === undefined || days === null || days === '') return DEFAULT_RETENTION_DAYS;
  let parsed;
  if (typeof days === 'number') {
    parsed = days;
  } else if (typeof days === 'string' && /^-?\d+$/.test(days.trim())) {
    parsed = Number(days.trim());
  } else {
    throw new Error(`Invalid retention days "${String(days)}": expected an integer between ${MIN_RETENTION_DAYS} and ${MAX_RETENTION_DAYS}.`);
  }
  if (!Number.isInteger(parsed) || parsed < MIN_RETENTION_DAYS || parsed > MAX_RETENTION_DAYS) {
    throw new Error(`Invalid retention days ${parsed}: expected an integer between ${MIN_RETENTION_DAYS} and ${MAX_RETENTION_DAYS}.`);
  }
  return parsed;
}

function encodeRfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, data) {
  return createHmac('sha256', key).update(data).digest();
}

function signingKey(secretKey, dateStamp, signingRegion) {
  const kDate = hmacSha256(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, signingRegion);
  const kService = hmacSha256(kRegion, 's3');
  return hmacSha256(kService, 'aws4_request');
}

function formatAmzDate(now = new Date()) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}

function canonicalUriFor(bucket, key = '') {
  if (!bucket || typeof bucket !== 'string') throw new Error('S3 bucket name is required.');
  const base = `/${encodeRfc3986(bucket)}`;
  if (!key) return base;
  const encodedKey = String(key).split('/').map(encodeRfc3986).join('/');
  return `${base}/${encodedKey}`;
}

function formatQuery(queryEntries = []) {
  const canonical = queryEntries
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v ?? '')])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const raw = queryEntries
    .map(([k, v]) => (v === null ? encodeRfc3986(k) : `${encodeRfc3986(k)}=${encodeRfc3986(v)}`))
    .join('&');
  return { canonical, raw };
}

function computeSignature({ method, canonicalUri, canonicalQuery, headers, payloadHash, secretKey, signingRegion, amzDate, dateStamp }) {
  const normalized = Object.entries(headers)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([name, value]) => [name.toLowerCase(), String(value).trim().replace(/\s+/g, ' ')])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const signedHeaders = normalized.map(([name]) => name).join(';');
  const canonicalHeaders = normalized.map(([name, value]) => `${name}:${value}\n`).join('');
  const canonicalRequest = [method, canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${signingRegion}/s3/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
  const key = signingKey(secretKey, dateStamp, signingRegion);
  const signature = createHmac('sha256', key).update(stringToSign).digest('hex');
  return { scope, signedHeaders, signature };
}

function signRequest(params) {
  const { scope, signedHeaders, signature } = computeSignature(params);
  return `AWS4-HMAC-SHA256 Credential=${params.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

function xmlErrorCode(bodyText) {
  return /<Code>([^<]+)<\/Code>/.exec(bodyText)?.[1];
}

function xmlErrorDetail(bodyText) {
  const code = xmlErrorCode(bodyText);
  const message = /<Message>([^<]+)<\/Message>/.exec(bodyText)?.[1];
  return [code, message].filter(Boolean).join(': ');
}

function buildLifecycleXml(days) {
  return [
    '<LifecycleConfiguration>',
    '  <Rule>',
    '    <ID>expire-gaia-backups</ID>',
    '    <Filter><Prefix>backups/</Prefix></Filter>',
    '    <Status>Enabled</Status>',
    `    <Expiration><Days>${days}</Days></Expiration>`,
    '  </Rule>',
    '  <Rule>',
    '    <ID>expire-gaia-restore-staging</ID>',
    '    <Filter><Prefix>restore/</Prefix></Filter>',
    '    <Status>Enabled</Status>',
    '    <Expiration><Days>1</Days></Expiration>',
    '  </Rule>',
    '  <Rule>',
    '    <ID>abort-incomplete-multipart</ID>',
    '    <Filter><Prefix></Prefix></Filter>',
    '    <Status>Enabled</Status>',
    '    <AbortIncompleteMultipartUpload><DaysAfterInitiation>1</DaysAfterInitiation></AbortIncompleteMultipartUpload>',
    '  </Rule>',
    '</LifecycleConfiguration>',
  ].join('\n');
}

function decodeXmlEntities(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entity) => {
    if (entity === 'amp') return '&';
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";
    if (entity.startsWith('#x')) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    return String.fromCodePoint(parseInt(entity.slice(1), 10));
  });
}

function xmlTag(block, tag) {
  const raw = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(block)?.[1]?.trim();
  return raw === undefined ? undefined : decodeXmlEntities(raw);
}

function xmlBlocks(xml, tag) {
  return [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
}

function requireEnabledLifecycleRule(rules, id) {
  const rule = rules.find((candidate) => xmlTag(candidate, 'ID') === id);
  if (!rule) {
    throw new Error(`S3 lifecycle verification failed: missing ${id} rule.`);
  }
  const status = xmlTag(rule, 'Status');
  if (status !== 'Enabled') {
    throw new Error(`S3 lifecycle verification failed: ${id} status is "${status ?? 'missing'}", expected Enabled.`);
  }
  return rule;
}

function verifyLifecycleXml(xml, expectedDays) {
  const rules = xmlBlocks(xml, 'Rule');
  const checks = [
    { id: 'expire-gaia-backups', container: 'Expiration', field: 'Days', expected: expectedDays, max: MAX_RETENTION_DAYS },
    { id: 'expire-gaia-restore-staging', container: 'Expiration', field: 'Days', expected: 1 },
    { id: 'abort-incomplete-multipart', container: 'AbortIncompleteMultipartUpload', field: 'DaysAfterInitiation', expected: 1 },
  ];
  for (const { id, container, field, expected, max } of checks) {
    const rule = requireEnabledLifecycleRule(rules, id);
    const section = xmlTag(rule, container) ?? '';
    const valueText = xmlTag(section, field);
    const value = valueText && /^\d+$/.test(valueText) ? Number(valueText) : NaN;
    if (!Number.isInteger(value) || (max !== undefined && value > max) || value !== expected) {
      const bound = max !== undefined ? ` (<= ${max})` : '';
      throw new Error(`S3 lifecycle verification failed: ${id} ${field} is "${valueText ?? 'missing'}", expected ${expected}${bound}.`);
    }
  }
}

/**
 * Create a minimal, dependency-free path-style S3 client using AWS SigV4.
 * @param {{ endpoint?: string, region?: string, accessKey: string, secretKey: string, signingRegion?: string }} config
 */
export function createS3Client({
  endpoint,
  region,
  accessKey,
  secretKey,
  signingRegion = process.env.GAIA_CH_S3_SIGNING_REGION || 'us-east-1',
} = {}) {
  if (!accessKey || typeof accessKey !== 'string') throw new Error('S3 accessKey is required.');
  if (!secretKey || typeof secretKey !== 'string') throw new Error('S3 secretKey is required.');

  const resolvedEndpoint = (endpoint || s3EndpointForRegion(region)).replace(/\/+$/, '');
  const parsedEndpoint = new URL(resolvedEndpoint);
  if (!['http:', 'https:'].includes(parsedEndpoint.protocol)) {
    throw new Error(`Invalid S3 endpoint protocol "${parsedEndpoint.protocol}".`);
  }
  const host = parsedEndpoint.host;

  async function request({ method, bucket, key = '', query = [], headers = {}, body }) {
    const bodyBuffer = body === undefined ? Buffer.alloc(0) : (Buffer.isBuffer(body) ? body : Buffer.from(body));
    const payloadHash = sha256Hex(bodyBuffer);
    const { amzDate, dateStamp } = formatAmzDate();
    const canonicalUri = canonicalUriFor(bucket, key);
    const { canonical: canonicalQuery, raw: rawQuery } = formatQuery(query);
    const signedInputHeaders = {
      host,
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      ...headers,
    };
    const authorization = signRequest({
      method,
      canonicalUri,
      canonicalQuery,
      headers: signedInputHeaders,
      payloadHash,
      accessKey,
      secretKey,
      signingRegion,
      amzDate,
      dateStamp,
    });
    const url = `${resolvedEndpoint}${canonicalUri}${rawQuery ? `?${rawQuery}` : ''}`;
    return fetch(url, {
      method,
      headers: { ...signedInputHeaders, authorization },
      body: method === 'GET' || method === 'HEAD' || method === 'DELETE' ? undefined : bodyBuffer,
    });
  }

  async function assertOk(res, operation) {
    if (res.ok) return res;
    const text = await res.text().catch(() => '');
    const detail = xmlErrorDetail(text) || text.slice(0, 300);
    throw new Error(`S3 ${operation} failed (${res.status})${detail ? `: ${detail}` : ''}`);
  }

  return {
    async ensureBucket(bucket, retentionDays) {
      const days = validateRetentionDays(retentionDays);
      const createRes = await request({ method: 'PUT', bucket });
      if (![200, 204].includes(createRes.status)) {
        const text = await createRes.text().catch(() => '');
        const code = xmlErrorCode(text);
        if (!(createRes.status === 409 && code === 'BucketAlreadyOwnedByYou')) {
          const detail = xmlErrorDetail(text) || text.slice(0, 300);
          throw new Error(`S3 PUT /${bucket} failed (${createRes.status})${detail ? `: ${detail}` : ''}`);
        }
      }

      const lifecycleBody = Buffer.from(buildLifecycleXml(days), 'utf8');
      const contentMd5 = createHash('md5').update(lifecycleBody).digest('base64');
      const putLifecycleRes = await request({
        method: 'PUT',
        bucket,
        query: [['lifecycle', null]],
        headers: {
          'content-type': 'application/xml',
          'content-md5': contentMd5,
        },
        body: lifecycleBody,
      });
      await assertOk(putLifecycleRes, `PUT /${bucket}?lifecycle`);

      const getLifecycleRes = await request({
        method: 'GET',
        bucket,
        query: [['lifecycle', null]],
      });
      await assertOk(getLifecycleRes, `GET /${bucket}?lifecycle`);
      verifyLifecycleXml(await getLifecycleRes.text(), days);
    },

    async headBucket(bucket) {
      const res = await request({ method: 'HEAD', bucket });
      if (res.status === 200) return true;
      if (res.status === 404) return false;
      throw new Error(`S3 HEAD /${bucket} failed (${res.status})`);
    },

    async putObject(bucket, key, bodyBuffer, { contentType = 'application/octet-stream', metadata = {} } = {}) {
      const metaHeaders = {};
      for (const [k, v] of Object.entries(metadata)) {
        const headerName = `x-amz-meta-${k.toLowerCase()}`;
        const value = String(v);
        if (/[\r\n]/.test(headerName) || /[\r\n]/.test(value)) {
          throw new Error(`Invalid metadata header "${k}"`);
        }
        metaHeaders[headerName] = value;
      }
      const res = await request({
        method: 'PUT',
        bucket,
        key,
        headers: { 'content-type': contentType, ...metaHeaders },
        body: bodyBuffer,
      });
      await assertOk(res, `PUT /${bucket}/${key}`);
    },

    async getObject(bucket, key) {
      const res = await request({ method: 'GET', bucket, key });
      await assertOk(res, `GET /${bucket}/${key}`);
      return Buffer.from(await res.arrayBuffer());
    },

    async listObjects(bucket, prefix = '') {
      const results = [];
      let continuationToken;
      for (;;) {
        const query = [['list-type', '2'], ['prefix', prefix]];
        if (continuationToken) query.push(['continuation-token', continuationToken]);
        const res = await request({ method: 'GET', bucket, query });
        await assertOk(res, `GET /${bucket}?list-type=2`);
        const xml = await res.text();
        for (const block of xmlBlocks(xml, 'Contents')) {
          const key = xmlTag(block, 'Key');
          const lastModified = xmlTag(block, 'LastModified') ?? '';
          const size = Number(xmlTag(block, 'Size') ?? '0');
          if (key !== undefined) results.push({ key, lastModified, size });
        }
        const truncated = xmlTag(xml, 'IsTruncated') === 'true';
        const nextToken = xmlTag(xml, 'NextContinuationToken');
        if (!truncated || !nextToken) break;
        continuationToken = nextToken;
      }
      return results;
    },

    async deleteObject(bucket, key, versionId) {
      const query = versionId ? [['versionId', versionId]] : [];
      const res = await request({ method: 'DELETE', bucket, key, query });
      if ([200, 204, 404].includes(res.status)) return;
      await assertOk(res, `DELETE /${bucket}/${key}`);
    },

    async deleteBucket(bucket) {
      if (!(await this.headBucket(bucket))) return;

      for (const obj of await this.listObjects(bucket, '')) {
        await this.deleteObject(bucket, obj.key);
      }

      let keyMarker;
      let versionIdMarker;
      for (;;) {
        const query = [['versions', null]];
        if (keyMarker) query.push(['key-marker', keyMarker]);
        if (versionIdMarker) query.push(['version-id-marker', versionIdMarker]);
        const res = await request({ method: 'GET', bucket, query });
        if (res.status === 404) return;
        await assertOk(res, `GET /${bucket}?versions`);
        const xml = await res.text();
        for (const block of [...xmlBlocks(xml, 'Version'), ...xmlBlocks(xml, 'DeleteMarker')]) {
          const key = xmlTag(block, 'Key');
          const versionId = xmlTag(block, 'VersionId');
          if (key !== undefined && versionId !== undefined) {
            await this.deleteObject(bucket, key, versionId);
          }
        }
        const truncated = xmlTag(xml, 'IsTruncated') === 'true';
        const nextKey = xmlTag(xml, 'NextKeyMarker');
        const nextVersion = xmlTag(xml, 'NextVersionIdMarker');
        if (!truncated || !nextKey) break;
        keyMarker = nextKey;
        versionIdMarker = nextVersion;
      }

      const deleteRes = await request({ method: 'DELETE', bucket });
      if ([200, 204, 404].includes(deleteRes.status)) return;
      await assertOk(deleteRes, `DELETE /${bucket}`);
    },

    presignGetUrl(bucket, key, expiresSeconds = 1800) {
      if (!Number.isInteger(expiresSeconds) || expiresSeconds < 60 || expiresSeconds > 3600) {
        throw new Error(`Invalid presign expiresSeconds "${String(expiresSeconds)}": expected integer in 60..3600.`);
      }
      if (!key || typeof key !== 'string') throw new Error('S3 object key is required for presignGetUrl.');
      const { amzDate, dateStamp } = formatAmzDate();
      const canonicalUri = canonicalUriFor(bucket, key);
      const scope = `${dateStamp}/${signingRegion}/s3/aws4_request`;
      const queryEntries = [
        ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
        ['X-Amz-Credential', `${accessKey}/${scope}`],
        ['X-Amz-Date', amzDate],
        ['X-Amz-Expires', String(expiresSeconds)],
        ['X-Amz-SignedHeaders', 'host'],
      ];
      const { canonical: canonicalQuery } = formatQuery(queryEntries);
      const { signature } = computeSignature({
        method: 'GET',
        canonicalUri,
        canonicalQuery,
        headers: { host },
        payloadHash: 'UNSIGNED-PAYLOAD',
        secretKey,
        signingRegion,
        amzDate,
        dateStamp,
      });
      return `${resolvedEndpoint}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
    },
  };
}
