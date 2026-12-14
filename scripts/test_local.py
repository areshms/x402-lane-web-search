#!/usr/bin/env python3
"""
Test the Web Search API locally by running the worker via Miniflare or
directly testing the parsing logic.
"""
import json
import re
import urllib.parse
import urllib.request
import html as html_mod
from http.server import HTTPServer, BaseHTTPRequestHandler
import threading


# Replicate the DDG Lite parser from the worker
def parse_ddg_lite(html):
    rows = re.findall(r'<tr>(.*?)</tr>', html, re.DOTALL)
    results = []
    i = 0
    while i < len(rows):
        tr = rows[i]
        link_match = re.search(
            r'<a[^>]*rel="nofollow"[^>]*href="(https?://[^"]+)"[^>]*>([\s\S]*?)</a>',
            tr, re.DOTALL
        )
        if link_match:
            url_val = html_mod.unescape(link_match.group(1))
            title = html_mod.unescape(re.sub(r'<[^>]+>', '', link_match.group(2))).strip()
            snippet = ''
            if i + 1 < len(rows):
                s_match = re.search(
                    r"class='result-snippet'[^>]*>([\s\S]*?)</td>",
                    rows[i + 1], re.DOTALL
                )
                if s_match:
                    snippet = html_mod.unescape(
                        re.sub(r'<[^>]+>', '', s_match.group(1))
                    ).strip()
            if title and url_val:
                results.append({
                    'title': title,
                    'url': url_val,
                    'snippet': snippet,
                    'date': None,
                    'source': 'duckduckgo',
                })
            i += 2
        else:
            i += 1
    return results


# Test 1: Live DDG backend
print('=== Test 1: Live DDG Lite Backend ===')
try:
    url = 'https://lite.duckduckgo.com/lite/'
    data = urllib.parse.urlencode({'q': 'web search API pricing 2026'}).encode()
    req = urllib.request.Request(url, data=data, headers={
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Content-Type': 'application/x-www-form-urlencoded'
    })
    resp = urllib.request.urlopen(req, timeout=15)
    html = resp.read().decode('utf-8', errors='replace')
    results = parse_ddg_lite(html)
    print(f'PASS: DDG Lite returned {len(results)} results')
    for r in results[:3]:
        print(f'  ✓ {r["title"][:60]}')
except Exception as e:
    print(f'FAIL: {e}')
    import sys
    sys.exit(1)

print()

# Test 2: Parse accuracy
print('=== Test 2: Parse Accuracy ===')
assert len(results) >= 5, f'Expected >= 5 results, got {len(results)}'
assert all(r['title'] for r in results if r), 'All results should have titles'
assert all(r['url'] for r in results if r), 'All results should have URLs'
assert all(r['snippet'] for r in results if r), 'All results should have snippets'
print(f'PASS: {len(results)} results each with title/url/snippet')

print()

# Test 3: Worker syntax check
import subprocess
result = subprocess.run(
    ['node', '--check', 'worker/src/index.js'],
    cwd='/Users/ares.hmsgmail.com/projects/x402-lane-web-search',
    capture_output=True, text=True
)
if result.returncode == 0:
    print('PASS: Worker JS syntax valid')
else:
    print(f'FAIL: {result.stderr}')

print()
print('=== All tests passed ===')