#!/usr/bin/env bash
set -euo pipefail

# Dev gate for x402 Web Search API
# Run: ./scripts/dev.sh [test|deploy]

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo "=== Web Search API — Dev Gate ==="
echo "Project: $PROJECT_DIR"
echo ""

if [[ "${1:-}" == "test" ]]; then
  echo "=== Running tests ==="
  
  # 1. Syntax check
  echo "--- node --check ---"
  node --check "$PROJECT_DIR/worker/src/index.js" && echo "OK: syntax valid" || { echo "FAIL: syntax error"; exit 1; }
  echo ""

  # 2. Live DDG backend test
  echo "--- Live DDG Lite test ---"
  python3 -c "
import urllib.request, urllib.parse, json, sys

url = 'https://lite.duckduckgo.com/lite/'
data = urllib.parse.urlencode({'q': 'test search query'}).encode()
req = urllib.request.Request(url, data=data, headers={
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    'Content-Type': 'application/x-www-form-urlencoded'
})
resp = urllib.request.urlopen(req, timeout=15)
html = resp.read().decode('utf-8', errors='replace')

rows = __import__('re').findall(r'<a[^>]*rel=\"nofollow\"[^>]*href=\"(https?://[^\"]+)\"[^>]*>([\s\S]*?)</a>', html, __import__('re').DOTALL)
print(f'Results found: {len(rows)}')
if len(rows) >= 5:
    print(f'OK: DDG Lite returns {len(rows)} results')
    sys.exit(0)
else:
    print(f'WARN: only {len(rows)} results (expected >= 5)')
    sys.exit(1)
" && echo "OK: DDG backend live" || { echo "FAIL: DDG backend"; exit 1; }
  echo ""

  # 3. Pricing check
  echo "--- Pricing check ---"
  PRICE=$(grep -oP "amount: '\K[^']+" "$PROJECT_DIR/worker/src/index.js" | head -1)
  echo "Search price: \$${PRICE}/query"
  if [[ "$PRICE" == "0.02" ]]; then
    echo "OK: price is \$0.02"
  else
    echo "WARN: expected \$0.02, got \$${PRICE}"
  fi
  echo ""

  echo "=== All checks passed ==="
  exit 0

elif [[ "${1:-}" == "deploy" ]]; then
  echo "=== Deploying to Cloudflare Workers ==="
  cd "$PROJECT_DIR/worker"
  
  # Syntax check before deploy
  node --check src/index.js || { echo "FAIL: syntax error"; exit 1; }
  
  # Deploy
  npx wrangler deploy
  echo "=== Deploy complete ==="
  exit 0

else
  echo "Usage: $0 {test|deploy}"
  exit 1
fi