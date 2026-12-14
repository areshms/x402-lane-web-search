# BUYER STORY — Web Search API (web-search.ares-hms.workers.dev)

## WHAT THIS DOES
An agent needs real-time web results mid-run: type an `?q=`, get back `results[]` of `{title, url, snippet, date}` (10 per call), JSON in well under 5 seconds. Brave Search powers the primary backend with DuckDuckGo Lite as fallback; repeated queries are KV-cached (100s). No account, no key — the x402 challenge is the only handshake.

## BEFORE / AFTER
| | Before | After (this lane) |
|---|---|---|
| Account | Google CSE (100/day free, then $5/1k + console setup), Serper.dev ($0.30/1k, pre-funded credits, API key), Brave Search API (2k/mo free + key + account) | **None** — $0.02 USDC per query, agent-native |
| Commitment | Serper-class: pre-funded credit packs and keys to rotate | $0.02 per call, zero floor, zero keys |
| Integration | Key provisioning + per-provider rate plumbing + result-shape glue | One challenge → one transfer → verified live: settle tx `0xd918b37d9947ca4545d9177d4e561d6e07374aa34b6d65c095759b3e9beba48c` returned 10 real Brave results |
| Unit price | Search-family comp median $0.02–$0.05 per query on Bazaar | $0.02 — at the median |

## PRICE DECISION (recorded)
$0.02 matches the scan comp median for search-family lanes. Backends are free-tier (Brave primary / DDG fallback) with the ToS disclosure in the README; margin is $0 per call by design — this lane exists for marketplace presence + traffic, with honest disclosure.
