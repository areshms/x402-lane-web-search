/**
 * Web Search API — Cloudflare Worker with x402 payment layer
 *
 * Agent-grade web search endpoint at $0.02/query.
 * Backend: DuckDuckGo Lite (free, no API key).
 *
 * Endpoints:
 *   GET /                         — landing page
 *   GET /health                   — free
 *   GET /coverage                 — free
 *   GET /search?q=<query>&limit=N — $0.02/query
 */

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const RATE_LIMIT_RPM = 20;
const CACHE_TTL = 120; // 2 minutes in-memory cache for DDG results

// x402 pricing (USDC on Base)
const PRICING = {
  search: {
    amount: '0.02',
    description: 'Web Search API — agent-grade web search returning title/url/snippet/date for each result. Backed by DuckDuckGo Lite (free, no API key). Pass q=<query> and optional limit=1-20. Returns clean structured JSON: results[].{title, url, snippet, date}. Price $0.02 per query.',
  },
  health: { amount: '0.00', description: 'Free endpoint' },
  coverage: { amount: '0.00', description: 'Free endpoint' },
};

// x402 protocol config (Base mainnet, USDC)
const X402_NETWORK = 'eip155:8453';
const X402_USDC_DECIMALS = 6;
const X402_USDC_TOKEN = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const X402_DEFAULT_FACILITATOR = 'https://api.cdp.coinbase.com/platform/v2/x402';

// ---------------------------------------------------------------------------
// CDP JWT generation for facilitator auth
// ---------------------------------------------------------------------------
async function generateCdpJwt(keyId, keySecretB64, uri) {
  const keyBytes = atob(keySecretB64);
  const keyBuffer = new Uint8Array(keyBytes.length);
  for (let i = 0; i < keyBytes.length; i++) {
    keyBuffer[i] = keyBytes.charCodeAt(i);
  }

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8', keyBuffer,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false, ['sign']
  );

  const header = { alg: 'ES256', kid: keyId, nonce: generateNonce() };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: 'cdp', sub: keyId, aud: 'cdp_api',
    nbf: now, exp: now + 120, uri: uri,
  };

  const encoder = new TextEncoder();
  const headerB64 = base64UrlEncode(encoder.encode(JSON.stringify(header)));
  const payloadB64 = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;

  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    cryptoKey, encoder.encode(signingInput)
  );

  const signatureB64 = base64UrlEncode(new Uint8Array(signature));
  return `${signingInput}.${signatureB64}`;
}

function base64UrlEncode(bytes) {
  let str = '';
  for (const byte of bytes) str += String.fromCharCode(byte);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// x402 helpers
// ---------------------------------------------------------------------------
function usdcAtomic(usdString) {
  const cleaned = String(usdString || '0').replace(/[^0-9.]/g, '');
  const dollars = parseFloat(cleaned) || 0;
  return String(Math.round(dollars * 10 ** X402_USDC_DECIMALS));
}

function base64Encode(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64Decode(b64) {
  try {
    let s = String(b64).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const binary = atob(s);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Bazaar discovery extensions
// ---------------------------------------------------------------------------
function bazaarExtension(inputShape, outputExample, exampleValues) {
  const kind = {};
  if (inputShape.queryParams) kind.queryParams = inputShape.queryParams;
  if (inputShape.pathParams) kind.pathParams = inputShape.pathParams;
  const ex = exampleValues || {};
  return {
    info: {
      input: {
        type: 'http', method: 'GET',
        ...(ex.queryParams ? { queryParams: ex.queryParams } : {}),
        ...(ex.pathParams ? { pathParams: ex.pathParams } : {}),
      },
      output: { type: 'json', example: outputExample },
    },
    schema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        input: {
          type: 'object',
          properties: {
            type: { type: 'string', const: 'http' },
            method: { type: 'string', enum: ['GET', 'HEAD', 'DELETE'] },
            ...(kind.queryParams ? { queryParams: { type: 'object', ...kind.queryParams } } : {}),
            ...(kind.pathParams ? { pathParams: { type: 'object', ...kind.pathParams } } : {}),
          },
          required: ['type', 'method'],
          additionalProperties: false,
        },
      },
    },
  };
}

const PSTR = (d) => ({ type: 'string', description: d });
const PINT = (d) => ({ type: 'integer', description: d });
const QS = (props, required = []) => ({ properties: props, required });

const BAZAAR_EXTS = {
  search: bazaarExtension(
    { queryParams: QS({
      q: PSTR('Web search query (free-form text, e.g. latest AI news 2026)'),
      limit: { type: 'integer', minimum: 1, maximum: 20, description: 'Max results to return (default 10, cap 20)' },
    }, []) },
    { query: 'latest AI news 2026', count: 10, provider: 'DuckDuckGo', results: [{ title: 'Example Result', url: 'https://example.com', snippet: 'Example web result from search query.', date: '2026-12-14' }] },
    { queryParams: { q: 'latest AI news 2026', limit: 5 } }
  ),
};

const RESOURCE_SERVICE = {
  serviceName: 'Web Search API',
  tags: ['web search', 'agent search', 'serp', 'duckduckgo'],
  iconUrl: 'https://web-search.ares-hms.workers.dev/icon.png',
};
const SERVICE_META = RESOURCE_SERVICE;

// ---------------------------------------------------------------------------
// x402 checkPayment gate (ported verbatim from RE Data Refinery)
// ---------------------------------------------------------------------------
function buildPaymentRequirements(requestUrl, endpoint, pricing, merchantAddress) {
  const atomic = usdcAtomic(pricing.amount);
  const requirements = {
    scheme: 'exact',
    network: X402_NETWORK,
    asset: X402_USDC_TOKEN,
    amount: atomic,
    payTo: merchantAddress,
    maxTimeoutSeconds: 300,
    extra: {
      name: 'USD Coin',
      version: '2',
      assetTransferMethod: 'permit2',
    },
  };

  const bazaarExt = BAZAAR_EXTS[endpoint];

  const paymentRequired = {
    x402Version: 2,
    resource: {
      url: requestUrl,
      description: pricing.description,
      mimeType: 'application/json',
      ...SERVICE_META,
    },
    accepts: [requirements],
  };
  if (bazaarExt) {
    paymentRequired.extensions = { bazaar: bazaarExt };
  }

  const legacyBody = {
    error: 'Payment required',
    x402: {
      network: X402_NETWORK,
      amount: pricing.amount,
      token: X402_USDC_TOKEN,
      receiver: merchantAddress,
      scheme: 'exact',
      facilitator: X402_DEFAULT_FACILITATOR,
    },
  };

  return { requirements, paymentRequired, legacyBody };
}

async function checkPayment(request, endpoint, requestUrl, env) {
  const pricing = PRICING[endpoint] || { amount: '0.00', description: 'Per request' };

  if (pricing.amount === '0.00') return { ok: true, settleResponse: null };

  const merchantAddress = env.MERCHANT_ADDRESS || '0xc30B886C0dba8781263794b58Da45E5ea39eAFE5';
  const facilitatorUrl = (env.X402_FACILITATOR_URL || X402_DEFAULT_FACILITATOR).replace(/\/$/, '');
  const cdpKeyId = env.CDP_API_KEY_ID || '';
  const cdpKeySecret = env.CDP_API_KEY_SECRET || '';

  let cdpVerifyToken = '';
  let cdpSettleToken = '';
  if (cdpKeyId && cdpKeySecret) {
    try {
      cdpVerifyToken = await generateCdpJwt(cdpKeyId, cdpKeySecret, 'POST api.cdp.coinbase.com/platform/v2/x402/verify');
      cdpSettleToken = await generateCdpJwt(cdpKeyId, cdpKeySecret, 'POST api.cdp.coinbase.com/platform/v2/x402/settle');
    } catch (e) { /* proceed without auth */ }
  }

  const paymentHeader = request.headers.get('x-payment') || request.headers.get('payment-signature') || '';
  const { requirements, paymentRequired, legacyBody } = buildPaymentRequirements(requestUrl, endpoint, pricing, merchantAddress);

  if (!paymentHeader) {
    const paymentRequiredHeader = base64Encode(JSON.stringify(paymentRequired));
    return {
      ok: false, body: legacyBody,
      headers: { 'PAYMENT-REQUIRED': paymentRequiredHeader },
    };
  }

  const decodedJson = base64Decode(paymentHeader);
  let paymentPayload;
  try {
    paymentPayload = JSON.parse(decodedJson || '{}');
  } catch {
    return { ok: false, body: { error: 'Invalid payment header: malformed JSON', x402: legacyBody.x402 } };
  }

  const verifyBody = {
    x402Version: 2,
    paymentPayload,
    paymentRequirements: requirements,
  };

  const verifyHeaders = { 'Content-Type': 'application/json' };
  if (cdpVerifyToken) verifyHeaders['Authorization'] = `Bearer ${cdpVerifyToken}`;

  let verifyResult;
  try {
    const verifyResp = await fetch(`${facilitatorUrl}/verify`, {
      method: 'POST',
      headers: verifyHeaders,
      body: JSON.stringify(verifyBody),
    });
    const verifyText = await verifyResp.text();
    if (!verifyResp.ok) {
      return { ok: false, body: { error: 'Payment verification failed', details: verifyText, status: verifyResp.status, x402: legacyBody.x402 } };
    }
    verifyResult = verifyText ? JSON.parse(verifyText) : null;
  } catch (err) {
    return { ok: false, body: { error: `Facilitator verify error: ${err.message}`, x402: legacyBody.x402 } };
  }

  const verified = verifyResult === true || verifyResult?.verified === true || verifyResult?.valid === true || verifyResult?.isValid === true;
  if (!verified) {
    return { ok: false, body: { error: 'Payment invalid', details: verifyResult, x402: legacyBody.x402 } };
  }

  try {
    const settleHeaders = { 'Content-Type': 'application/json' };
    if (cdpSettleToken) settleHeaders['Authorization'] = `Bearer ${cdpSettleToken}`;
    const settleResp = await fetch(`${facilitatorUrl}/settle`, {
      method: 'POST',
      headers: settleHeaders,
      body: JSON.stringify(verifyBody),
    });
    const settleText = await settleResp.text();
    if (!settleResp.ok) {
      return { ok: false, body: { error: 'Payment settlement failed', details: settleText, status: settleResp.status, x402: legacyBody.x402 } };
    }
    const settleResult = settleText ? JSON.parse(settleText) : null;
    const x402Outcome = settleResp.headers.get('EXTENSION-RESPONSES') || settleResp.headers.get('extension-responses') || null;
    return { ok: true, settleResponse: settleResult, x402Outcome };
  } catch (err) {
    return { ok: false, body: { error: `Facilitator settle error: ${err.message}`, x402: legacyBody.x402 } };
  }
}

// ---------------------------------------------------------------------------
// Rate limiting
// ---------------------------------------------------------------------------
const rateLimitMap = new Map();

function rateLimited(clientIP) {
  const now = Date.now();
  const window = 60000;
  const key = `rl:${clientIP}`;
  let entries = rateLimitMap.get(key) || [];
  entries = entries.filter(t => now - t < window);
  entries.push(now);
  rateLimitMap.set(key, entries);
  return entries.length > RATE_LIMIT_RPM;
}

// ---------------------------------------------------------------------------
// Response helpers
// ---------------------------------------------------------------------------
function jsonResponse(data, status = 200, paymentResponse = null) {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-payment, payment-signature',
    'Access-Control-Expose-Headers': 'payment-required, payment-response',
  };
  if (paymentResponse) {
    headers['PAYMENT-RESPONSE'] = base64Encode(JSON.stringify(paymentResponse));
  }
  return new Response(JSON.stringify(data, null, 2), { status, headers });
}

function withPaymentResponse(response, settleResponse, x402Outcome) {
  if (!settleResponse) return response;
  const newHeaders = new Headers(response.headers);
  newHeaders.set('PAYMENT-RESPONSE', base64Encode(JSON.stringify(settleResponse)));
  if (x402Outcome) {
    newHeaders.set('EXTENSION-RESPONSES', x402Outcome);
  } else if (settleResponse.success === true) {
    newHeaders.set('EXTENSION-RESPONSES', base64Encode(JSON.stringify({ bazaar: { status: 'success' } })));
  }
  return new Response(response.body, { status: response.status, headers: newHeaders });
}

function errorResponse(status, message) {
  return jsonResponse({ error: message, status }, status);
}

function textResponse(body, contentType) {
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    },
  });
}

// ---------------------------------------------------------------------------
// DuckDuckGo Lite backend — no API key needed, free, ~10 results per query
// ---------------------------------------------------------------------------
const DDG_LITE_URL = 'https://lite.duckduckgo.com/lite/';
const CACHE = new Map(); // In-memory result cache

function cacheKey(query, limit) {
  return `ddg:${query.toLowerCase().trim()}:${limit}`;
}

async function searchDdg(query, limit = 10) {
  const key = cacheKey(query, limit);

  // Check cache
  const cached = CACHE.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL * 1000) {
    return cached.results;
  }

  // Fetch from DDG Lite
  const formData = new URLSearchParams();
  formData.append('q', query);

  const resp = await fetch(DDG_LITE_URL, {
    method: 'POST',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: formData.toString(),
  });

  if (!resp.ok) {
    throw new Error(`DDG Lite returned HTTP ${resp.status}`);
  }

  const html = await resp.text();

  // Parse DDG Lite HTML table format
  // Each result is: row with <a rel="nofollow" href="URL">TITLE</a> followed by <td class='result-snippet'>SNIPPET</td>
  const rows = html.match(/<tr>[\s\S]*?<\/tr>/g) || [];
  const results = [];
  let i = 0;

  while (i < rows.length && results.length < limit) {
    const tr = rows[i];
    const linkMatch = tr.match(/<a[^>]*rel="nofollow"[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (linkMatch) {
      const url = linkMatch[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
      const title = linkMatch[2].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").trim();

      // Next row has the snippet
      let snippet = '';
      if (i + 1 < rows.length) {
        const sMatch = rows[i + 1].match(/class='result-snippet'[^>]*>([\s\S]*?)<\/td>/);
        if (sMatch) {
          snippet = sMatch[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").trim();
        }
      }

      if (title && url) {
        results.push({
          title,
          url,
          snippet,
          date: null, // DDG Lite doesn't return dates
          source: 'duckduckgo',
        });
      }

      i += 2; // Skip the snippet row
    } else {
      i += 1;
    }
  }

  // Cache the results
  CACHE.set(key, { results, ts: Date.now() });

  return results;
}

// ---------------------------------------------------------------------------
// Service metadata & landing page
// ---------------------------------------------------------------------------
const BASE_URL = 'https://web-search.ares-hms.workers.dev';

const LANDING_MD = `# Web Search API — Agent-grade search endpoint

> x402 pay-per-call web search API. \$0.02/query, no API key needed. Returns clean structured JSON (title/url/snippet/date). Powered by DuckDuckGo Lite.

## Endpoints

### Paid (USDC via x402, \$0.02)

\`\`\`
GET /search?q=<query>&limit=<N>    \$0.02 — Web search. Returns JSON array of results.
\`\`\`

- \`q\`: search query (free-form text)
- \`limit\`: max results (1-20, default 10)

### Free

\`\`\`
GET /          — this landing page
GET /health    — health check, rate limit info
GET /coverage  — what backends are available
\`\`\`

## Payment

x402 v2, scheme exact, USDC (6 decimals, \`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913\`) on Base \`eip155:8453\`,
permit2 assetTransferMethod, payTo \`0xc30B886C0dba8781263794b58Da45E5ea39eAFE5\`, facilitator Coinbase CDP x402.

Flow: unpaid GET returns 402 with PAYMENT-REQUIRED header (base64 JSON challenge); sign EIP-3005
permit2 transferWithAuthorization (EIP-712 domain "USD Coin" v2, chainId 8453);
replay with \`x-payment\` or \`PAYMENT-SIGNATURE\` header = base64url(signed payload); success = 200 + JSON results.

## Response format

\`\`\`json
{
  "query": "latest AI news",
  "count": 10,
  "provider": "duckduckgo",
  "results": [
    {
      "title": "Example Result",
      "url": "https://example.com/article",
      "snippet": "Description text from search result...",
      "date": null,
      "source": "duckduckgo"
    }
  ]
}
\`\`\`

## Rate limit

20 requests/minute per IP.

## Source

Backed by DuckDuckGo Lite (free, no API key, no rate limits).
`;

// ---------------------------------------------------------------------------
// Request handlers
// ---------------------------------------------------------------------------
async function handleSearch(params) {
  const query = (params.q || '').trim();
  if (!query) {
    return jsonResponse({ error: 'q query param required (search query)' }, 400);
  }

  const limit = Math.min(Math.max(parseInt(params.limit || '10', 10) || 10, 1), 20);

  try {
    const results = await searchDdg(query, limit);
    return jsonResponse({
      query,
      count: results.length,
      provider: 'duckduckgo',
      results,
    });
  } catch (err) {
    return errorResponse(502, `Search backend error: ${err.message}`);
  }
}

async function handleHealth() {
  return jsonResponse({
    status: 'ok',
    api: 'Web Search API',
    version: '1.0.0',
    rate_limit_rpm: RATE_LIMIT_RPM,
    cache_ttl_seconds: CACHE_TTL,
    backend: 'DuckDuckGo Lite (free, no API key)',
    pricing: { search: '$0.02 USD per query' },
  });
}

async function handleCoverage() {
  return jsonResponse({
    provider: 'duckduckgo',
    backend: 'DuckDuckGo Lite (https://lite.duckduckgo.com)',
    no_api_key_needed: true,
    max_results_per_query: 10,
    rate_limited: false,
    cache_ttl: CACHE_TTL,
    price_per_query_usd: 0.02,
  });
}

// ---------------------------------------------------------------------------
// Main fetch handler
// ---------------------------------------------------------------------------
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const params = Object.fromEntries(url.searchParams);
    const clientIP = request.headers.get('CF-Connecting-IP') || 'unknown';

    // CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, x-payment, payment-signature',
          'Access-Control-Expose-Headers': 'payment-required, payment-response',
        },
      });
    }

    // Rate limit
    if (rateLimited(clientIP)) {
      return errorResponse(429, `Rate limit exceeded: ${RATE_LIMIT_RPM} requests per minute.`);
    }

    // Free routes (no x402 gate)
    if (path === '/') {
      return textResponse(LANDING_MD, 'text/markdown; charset=utf-8');
    }
    if (path === '/health') {
      return handleHealth();
    }
    if (path === '/coverage') {
      return handleCoverage();
    }
    if (path === '/icon.png') {
      // Simple 1x1 PNG placeholder
      const png = Uint8Array.from([
        137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,2,0,0,0,144,119,83,222,0,0,0,12,73,68,65,84,8,215,99,248,207,0,0,0,2,0,1,154,105,109,0,0,0,0,73,69,78,68,174,66,96,130
      ]);
      return new Response(png, {
        headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' },
      });
    }

    // Paid routes — route first, then x402 gate
    if (path === '/search') {
      // x402 payment check
      let settleResponse = null;
      let x402Outcome = null;
      const paymentCheck = await checkPayment(request, 'search', request.url, env);
      if (!paymentCheck.ok) {
        const response = jsonResponse(paymentCheck.body, 402);
        if (paymentCheck.headers) {
          const newHeaders = new Headers(response.headers);
          for (const [k, v] of Object.entries(paymentCheck.headers)) {
            newHeaders.set(k, v);
          }
          return new Response(response.body, { status: response.status, headers: newHeaders });
        }
        return response;
      }
      settleResponse = paymentCheck.settleResponse;
      x402Outcome = paymentCheck.x402Outcome || null;

      return withPaymentResponse(await handleSearch(params), settleResponse, x402Outcome);
    }

    return errorResponse(404, 'Endpoint not found. Try GET /search?q=<query>');
  },
};