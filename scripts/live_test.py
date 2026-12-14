#!/usr/bin/env python3
"""
Live test for the x402 Web Search API backend.
Tests DDG Lite parsing and outputs sample results for the README.
"""
import json
import re
import urllib.parse
import urllib.request
import html as html_mod


def test_ddg_search(query, limit=10):
    """Test DuckDuckGo Lite search and return structured results."""
    url = 'https://lite.duckduckgo.com/lite/'
    data = urllib.parse.urlencode({'q': query}).encode()
    req = urllib.request.Request(url, data=data, headers={
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Content-Type': 'application/x-www-form-urlencoded'
    })
    resp = urllib.request.urlopen(req, timeout=15)
    html = resp.read().decode('utf-8', errors='replace')

    # Parse DDG Lite table format
    rows = re.findall(r'<tr>(.*?)</tr>', html, re.DOTALL)
    results = []
    i = 0
    while i < len(rows) and len(results) < limit:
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


if __name__ == '__main__':
    test_queries = [
        'latest AI news 2026',
        'Python async programming tutorial',
        'US stock market today',
    ]

    for q in test_queries:
        print(f'\n=== Query: "{q}" ===')
        try:
            results = test_ddg_search(q, limit=5)
            print(f'Results: {len(results)}')
            for r in results:
                print(f'  TITLE: {r["title"][:80]}')
                print(f'  URL:   {r["url"][:80]}')
                print(f'  SNIPP: {r["snippet"][:80]}')
                print()
        except Exception as e:
            print(f'  ERROR: {e}')