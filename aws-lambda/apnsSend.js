// Notifications for Cinema Roll's iOS shell (ios/, docs/ios-shell.md), sent
// straight to Apple over HTTP/2 with token auth; no library.
//
// The shell is a web view, and a web view has no Push API, so the phone
// running it can't hold a web-push subscription. It registers with Apple
// instead and the page stores `{ apns: <device token>, sandbox }` beside the
// account's web subscriptions (`{topKey}/push/subscriptions/<id>`). Both push
// Lambdas' sendToAccount hand such a row here with the SAME payload string
// they give web-push, so every notification, its wording, its tag and its
// icon number are decided in one place and only the last hop differs.
//
// Needs APNS_KEY (the .p8's text, newlines as \n), APNS_KEY_ID and
// APNS_TEAM_ID in the Lambda's environment; without them a row is skipped
// with one warning. The key is the team's (it serves every app of Matt's).
const crypto = require('crypto');
const http2 = require('http2');

const TOPIC = 'com.mattgrosso.cinemaroll';
const SEND_TIMEOUT_MS = 10000;

const credentials = (env = process.env) => (env.APNS_KEY && env.APNS_KEY_ID
  ? { key: env.APNS_KEY.replace(/\\n/g, '\n'), keyId: env.APNS_KEY_ID, teamId: env.APNS_TEAM_ID || 'JG7W3UB3DT' }
  : null);

let jwt = null;
const bearer = ({ keyId, teamId, key }, now = Date.now()) => {
  // Apple wants the token refreshed within the hour and not more than every 20 minutes.
  if (jwt && jwt.keyId === keyId && now - jwt.at < 40 * 60000) return jwt.value;
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = enc({ alg: 'ES256', kid: keyId });
  const body = enc({ iss: teamId, iat: Math.floor(now / 1000) });
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  jwt = { value: `${head}.${body}.${sig}`, at: now, keyId };
  return jwt.value;
};

/**
 * Apple's body for one of our web-push payload strings
 * (`{ notification: { title, body, navigate, tag, app_badge } }`). Pure.
 * `navigate` rides along for the shell to open on a tap; the tag groups and
 * replaces like the web one. Null when there is nothing to show.
 */
const apnsBody = (payload) => {
  let parsed = null;
  try { parsed = typeof payload === 'string' ? JSON.parse(payload) : payload; } catch { return null; }
  const n = parsed && parsed.notification;
  if (!n || !n.title) return null;
  const aps = { alert: { title: n.title, body: n.body || '' }, sound: 'default' };
  if (n.tag) aps['thread-id'] = String(n.tag);
  if (typeof n.app_badge === 'number') aps.badge = n.app_badge;
  return { aps, navigate: n.navigate || '/', tag: n.tag || null };
};

/** A device token Apple will never deliver to again. */
const isDeadToken = ({ status, reason }) => status === 410 || (status === 400 && reason === 'BadDeviceToken');

const post = ({ deviceToken, sandbox, body, collapseId, creds }) => new Promise((resolve) => {
  let settled = false;
  const done = (result) => { if (!settled) { settled = true; resolve(result); } };
  let client;
  try {
    client = http2.connect(sandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com');
  } catch (error) {
    done({ status: 0, reason: error.message });
    return;
  }
  const timer = setTimeout(() => { try { client.destroy(); } catch { /* gone */ } done({ status: 0, reason: 'timeout' }); }, SEND_TIMEOUT_MS);
  const finish = (result) => { clearTimeout(timer); try { client.close(); } catch { /* gone */ } done(result); };
  client.on('error', (error) => finish({ status: 0, reason: error.message }));
  const req = client.request({
    ':method': 'POST',
    ':path': `/3/device/${deviceToken}`,
    authorization: `bearer ${bearer(creds)}`,
    'apns-topic': TOPIC,
    'apns-push-type': 'alert',
    'apns-priority': '10',
    'apns-expiration': String(Math.floor(Date.now() / 1000) + 24 * 3600),
    ...(collapseId ? { 'apns-collapse-id': String(collapseId).slice(0, 64) } : {})
  });
  let status = 0;
  let data = '';
  req.on('response', (headers) => { status = headers[':status']; });
  req.on('data', (chunk) => { data += chunk; });
  req.on('end', () => {
    let reason = '';
    try { reason = JSON.parse(data || '{}').reason || ''; } catch { /* not JSON */ }
    finish({ status, reason });
  });
  req.on('error', (error) => finish({ status: 0, reason: error.message }));
  req.end(JSON.stringify(body));
});

let warnedNoKey = false;

/**
 * Send one web-push payload string to one shell row. Resolves
 * `{ delivered, dead, status, reason }`; never throws. `send` is injectable
 * for the tests.
 */
const sendToShell = async (sub, payload, { env = process.env, send = post } = {}) => {
  const body = apnsBody(payload);
  if (!body || !sub || !/^[0-9a-f]{32,}$/i.test(String(sub.apns || ''))) return { delivered: false, dead: false, status: 0, reason: 'nothing to send' };
  const creds = credentials(env);
  if (!creds) {
    if (!warnedNoKey) console.warn('APNs key not configured: the iOS shell gets no notifications.');
    warnedNoKey = true;
    return { delivered: false, dead: false, status: 0, reason: 'no key' };
  }
  const result = await send({ deviceToken: sub.apns, sandbox: Boolean(sub.sandbox), body, collapseId: body.tag, creds });
  return { delivered: result.status === 200, dead: isDeadToken(result), status: result.status, reason: result.reason };
};

/** True for a row the shell wrote (as against a web-push subscription). */
const isShellRow = (sub) => Boolean(sub && sub.apns);

module.exports = { apnsBody, isDeadToken, isShellRow, sendToShell, credentials, TOPIC };
