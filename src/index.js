/**
 * Cloudflare Worker Entry Point: The Planners Pro
 * - Handles POST /api/quote and OPTIONS /api/quote via Brevo Transactional Email API
 * - Optional Cloudflare Turnstile server-side verification when env.TURNSTILE_SECRET_KEY is set
 * - Serves all static site assets cleanly via env.ASSETS
 */

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const TURNSTILE_VERIFY_ENDPOINT = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const DEFAULT_FROM_EMAIL = 'info@theplannerspro.com';
const DEFAULT_FROM_NAME = 'The Planners Pro';
const SITE_URL = 'https://theplannerspro.com/';

const ALLOWED_PRODUCTION_ORIGINS = new Set([
  'https://theplannerspro.com',
  'https://www.theplannerspro.com',
]);

const ALLOWED_SERVICES = new Set([
  'Full Website Redesign',
  'New WordPress Website',
  'Site Modifications / New Sections',
  'Quick Fix / Bug Repair',
  'Monthly WordPress Care',
  'Landing Page',
  'Mobile & Speed Polish',
]);

const ALLOWED_BUDGETS = new Set([
  '',
  'Under $100',
  '$100–$300',
  '$300–$750',
  '$750+',
  'Not sure yet',
]);

const ALLOWED_TIMELINES = new Set([
  '',
  'Urgent (24–48h)',
  'This week',
  'This month',
  'Just exploring',
]);

const MAX_BODY_BYTES = 20 * 1024;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 5;
const DEDUPE_WINDOW_MS = 2 * 60 * 1000;
const EMAIL_REGEX = /^[^\s@<>()[\]\\,;:\"]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

// In-isolate fallback stores (paired with Cloudflare Cache API in production)
const memoryIpHits = new Map();
const memoryDedupe = new Map();

function sanitizeHeaderText(value) {
  return String(value ?? '')
    .replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\//g, '&#x2F;');
}

function formatMultilineHtml(value) {
  return escapeHtml(value).replace(/\r\n|\r|\n/g, '<br>');
}

function isLocalHostname(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function isAllowedOrigin(originHeader, requestUrl, env) {
  if (!originHeader) return false;
  let parsedOrigin;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  if (ALLOWED_PRODUCTION_ORIGINS.has(parsedOrigin.origin)) {
    return true;
  }

  if (env?.ALLOWED_ORIGIN && parsedOrigin.origin === env.ALLOWED_ORIGIN) {
    return true;
  }

  // Allow matching same-origin Workers preview URL (*.workers.dev)
  if (
    requestUrl.hostname.endsWith('.workers.dev') &&
    parsedOrigin.protocol === 'https:' &&
    parsedOrigin.origin === requestUrl.origin
  ) {
    return true;
  }

  // Allow localhost dev ONLY when the request itself hits localhost/127.0.0.1
  if (isLocalHostname(requestUrl.hostname) && isLocalHostname(parsedOrigin.hostname)) {
    return true;
  }

  return false;
}

function buildSecurityHeaders(corsOrigin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    Vary: 'Origin',
  };
  if (corsOrigin) {
    headers['Access-Control-Allow-Origin'] = corsOrigin;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

function jsonResponse(status, body, corsOrigin = '', extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildSecurityHeaders(corsOrigin),
      ...extraHeaders,
    },
  });
}

function normalizeWebsite(raw) {
  const val = sanitizeHeaderText(raw);
  if (!val) return '';
  return /^https?:\/\//i.test(val) ? val : `https://${val}`;
}

function isValidHttpUrl(val) {
  if (!val) return true;
  try {
    const parsed = new URL(val);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname.includes('.') &&
      !parsed.hostname.startsWith('.') &&
      !parsed.hostname.endsWith('.')
    );
  } catch {
    return false;
  }
}

function countUrls(text) {
  const matches = String(text || '').match(/https?:\/\/[^\s]+/gi);
  return matches ? matches.length : 0;
}

function validateSubmission(payload) {
  const fieldErrors = {};

  const name = sanitizeHeaderText(payload.name);
  const email = sanitizeHeaderText(payload.email).toLowerCase();
  const website = normalizeWebsite(payload.website);
  const service = sanitizeHeaderText(payload.service);
  const budget = sanitizeHeaderText(payload.budget);
  const timeline = sanitizeHeaderText(payload.timeline);
  const message = String(payload.message ?? '').replace(/\r\n/g, '\n').trim();

  if (
    name.length < 2 ||
    name.length > 100 ||
    !/[a-zA-Z\u00C0-\u024F]{2,}/.test(name) ||
    /https?:\/\//i.test(name)
  ) {
    fieldErrors.name = 'Please enter your full name (2–100 characters, letters only).';
  }

  if (!email || email.length > 150 || !EMAIL_REGEX.test(email)) {
    fieldErrors.email = 'Please enter a valid email address.';
  }

  if (website.length > 200 || !isValidHttpUrl(website)) {
    fieldErrors.website = 'Please enter a valid domain (e.g. yourwebsite.com) or leave blank.';
  }

  if (!service || !ALLOWED_SERVICES.has(service)) {
    fieldErrors.service = 'Please select a valid WordPress solution.';
  }

  if (budget && !ALLOWED_BUDGETS.has(budget)) {
    fieldErrors.budget = 'Please choose one of the listed budget ranges.';
  }

  if (timeline && !ALLOWED_TIMELINES.has(timeline)) {
    fieldErrors.timeline = 'Please choose one of the listed timelines.';
  }

  if (message.length < 15 || message.length > 3000) {
    fieldErrors.message = 'Please describe your project (15–3000 characters).';
  } else if (countUrls(message) > 4) {
    fieldErrors.message = 'Too many links detected in project details. Please summarize your request.';
  }

  return {
    isValid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    data: { name, email, website, service, budget, timeline, message },
  };
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function readCacheJson(cacheKeyUrl) {
  try {
    if (typeof caches !== 'undefined' && caches?.default) {
      const hit = await caches.default.match(new Request(cacheKeyUrl, { method: 'GET' }));
      if (hit) return await hit.json();
    }
  } catch {
    // Fall back to isolate memory when Cache API is unavailable
  }
  return null;
}

async function writeCacheJson(cacheKeyUrl, value, ttlSeconds, ctx) {
  try {
    if (typeof caches !== 'undefined' && caches?.default) {
      const putPromise = caches.default.put(
        new Request(cacheKeyUrl, { method: 'GET' }),
        new Response(JSON.stringify(value), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': `public, max-age=${ttlSeconds}`,
          },
        })
      );
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    }
  } catch {
    // Ignore cache write errors cleanly
  }
}

async function enforceRateLimit(ipAddress, cacheBaseUrl, ctx) {
  const now = Date.now();
  const ipKey = await sha256Hex(`rate:${ipAddress}`);
  const cacheUrl = `${cacheBaseUrl}/__internal/rate/${ipKey}`;

  let record = await readCacheJson(cacheUrl);
  if (!record) {
    const mem = memoryIpHits.get(ipKey);
    if (mem && now - mem.windowStart < RATE_WINDOW_MS) {
      record = mem;
    }
  }

  if (!record || now - record.windowStart >= RATE_WINDOW_MS) {
    record = { windowStart: now, count: 0 };
  }

  if (record.count >= RATE_MAX_REQUESTS) {
    const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - record.windowStart)) / 1000));
    return { allowed: false, retryAfterSec };
  }

  const updated = { windowStart: record.windowStart, count: record.count + 1 };
  memoryIpHits.set(ipKey, updated);
  if (memoryIpHits.size > 500) {
    const firstKey = memoryIpHits.keys().next().value;
    if (firstKey) memoryIpHits.delete(firstKey);
  }
  await writeCacheJson(cacheUrl, updated, Math.ceil(RATE_WINDOW_MS / 1000), ctx);

  return { allowed: true, retryAfterSec: 0 };
}

async function isDuplicateSubmission(data, cacheBaseUrl) {
  const now = Date.now();
  const fpKey = await sha256Hex(
    `dedupe:${data.email}|${data.service}|${data.budget}|${data.timeline}|${data.message}`
  );
  const cacheUrl = `${cacheBaseUrl}/__internal/dedupe/${fpKey}`;

  const memTs = memoryDedupe.get(fpKey);
  if (memTs && now - memTs < DEDUPE_WINDOW_MS) {
    return { duplicate: true, fpKey, cacheUrl };
  }

  const cached = await readCacheJson(cacheUrl);
  if (cached && now - cached.ts < DEDUPE_WINDOW_MS) {
    return { duplicate: true, fpKey, cacheUrl };
  }

  return { duplicate: false, fpKey, cacheUrl };
}

async function recordSubmissionFingerprint(fpKey, cacheUrl, ctx) {
  const ts = Date.now();
  memoryDedupe.set(fpKey, ts);
  if (memoryDedupe.size > 500) {
    const firstKey = memoryDedupe.keys().next().value;
    if (firstKey) memoryDedupe.delete(firstKey);
  }
  await writeCacheJson(cacheUrl, { ts }, Math.ceil(DEDUPE_WINDOW_MS / 1000), ctx);
}

async function verifyTurnstileToken(token, clientIp, secretKey) {
  if (!secretKey) return { checked: false, ok: true };
  const cleanedToken = sanitizeHeaderText(token);
  if (!cleanedToken || cleanedToken.length > 2048) {
    return { checked: true, ok: false, reason: 'missing-token' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const body = new URLSearchParams();
    body.set('secret', secretKey);
    body.set('response', cleanedToken);
    if (clientIp && clientIp !== 'unknown') {
      body.set('remoteip', clientIp);
    }

    const res = await fetch(TURNSTILE_VERIFY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal,
    });

    if (!res.ok) {
      return { checked: true, ok: false, reason: `http-${res.status}` };
    }
    const outcome = await res.json();
    return { checked: true, ok: Boolean(outcome?.success), reason: (outcome?.['error-codes'] || []).join(',') };
  } catch (err) {
    return { checked: true, ok: false, reason: err?.message || 'verify-error' };
  } finally {
    clearTimeout(timer);
  }
}

function resolveRecipients(rawAdminEmail, fallbackEmail) {
  const candidates = String(rawAdminEmail || '')
    .split(',')
    .map((addr) => sanitizeHeaderText(addr).toLowerCase())
    .filter((addr) => addr && EMAIL_REGEX.test(addr));

  const unique = Array.from(new Set(candidates));
  if (unique.length === 0) {
    return [{ email: fallbackEmail }];
  }
  return unique.map((email) => ({ email }));
}

function buildSubmittedTimestamp(date = new Date()) {
  const utcFormatted = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
  return `${utcFormatted} UTC (${date.toISOString()})`;
}

function buildAdminEmailPayload({ senderEmail, senderName, adminRecipients, data, submittedAt }) {
  const safeName = escapeHtml(data.name);
  const safeEmail = escapeHtml(data.email);
  const safeService = escapeHtml(data.service);
  const safeBudget = escapeHtml(data.budget || 'Not specified');
  const safeTimeline = escapeHtml(data.timeline || 'Not specified');
  const safeSubmittedAt = escapeHtml(submittedAt);
  const safeMessageHtml = formatMultilineHtml(data.message);
  const websiteHtml = data.website
    ? `<a href="${escapeHtml(data.website)}" target="_blank" rel="noopener noreferrer" style="color:#15613b;text-decoration:underline;word-break:break-all;">${escapeHtml(data.website)}</a>`
    : '<span style="color:#5b605b;">Not provided</span>';

  const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New Quote Request - The Planners Pro</title>
</head>
<body style="margin:0;padding:0;background-color:#f6f4ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#161616;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f6f4ef;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e5e2da;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background-color:#182300;padding:24px 28px;border-bottom:4px solid #50B981;">
              <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#B9F37E;font-weight:700;margin-bottom:6px;">THE PLANNERS PRO</div>
              <h1 style="margin:0;font-size:21px;line-height:1.3;color:#ffffff;font-weight:600;">New Quote Request</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px;">
              <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#4a4e49;">
                A visitor submitted the Get Quote form on <strong>theplannerspro.com</strong>. Reply directly to respond to the customer.
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #e5e2da;border-radius:6px;">
                <tr>
                  <td style="width:165px;padding:12px 14px;background-color:#faf9f6;border-bottom:1px solid #e5e2da;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4a4e49;">Customer Name</td>
                  <td style="padding:12px 14px;border-bottom:1px solid #e5e2da;font-size:14px;color:#161616;font-weight:600;">${safeName}</td>
                </tr>
                <tr>
                  <td style="width:165px;padding:12px 14px;background-color:#faf9f6;border-bottom:1px solid #e5e2da;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4a4e49;">Customer Email</td>
                  <td style="padding:12px 14px;border-bottom:1px solid #e5e2da;font-size:14px;color:#161616;"><a href="mailto:${safeEmail}" style="color:#15613b;text-decoration:underline;">${safeEmail}</a></td>
                </tr>
                <tr>
                  <td style="width:165px;padding:12px 14px;background-color:#faf9f6;border-bottom:1px solid #e5e2da;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4a4e49;">Website URL</td>
                  <td style="padding:12px 14px;border-bottom:1px solid #e5e2da;font-size:14px;color:#161616;">${websiteHtml}</td>
                </tr>
                <tr>
                  <td style="width:165px;padding:12px 14px;background-color:#faf9f6;border-bottom:1px solid #e5e2da;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4a4e49;">Requested Service</td>
                  <td style="padding:12px 14px;border-bottom:1px solid #e5e2da;font-size:14px;color:#161616;font-weight:600;">${safeService}</td>
                </tr>
                <tr>
                  <td style="width:165px;padding:12px 14px;background-color:#faf9f6;border-bottom:1px solid #e5e2da;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4a4e49;">Estimated Budget</td>
                  <td style="padding:12px 14px;border-bottom:1px solid #e5e2da;font-size:14px;color:#161616;">${safeBudget}</td>
                </tr>
                <tr>
                  <td style="width:165px;padding:12px 14px;background-color:#faf9f6;border-bottom:1px solid #e5e2da;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4a4e49;">Target Timeline</td>
                  <td style="padding:12px 14px;border-bottom:1px solid #e5e2da;font-size:14px;color:#161616;">${safeTimeline}</td>
                </tr>
                <tr>
                  <td style="width:165px;padding:12px 14px;background-color:#faf9f6;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4a4e49;">Submitted At</td>
                  <td style="padding:12px 14px;font-size:13px;color:#4a4e49;">${safeSubmittedAt}</td>
                </tr>
              </table>

              <div style="margin-top:20px;padding:16px 18px;background-color:#faf9f6;border:1px solid #e5e2da;border-left:4px solid #50B981;border-radius:4px;">
                <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#4a4e49;margin-bottom:8px;">Project Details / Requirements</div>
                <div style="font-size:14px;line-height:1.65;color:#161616;">${safeMessageHtml}</div>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background-color:#faf9f6;border-top:1px solid #e5e2da;font-size:12px;color:#5b605b;">
              Sent securely via <a href="${SITE_URL}" style="color:#15613b;text-decoration:none;">theplannerspro.com</a> · Reply directly to reach ${safeName} (${safeEmail}).
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textContent = [
    'New Quote Request - The Planners Pro',
    '====================================',
    `Customer Name: ${data.name}`,
    `Customer Email: ${data.email}`,
    `Website URL: ${data.website || 'Not provided'}`,
    `Requested Service: ${data.service}`,
    `Estimated Budget: ${data.budget || 'Not specified'}`,
    `Target Timeline: ${data.timeline || 'Not specified'}`,
    `Submitted At: ${submittedAt}`,
    '',
    'Project Details / Requirements:',
    data.message,
  ].join('\n');

  return {
    sender: { name: senderName, email: senderEmail },
    to: adminRecipients,
    replyTo: { email: data.email, name: data.name },
    subject: 'New Quote Request - The Planners Pro',
    htmlContent,
    textContent,
  };
}

function buildCustomerEmailPayload({ senderEmail, senderName, data }) {
  const safeName = escapeHtml(data.name);
  const safeService = escapeHtml(data.service);
  const safeSenderEmail = escapeHtml(senderEmail);

  const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your Quote Request Has Been Received - The Planners Pro</title>
</head>
<body style="margin:0;padding:0;background-color:#f6f4ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#161616;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f6f4ef;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e5e2da;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background-color:#182300;padding:24px 28px;border-bottom:4px solid #50B981;">
              <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#B9F37E;font-weight:700;margin-bottom:6px;">THE PLANNERS PRO</div>
              <h1 style="margin:0;font-size:20px;line-height:1.3;color:#ffffff;font-weight:600;">Quote Request Received</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#161616;">Hello ${safeName},</p>
              <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#2c302b;">Thank you for choosing The Planners Pro!</p>
              <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#2c302b;">We have successfully received your quotation request for <strong>${safeService}</strong>.</p>
              <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#2c302b;">I will personally review your requirements and get back to you within 12–24 hours with clear scope and next steps.</p>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.65;color:#2c302b;">Thank you for considering me for your WordPress website project.</p>
              <p style="margin:0;font-size:14px;line-height:1.7;color:#161616;">
                Best regards,<br>
                <strong>Inam Sajid &middot; The Planners Pro</strong><br>
                <a href="${SITE_URL}" style="color:#15613b;text-decoration:underline;">${SITE_URL}</a><br>
                <a href="mailto:${safeSenderEmail}" style="color:#15613b;text-decoration:underline;">${safeSenderEmail}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textContent = [
    `Hello ${data.name},`,
    '',
    'Thank you for choosing The Planners Pro!',
    `We have successfully received your quotation request for: ${data.service}.`,
    'I will personally review your requirements and get back to you within 12-24 hours with clear scope and next steps.',
    'Thank you for considering me for your WordPress website project.',
    '',
    'Best regards,',
    'Inam Sajid - The Planners Pro',
    SITE_URL,
    senderEmail,
  ].join('\n');

  return {
    sender: { name: senderName, email: senderEmail },
    to: [{ email: data.email, name: data.name }],
    replyTo: { email: senderEmail, name: senderName },
    subject: 'Your Quote Request Has Been Received - The Planners Pro',
    htmlContent,
    textContent,
  };
}

async function sendBrevoEmail(apiKey, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => '');
      throw new Error(`Brevo API ${res.status}: ${errorText.slice(0, 300)}`);
    }

    return await res.json().catch(() => ({}));
  } finally {
    clearTimeout(timer);
  }
}

function handleOptions(request, env, requestUrl) {
  const originHeader = request.headers.get('Origin') || '';
  if (!isAllowedOrigin(originHeader, requestUrl, env)) {
    return jsonResponse(403, { ok: false, error: 'Origin not allowed.' });
  }
  return new Response(null, {
    status: 204,
    headers: buildSecurityHeaders(originHeader),
  });
}

async function handlePostQuote(request, env, ctx, requestUrl) {
  const originHeader = request.headers.get('Origin') || '';
  const refererHeader = request.headers.get('Referer') || '';
  const secFetchSite = request.headers.get('Sec-Fetch-Site') || '';

  let corsOrigin = '';
  if (originHeader) {
    if (!isAllowedOrigin(originHeader, requestUrl, env)) {
      return jsonResponse(403, { ok: false, error: 'Cross-origin request blocked.' });
    }
    corsOrigin = originHeader;
  } else if (refererHeader) {
    let refOrigin = '';
    try {
      refOrigin = new URL(refererHeader).origin;
    } catch {
      return jsonResponse(403, { ok: false, error: 'Invalid request referer.' });
    }
    if (!isAllowedOrigin(refOrigin, requestUrl, env)) {
      return jsonResponse(403, { ok: false, error: 'Cross-origin request blocked.' });
    }
  }

  if (secFetchSite === 'cross-site') {
    return jsonResponse(403, { ok: false, error: 'Cross-site submission blocked.' }, corsOrigin);
  }

  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return jsonResponse(415, { ok: false, error: 'Unsupported content type. JSON is required.' }, corsOrigin);
  }

  const declaredLength = Number(request.headers.get('Content-Length') || '0');
  if (declaredLength > MAX_BODY_BYTES) {
    return jsonResponse(413, { ok: false, error: 'Submission payload is too large.' }, corsOrigin);
  }

  let rawText = '';
  try {
    rawText = await request.text();
  } catch {
    return jsonResponse(400, { ok: false, error: 'Unable to read request payload.' }, corsOrigin);
  }

  if (new TextEncoder().encode(rawText).length > MAX_BODY_BYTES) {
    return jsonResponse(413, { ok: false, error: 'Submission payload is too large.' }, corsOrigin);
  }

  let body;
  try {
    body = JSON.parse(rawText);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('Invalid JSON object');
    }
  } catch {
    return jsonResponse(400, { ok: false, error: 'Invalid JSON request body.' }, corsOrigin);
  }

  const clientIp =
    sanitizeHeaderText(request.headers.get('CF-Connecting-IP')) ||
    sanitizeHeaderText(request.headers.get('X-Forwarded-For')).split(',')[0].trim() ||
    'unknown';

  const rateResult = await enforceRateLimit(clientIp, requestUrl.origin, ctx);
  if (!rateResult.allowed) {
    return jsonResponse(
      429,
      {
        ok: false,
        error: 'Too many requests from your connection. Please wait a few minutes and try again.',
      },
      corsOrigin,
      { 'Retry-After': String(rateResult.retryAfterSec) }
    );
  }

  // Honeypot & human-timing anti-spam check
  const hpRef = sanitizeHeaderText(body.project_ref_code ?? body['bot-field'] ?? body.botField);
  const elapsedMs = Number(body.elapsedMs);
  if (hpRef || (Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs < 800)) {
    return jsonResponse(
      200,
      {
        ok: true,
        message: 'Thank you. Your enquiry has been received.',
      },
      corsOrigin
    );
  }

  // Verify Cloudflare Turnstile token when TURNSTILE_SECRET_KEY is configured
  const turnstileSecret = sanitizeHeaderText(env?.TURNSTILE_SECRET_KEY);
  if (turnstileSecret) {
    const tsResult = await verifyTurnstileToken(body.turnstileToken, clientIp, turnstileSecret);
    if (!tsResult.ok) {
      console.warn('Turnstile verification rejected:', tsResult.reason);
      return jsonResponse(
        400,
        {
          ok: false,
          error: 'Security verification failed. Please complete the verification check and try again.',
        },
        corsOrigin
      );
    }
  }

  const validation = validateSubmission(body);
  if (!validation.isValid) {
    return jsonResponse(
      400,
      {
        ok: false,
        error: 'Please review the highlighted fields and try again.',
        fieldErrors: validation.fieldErrors,
      },
      corsOrigin
    );
  }

  const dedupeCheck = await isDuplicateSubmission(validation.data, requestUrl.origin);
  if (dedupeCheck.duplicate) {
    return jsonResponse(
      429,
      {
        ok: false,
        error: 'This exact quote request was already received. Please wait a moment before submitting again.',
      },
      corsOrigin,
      { 'Retry-After': '120' }
    );
  }

  const apiKey = sanitizeHeaderText(env?.BREVO_API_KEY);
  if (!apiKey) {
    console.error('Missing BREVO_API_KEY environment variable');
    return jsonResponse(
      500,
      {
        ok: false,
        error: 'Email service is temporarily unavailable.',
      },
      corsOrigin
    );
  }

  const configuredFrom = sanitizeHeaderText(env?.EMAIL_FROM).toLowerCase();
  const senderEmail = EMAIL_REGEX.test(configuredFrom) ? configuredFrom : DEFAULT_FROM_EMAIL;
  const senderName = sanitizeHeaderText(env?.EMAIL_FROM_NAME) || DEFAULT_FROM_NAME;
  const adminRecipients = resolveRecipients(env?.ADMIN_EMAIL, senderEmail);
  const submittedAt = buildSubmittedTimestamp();

  try {
    await sendBrevoEmail(
      apiKey,
      buildAdminEmailPayload({
        senderEmail,
        senderName,
        adminRecipients,
        data: validation.data,
        submittedAt,
      })
    );
  } catch (err) {
    console.error('Brevo admin notification failed:', err?.message || err);
    return jsonResponse(
      502,
      {
        ok: false,
        error: 'We could not deliver your quote request right now.',
      },
      corsOrigin
    );
  }

  await recordSubmissionFingerprint(dedupeCheck.fpKey, dedupeCheck.cacheUrl, ctx);

  let confirmationSent = true;
  try {
    await sendBrevoEmail(
      apiKey,
      buildCustomerEmailPayload({
        senderEmail,
        senderName,
        data: validation.data,
      })
    );
  } catch (err) {
    confirmationSent = false;
    console.error('Brevo customer confirmation failed:', err?.message || err);
  }

  return jsonResponse(
    200,
    {
      ok: true,
      confirmationSent,
      message: confirmationSent
        ? `Thanks, ${validation.data.name}! Your quote request has been sent to ${senderEmail}, and a confirmation email is on its way to ${validation.data.email}.`
        : `Thanks, ${validation.data.name}! Your quote request has been received at ${senderEmail}.`,
    },
    corsOrigin
  );
}

function handleQuoteRoute(request, env, ctx, requestUrl) {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return handleOptions(request, env, requestUrl);
  if (method === 'POST') return handlePostQuote(request, env, ctx, requestUrl);

  const originHeader = request.headers.get('Origin') || '';
  const corsOrigin = isAllowedOrigin(originHeader, requestUrl, env) ? originHeader : '';
  return jsonResponse(405, { ok: false, error: 'Method not allowed.' }, corsOrigin, {
    Allow: 'POST, OPTIONS',
  });
}

export default {
  async fetch(request, env, ctx) {
    const requestUrl = new URL(request.url);

    if (requestUrl.pathname === '/api/quote') {
      return handleQuoteRoute(request, env, ctx, requestUrl);
    }

    if (requestUrl.pathname.startsWith('/api/')) {
      return jsonResponse(404, { ok: false, error: 'API endpoint not found.' });
    }

    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
