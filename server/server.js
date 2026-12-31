'use strict';

const CLOTHSY_BASE = 'https://api.clothsyai.fabricvton.com/api/v1';
const POLL_INTERVAL = 2500;
const TRYON_TIMEOUT = 90000;

const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const ROOT = path.resolve(__dirname, '..');
const MAX_IMAGE = 4 * 1024 * 1024;
const MAX_BODY = MAX_IMAGE + 64 * 1024;
const HOUR = 3600000;
const rates = new Map();
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png'
};

function publicUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

const clothsyErrors = {
  CONSENT_REQUIRED: [400, 'Confirm consent before starting a try-on.'],
  PERSON_PHOTO_REJECTED: [422, 'The person photo was rejected. Choose a clear, front-facing photo of an adult.'],
  GARMENT_REJECTED: [422, 'The garment photo was rejected. Please choose another piece.'],
  IMAGE_TOO_LARGE: [413, 'The image is too large. Try a smaller photo.'],
  UNSUPPORTED_IMAGE: [415, 'Choose a supported JPEG or PNG photo.'],
  INSUFFICIENT_CREDITS: [503, 'Live try-ons are out of credits. Please try again later.'],
  RATE_LIMITED: [429, 'Clothsy AI is limiting requests. Please try again later.']
};

function clientError(status, message) {
  return Object.assign(new Error(message), { status });
}

function throwClothsyError(data, status, retryAfter) {
  const code = data?.code || data?.error?.code || data?.message;
  const friendly = Object.hasOwn(clothsyErrors, code) ? clothsyErrors[code]
    : status === 429 ? clothsyErrors.RATE_LIMITED : null;
  if (!friendly) throw new Error('Clothsy could not complete the request.');
  const error = clientError(...friendly);
  if (error.status === 429 && retryAfter) error.retryAfter = retryAfter;
  throw error;
}

async function clothsyRequest(endpoint, key, options) {
  const response = await fetch(CLOTHSY_BASE + endpoint, {
    ...options,
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + key, ...options.headers }
  });
  const data = await response.json().catch(() => null);
  const retryAfter = response.headers.get('Retry-After');
  if (!response.ok || data?.status === 'failed') throwClothsyError(data, response.status, retryAfter);
  if (!data) throw new Error('Clothsy returned an invalid response.');
  return { data, status: response.status };
}

async function uploadImage(key, image, name, signal) {
  const form = new FormData();
  form.append('file', image, name + (image.type === 'image/png' ? '.png' : '.jpg'));
  const { data } = await clothsyRequest('/images', key, {
    method: 'POST', body: form, signal
  });
  if (!data.id) throw new Error('Clothsy upload did not return an image ID.');
  return data.id;
}

async function generateTryOn({ key, person, personUrl, listingId, title }) {
  if (!/^g[0-9]+$/.test(listingId)) throw new Error('Invalid listing ID.');
  const garment = await localPhoto('garments', listingId);
  const uploadSignal = AbortSignal.timeout(30000);
  const personSource = person ? { personImageId: await uploadImage(key, person, 'person', uploadSignal) }
    : { personImageUrl: personUrl };
  const garmentImageId = await uploadImage(key, garment, listingId, uploadSignal);
  const signal = AbortSignal.timeout(TRYON_TIMEOUT);
  const initial = await clothsyRequest('/tryons/sync', key, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ ...personSource, garmentImageId, title, consent: true }),
    signal
  });
  if (initial.status === 200 && initial.data.status === 'success') {
    const result = publicUrl(initial.data.resultUrl);
    if (result) return result;
  }
  if (initial.status !== 202 || initial.data.status !== 'pending' || !initial.data.id) {
    throw new Error('Clothsy did not return a result or pending job.');
  }
  // Poll the documented endpoint on the configured host using the returned ID.
  while (true) {
    await delay(POLL_INTERVAL, undefined, { signal });
    const { data } = await clothsyRequest('/tryons/' + encodeURIComponent(initial.data.id), key, { signal });
    if (data.status === 'pending') continue;
    const result = data.status === 'success' && publicUrl(data.resultUrl);
    if (result) return result;
    throw new Error('Clothsy did not return a valid result.');
  }
}

async function localPhoto(directory, id) {
  const bytes = await readFile(path.join(ROOT, 'data', directory, id + '.jpg'));
  return new Blob([bytes], { type: 'image/jpeg' });
}

async function readForm(req) {
  const contentType = req.headers['content-type'] || '';
  if (!/^multipart\/form-data\s*;/i.test(contentType)) {
    throw clientError(415, 'Expected multipart/form-data.');
  }
  if (Number(req.headers['content-length']) > MAX_BODY) {
    req.resume();
    throw clientError(413, 'Choose an image up to 4 MB.');
  }
  const chunks = [];
  let length = 0;
  // Leave the socket open long enough to respond if a streamed body is too large.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > MAX_BODY) {
      req.resume();
      throw clientError(413, 'Choose an image up to 4 MB.');
    }
    chunks.push(chunk);
  }
  try {
    return await new Response(Buffer.concat(chunks, length), {
      headers: { 'Content-Type': contentType }
    }).formData();
  } catch { throw clientError(400, 'Invalid multipart form.'); }
}

async function validate(form) {
  if (form.get('consent') !== 'true') throw clientError(400, 'Consent is required.');
  const listingId = form.get('listingId');
  const modelId = form.get('modelId');
  let person = form.get('person');
  const listings = JSON.parse(await readFile(path.join(ROOT, 'data', 'listings.json'), 'utf8'));
  const listing = listings.find(entry => entry.id === listingId);
  if (!listing) throw clientError(400, 'Choose a valid listing.');
  if (person === null) {
    const models = JSON.parse(await readFile(path.join(ROOT, 'data', 'models.json'), 'utf8'));
    if (!models.some(model => model.id === modelId)) throw clientError(400, 'Choose a model or upload a photo.');
    person = await localPhoto('models', modelId);
  } else {
    if (!(person instanceof Blob) || modelId !== null) throw clientError(400, 'Provide one photo source.');
    if (person.size > MAX_IMAGE) throw clientError(413, 'Choose an image up to 4 MB.');
    const bytes = Buffer.from(await person.slice(0, 8).arrayBuffer());
    const jpeg = person.type === 'image/jpeg' && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
    const png = person.type === 'image/png' && bytes.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (!jpeg && !png) throw clientError(415, 'Choose a JPEG or PNG image.');
  }
  return { person, listingId, title: listing.title };
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function checkRate(req, res) {
  const now = Date.now();
  const ip = req.socket.remoteAddress || 'unknown';
  for (const [address, record] of rates) {
    if (record.until <= now) rates.delete(address);
  }
  const record = rates.get(ip) || { count: 0, until: now + HOUR };
  if (record.count >= 5) {
    res.setHeader('Retry-After', Math.ceil((record.until - now) / 1000));
    throw clientError(429, 'Try-on limit reached. Try again later.');
  }
  record.count++;
  rates.set(ip, record);
}

async function serveStatic(req, res, pathname) {
  const asset = pathname === '/' ? '/index.html' : pathname;
  if (asset === '/config.js' && process.env.CLOTHSY_API_KEY) {
    res.writeHead(200, { 'Content-Type': types['.js'], 'Cache-Control': 'no-store' });
    return res.end(req.method === 'HEAD' ? undefined :
      "window.THRIFT_MIRROR_API = location.origin;");
  }
  const publicFile = /^\/(?:index\.html|styles\.css|app\.js|config\.js|README\.md|LICENSE|PROGRESS\.md|data\/(?:listings|models|results)\.json|data\/(?:garments|models|results)\/[\w-]+\.(?:jpe?g|png))$/i;
  if (!publicFile.test(asset)) return json(res, 404, { error: 'Not found.' });
  try {
    const data = await readFile(path.join(ROOT, asset));
    res.writeHead(200, {
      'Content-Type': types[path.extname(asset).toLowerCase()] || 'text/plain; charset=utf-8',
      'Content-Length': data.length
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch { json(res, 404, { error: 'Not found.' }); }
}

function createServer() {
  return http.createServer({ requestTimeout: 30000 }, async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (pathname === '/health' && req.method === 'GET') return json(res, 200, { ok: true });
      if (pathname !== '/tryon') {
        if (['GET', 'HEAD'].includes(req.method)) return await serveStatic(req, res, pathname);
        return json(res, 405, { error: 'Method not allowed.' });
      }

      const origin = req.headers.origin;
      const allowed = process.env.CORS_ORIGIN;
      const origins = allowed ? allowed.split(',').map(value => value.trim()) : [];
      if (origin) {
        res.setHeader('Vary', 'Origin');
        const forwardedProto = process.env.TRUST_PROXY === 'true' && req.headers['x-forwarded-proto'];
        const ownOrigin = (forwardedProto === 'https' || req.socket.encrypted ? 'https://' : 'http://') + req.headers.host;
        if (origin !== ownOrigin && !origins.includes('*') && !origins.includes(origin)) {
          throw clientError(403, 'This origin is not allowed.');
        }
        res.setHeader('Access-Control-Allow-Origin', origins.includes('*') ? '*' : origin);
      }
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
      if (req.method === 'OPTIONS') {
        res.writeHead(204).end();
        return;
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed.' });
      checkRate(req, res);
      const input = await validate(await readForm(req));
      const key = process.env.CLOTHSY_API_KEY;
      if (!key) throw clientError(503, 'Live try-on is not configured.');
      const resultUrl = await generateTryOn({ key, ...input });
      json(res, 200, { resultUrl });
    } catch (error) {
      if (error.retryAfter) res.setHeader('Retry-After', error.retryAfter);
      if (error.status) return json(res, error.status, { error: error.message });
      json(res, 502, { error: 'Try-on failed. Please try again.' });
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8787);
  createServer().listen(port, () => console.log('Thrift Mirror listening on port ' + port));
}

module.exports = { generateTryOn, createServer, localPhoto };
