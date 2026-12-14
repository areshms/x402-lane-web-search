# Bazaar Listing Draft — Web Search API

## Resource metadata

```json
{
  "serviceName": "Web Search API",
  "tags": ["web search", "agent search", "serp", "duckduckgo"],
  "iconUrl": "https://web-search.ares-hms.workers.dev/icon.png",
  "description": "Agent-grade web search returning clean structured results (title/url/snippet/date). $0.02/query, no API key needed. Powered by DuckDuckGo Lite. Pay-per-call in USDC on Base via x402."
}
```

## Route: GET /search

**Price:** $0.02 USD (20000 USDC atomic units)

**Input:**
```
?q=<query>&limit=<N>
```
- `q` (required): free-form search query
- `limit` (optional, 1-20, default 10): max results

**Output example:**
```json
{
  "query": "latest AI news 2026",
  "count": 10,
  "provider": "duckduckgo",
  "results": [
    {
      "title": "AI Agents Market Report 2026",
      "url": "https://example.com/report",
      "snippet": "Market valued at $12.06B in 2026...",
      "date": null,
      "source": "duckduckgo"
    }
  ]
}
```

## Bazaar extension (emitted in 402 challenge)

Already wired in `worker/src/index.js` as `BAZAAR_EXTS.search`. CDP indexes after first settled payment.

## Discovery submission

1. Deploy worker to `web-search.ares-hms.workers.dev`
2. Make one paid call to `/search` to settle a payment (ads Bazaar extension)
3. CDP indexes within ~15 minutes
4. Verify: `search_resources` with `urlSubstring="web-search"` and `curatedOnly=false`

## Search keywords

- "web search API"
- "agent search"
- "serp API"
- "$0.02 web search"
- "duckduckgo API"

## Before deploy

- [ ] Set `MERCHANT_ADDRESS` as wrangler secret
- [ ] Set `CDP_API_KEY_ID` / `CDP_API_KEY_SECRET`
- [ ] Verify worker syntax: `node --check src/index.js`
- [ ] Test live DDG backend: `python3 scripts/live_test.py`
- [ ] Run dev gate: `./scripts/dev.sh test`