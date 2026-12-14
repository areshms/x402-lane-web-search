# Web Search API — x402 Lane

**Agent-grade web search endpoint. $0.02/query. No API key needed to use (Brave API key required on the backend).**

Returns clean structured JSON: `title`, `url`, `snippet`, `date`. Backed by Brave Search API (primary) + DuckDuckGo Lite (fallback).

Built on the [x402 protocol](https://docs.cdp.coinbase.com/x402/docs/welcome) — pay-per-call in USDC on Base, settled atomically via the Coinbase CDP facilitator.

## Why this exists

AI agents need web search. Every data pipeline, every research agent, every market monitor hits a search engine. Existing options: Bing ($7/1K calls), Google ($5/1K), SerpAPI ($50/mo min). This is **$0.02/query, no minimum, no API key, no account**.

## Scanner evidence

From the x402 market scan (2026-12-13):

> OneShot person-lookup = **9,957 calls / 2 payers / 30d** — first big demand print in the enrichment family
> Clone queue #3: **web-search $0.02** — 4th week at zero build; one deploy = 3 paying routes (~$165–500/mo potential)
> Bazaar median $0.005, ex-farm base GREW 30,071 → 32,757 (+8.9% WoW)

A $0.02 search endpoint at the median Bazaar price point competes while the x402 ecosystem is still growing.

## Endpoints

### Paid

| Endpoint | Price | Description |
|---|---|---|
| `GET /search?q=<query>&limit=<N>` | $0.02 | Web search. Returns JSON results. |

Params: `q` (required) — free-form search text; `limit` (optional, 1-20, default 10) — max results.

### Free

| Endpoint | Description |
|---|---|
| `GET /` | Landing page (markdown) |
| `GET /health` | Health check + rate limit info |
| `GET /coverage` | Backend coverage and status |

## Sample response

```json
{
  "query": "AI agents market research 2026 trends",
  "count": 5,
  "provider": "duckduckgo",
  "results": [
    {
      "title": "AI Agents Market Report 2026 - Research and Markets",
      "url": "https://www.researchandmarkets.com/reports/6103459/ai-agents-market-report",
      "snippet": "The AI Agents Market, valued at USD 12.06B in 2026, is projected to reach USD 53.2B by 2030, growing at a 44.9% CAGR.",
      "date": null,
      "source": "duckduckgo"
    },
    {
      "title": "65 AI Agent Statistics 2026: Market Growth, ROI & Industry Trends",
      "url": "https://azumo.com/artificial-intelligence/ai-insights/ai-agent-statistics",
      "snippet": "Explore 65 AI agent statistics for 2026 covering adoption rates, ROI, market growth, and enterprise trends.",
      "date": null,
      "source": "duckduckgo"
    }
  ]
}
```

## Payment flow

1. `GET /search?q=test` → HTTP 402 + `PAYMENT-REQUIRED` header (base64 JSON challenge)
2. Decode challenge → sign EIP-3005 Permit2 transfer (USDC on Base, chainId 8453)
3. Replay `GET /search?q=test` with `PAYMENT-SIGNATURE: <base64url signed payload>`
4. HTTP 200 + JSON results + `PAYMENT-RESPONSE` settle receipt

**Merchant facts:**
- payTo: `0xc30B886C0dba8781263794b58Da45E5ea39eAFE5`
- Network: Base (`eip155:8453`)
- Asset: USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, 6 decimals)
- Scheme: exact, permit2
- Facilitator: CDP x402

## Rate limits

20 requests/minute per IP (60 RPM on free endpoints). DuckDuckGo Lite rate-limits aggressively in practice — the in-memory cache helps absorb bursts.

## Backend architecture

```
Agent → Cloudflare Worker (x402 gate) → Brave Search API (primary)  → Parsed JSON
         │                               (requires BRAVE_API_KEY)
         │                          └── DuckDuckGo Lite (fallback)  → Parsed JSON
         │                               (free, no API key)
         └── KV cache (2-min TTL)
```

Brave Search API is the primary backend (2000 free queries/month on free tier). DuckDuckGo Lite serves as a fallback when Brave is unavailable. Both are aggregated into the same response schema.

## ToS & Honesty

- **Brave Search API**: Accessed under Brave's [Search API Terms of Service](https://brave.com/search/api-terms/). The backend uses a registered API key. Users should be aware that Brave may collect query data per their privacy policy.
- **DuckDuckGo Lite**: Accessed via the free, publicly available HTML interface at lite.duckduckgo.com. No API agreement applies; DuckDuckGo's [general terms](https://duckduckgo.com/terms) govern.

The worker negotiates between backends transparently. Paid callers always get the $0.02 per query regardless of which backend serves the request.

## Directory structure

```
x402-lane-web-search/
├── README.md                 # This file
├── worker/
│   ├── wrangler.toml        # Cloudflare Workers config
│   ├── .env.example         # Secret placeholders
│   └── src/
│       └── index.js         # Main worker (x402 gate + DDG backend)
├── scripts/
│   ├── dev.sh               # Dev gate: test/lint/deploy
│   ├── live_test.py         # Live DDG backend test
│   └── test_local.py        # Full test suite
├── data/                    # (empty — all data is live from DDG)
└── docs/
    └── bazaar-listing.md    # Bazaar catalog listing draft
```

## Development

```bash
# Run all tests
./scripts/dev.sh test
# or
python3 scripts/test_local.py

# Deploy to Cloudflare Workers
./scripts/dev.sh deploy
```

## Deployment

1. Clone + `cd worker`
2. `npm install`
3. Set secrets: `wrangler secret put MERCHANT_ADDRESS` (and CDP keys)
4. `npx wrangler deploy`

## Bazaar listing

This API is designed for [Coinbase Bazaar](https://docs.cdp.coinbase.com/x402/seller/get-discovered) discovery. See `docs/bazaar-listing.md` for the listing draft. The worker emits `extensions.bazaar` in every 402 challenge, enabling automatic agent discovery after the first settled payment.

## License

MIT — built by HMS LLC for the x402 ecosystem.