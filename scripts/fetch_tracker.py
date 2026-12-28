#!/usr/bin/env python3
"""
Automated journal & hotspot paper tracker for pfzhao-site.
Uses Python 3 standard library only (zero pip dependencies, no API keys required).
Primary source: OpenAlex API (with optional OPENALEX_API_KEY env var).
Automatic fallback: Crossref REST API (if OpenAlex is rate-limited on shared IP).
"""

import datetime
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
MAILTO = "pfzhao-tracker@bucea.edu.cn"
USER_AGENT = f"pfzhao-site-tracker/1.0 (mailto:{MAILTO})"
OPENALEX_KEY = os.environ.get("OPENALEX_API_KEY", "").strip()

JOURNALS = [
    {"name": "Transportation Research Part A: Policy and Practice", "short": "TR Part A", "issn": "0965-8564"},
    {"name": "Transportation Research Part B: Methodological", "short": "TR Part B", "issn": "0191-2615"},
    {"name": "Transportation Research Part C: Emerging Technologies", "short": "TR Part C", "issn": "0968-090X"},
    {"name": "Transportation Research Part D: Transport and Environment", "short": "TR Part D", "issn": "1361-9209"},
    {"name": "Transportation Research Part E: Logistics and Transportation Review", "short": "TR Part E", "issn": "1366-5545"},
    {"name": "IEEE Transactions on Intelligent Transportation Systems", "short": "IEEE T-ITS", "issn": "1524-9050"},
    {"name": "IET Intelligent Transport Systems", "short": "IET ITS", "issn": "1751-956X"},
    {"name": "Expert Systems with Applications", "short": "ESWA", "issn": "0957-4174"},
    {"name": "Energy", "short": "Energy", "issn": "0360-5442"},
    {"name": "Transport Policy", "short": "Transport Policy", "issn": "0967-070X"},
]

HOTSPOTS = [
    {
        "key": "交能融合与快充",
        "query": "vehicle-to-grid OR EV fast charging OR highway service area charging",
        "crossref_query": "electric vehicle fast charging vehicle-to-grid highway service area",
    },
    {
        "key": "低空交通与垂直起降场",
        "query": "urban air mobility OR vertiport OR low-altitude UAV traffic",
        "crossref_query": "urban air mobility vertiport low-altitude UAV traffic",
    },
    {
        "key": "共享停车与博弈优化",
        "query": "shared parking OR parking allocation OR evolutionary game parking",
        "crossref_query": "shared parking allocation evolutionary game optimization",
    },
    {
        "key": "交通大模型与智能体",
        "query": "large language model transportation OR LLM traffic agent",
        "crossref_query": "large language model transportation traffic agent",
    },
    {
        "key": "差分隐私与数据安全",
        "query": "differential privacy machine learning OR privacy-preserving learning",
        "crossref_query": "differential privacy machine learning privacy-preserving",
    },
    {
        "key": "交通物流",
        "query": "freight transportation OR urban logistics OR electric heavy trucks OR multimodal logistics",
        "crossref_query": "freight transportation urban logistics electric trucks multimodal",
    },
    {
        "key": "数学优化方法",
        "query": "mixed-integer programming transportation OR robust optimization transportation OR stochastic optimization traffic",
        "crossref_query": "mixed-integer programming robust stochastic optimization transportation",
    },
    {
        "key": "交通安全",
        "query": "traffic safety crash risk OR pedestrian conflict OR autonomous vehicle safety",
        "crossref_query": "traffic safety crash risk pedestrian conflict autonomous vehicle",
    },
]

PER_CATEGORY = 10


def http_get_json(url: str, retries: int = 3, timeout: int = 25):
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    for attempt in range(retries):
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 429:
                if "api.openalex.org" in url:
                    raise RuntimeError("OPENALEX_429")
                time.sleep(1.8 * (attempt + 1))
            elif e.code >= 500:
                time.sleep(1.5 * (attempt + 1))
            else:
                raise
        except Exception:
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}")


def reconstruct_abstract(inverted_index) -> str:
    if not inverted_index or not isinstance(inverted_index, dict):
        return ""
    words = []
    for word, positions in inverted_index.items():
        if not isinstance(positions, list):
            continue
        for pos in positions:
            words.append((pos, word))
    words.sort(key=lambda x: x[0])
    text = " ".join(w for _, w in words)
    return re.sub(r"\s+", " ", text).strip()


def clean_html_text(raw: str) -> str:
    if not raw:
        return ""
    text = re.sub(r"<[^>]+>", " ", raw)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def clean_doi(raw: str) -> str:
    if not raw:
        return ""
    return re.sub(r"^https?://(dx\.)?doi\.org/", "", raw.strip(), flags=re.I)


def make_id(doi: str, fallback: str) -> str:
    base = doi if doi else fallback
    slug = re.sub(r"[^a-zA-Z0-9._-]+", "-", base).strip("-").lower()
    return slug[:96] or "item"


def parse_openalex_work(w: dict, category: str, default_journal: str = "") -> dict:
    title = clean_html_text(w.get("title") or w.get("display_name") or "")
    authors = []
    for a in (w.get("authorships") or [])[:12]:
        name = (a.get("author") or {}).get("display_name")
        if name:
            authors.append(name.strip())
    src = ((w.get("primary_location") or {}).get("source") or {}).get("display_name") or default_journal
    date = (w.get("publication_date") or str(w.get("publication_year") or "")).strip()
    doi = clean_doi(w.get("doi") or "")
    url = f"https://doi.org/{doi}" if doi else (w.get("id") or "")
    abstract = reconstruct_abstract(w.get("abstract_inverted_index"))
    cited = int(w.get("cited_by_count") or 0)
    oid = (w.get("id") or "").replace("https://openalex.org/", "")
    return {
        "id": make_id(doi, oid or title[:40]),
        "title": title,
        "authors": authors,
        "journal": src,
        "date": date,
        "abstract": abstract,
        "doi": doi,
        "url": url,
        "category": category,
        "cited_by_count": cited,
    }


def extract_crossref_date(item: dict) -> str:
    for key in ("published-online", "published-print", "published", "issued", "created"):
        parts = (item.get(key) or {}).get("date-parts")
        if parts and parts[0]:
            p = parts[0]
            y = str(p[0])
            m = f"{int(p[1]):02d}" if len(p) > 1 else "01"
            d = f"{int(p[2]):02d}" if len(p) > 2 else "01"
            return f"{y}-{m}-{d}"
    return ""


def parse_crossref_work(item: dict, category: str, default_journal: str = "") -> dict:
    titles = item.get("title") or []
    title = clean_html_text(titles[0] if titles else "")
    authors = []
    for a in (item.get("author") or [])[:12]:
        given = (a.get("given") or "").strip()
        family = (a.get("family") or "").strip()
        full = f"{given} {family}".strip() or (a.get("name") or "").strip()
        if full:
            authors.append(full)
    containers = item.get("container-title") or []
    journal = clean_html_text(containers[0]) if containers else default_journal
    date = extract_crossref_date(item)
    doi = clean_doi(item.get("DOI") or "")
    url = f"https://doi.org/{doi}" if doi else (item.get("URL") or "")
    abstract = clean_html_text(item.get("abstract") or "")
    cited = int(item.get("is-referenced-by-count") or 0)
    return {
        "id": make_id(doi, title[:48]),
        "title": title,
        "authors": authors,
        "journal": journal or default_journal,
        "date": date,
        "abstract": abstract,
        "doi": doi,
        "url": url,
        "category": category,
        "cited_by_count": cited,
    }


def openalex_url(path: str, params: dict) -> str:
    p = dict(params)
    p["mailto"] = MAILTO
    if OPENALEX_KEY:
        p["api_key"] = OPENALEX_KEY
    return f"https://api.openalex.org/{path}?{urllib.parse.urlencode(p)}"


def fetch_journal_openalex(j: dict):
    url = openalex_url(
        "works",
        {
            "filter": f"primary_location.source.issn:{j['issn']},type:article",
            "sort": "publication_date:desc",
            "per-page": str(PER_CATEGORY + 2),
        },
    )
    data = http_get_json(url)
    items = []
    seen = set()
    for w in data.get("results") or []:
        parsed = parse_openalex_work(w, j["name"], j["name"])
        if not parsed["title"] or parsed["id"] in seen:
            continue
        seen.add(parsed["id"])
        items.append(parsed)
        if len(items) >= PER_CATEGORY:
            break
    return items


def fetch_journal_crossref(j: dict):
    params = urllib.parse.urlencode(
        {
            "filter": "type:journal-article",
            "sort": "published",
            "order": "desc",
            "rows": str(PER_CATEGORY + 4),
            "mailto": MAILTO,
        }
    )
    url = f"https://api.crossref.org/journals/{j['issn']}/works?{params}"
    data = http_get_json(url)
    items = []
    seen = set()
    for w in (data.get("message") or {}).get("items") or []:
        parsed = parse_crossref_work(w, j["name"], j["name"])
        if not parsed["title"] or parsed["id"] in seen:
            continue
        # Skip errata / editorial board placeholders when possible
        low = parsed["title"].lower()
        if low in ("editorial board", "contents", "index", "front matter", "back matter"):
            continue
        seen.add(parsed["id"])
        items.append(parsed)
        if len(items) >= PER_CATEGORY:
            break
    return items


def fetch_hotspot_openalex(h: dict, since: str):
    url = openalex_url(
        "works",
        {
            "search": h["query"],
            "filter": f"from_publication_date:{since},type:article",
            "sort": "publication_date:desc",
            "per-page": str(PER_CATEGORY + 4),
        },
    )
    data = http_get_json(url)
    items = []
    seen = set()
    for w in data.get("results") or []:
        parsed = parse_openalex_work(w, h["key"], "")
        if not parsed["title"] or parsed["id"] in seen:
            continue
        seen.add(parsed["id"])
        items.append(parsed)
        if len(items) >= PER_CATEGORY:
            break
    return items


def fetch_hotspot_crossref(h: dict, since: str):
    params = urllib.parse.urlencode(
        {
            "query": h["crossref_query"],
            "filter": f"from-pub-date:{since},type:journal-article",
            "sort": "relevance",
            "rows": "20",
            "mailto": MAILTO,
        }
    )
    url = f"https://api.crossref.org/works?{params}"
    data = http_get_json(url)
    candidates = []
    seen = set()
    for w in (data.get("message") or {}).get("items") or []:
        parsed = parse_crossref_work(w, h["key"], "")
        if not parsed["title"] or parsed["id"] in seen:
            continue
        seen.add(parsed["id"])
        candidates.append(parsed)
    candidates.sort(key=lambda x: x["date"], reverse=True)
    return candidates[:PER_CATEGORY]


def main():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    now_iso = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    since_date = (datetime.date.today() - datetime.timedelta(days=540)).isoformat()

    use_openalex = True
    sources_used = set()

    journal_items = []
    journal_meta = []
    for j in JOURNALS:
        items = []
        if use_openalex:
            try:
                items = fetch_journal_openalex(j)
                sources_used.add("openalex")
            except RuntimeError as e:
                if "OPENALEX_429" in str(e):
                    print("[info] OpenAlex rate-limited on this IP; switching to Crossref fallback.", file=sys.stderr)
                    use_openalex = False
                else:
                    print(f"[warn] OpenAlex failed for {j['name']}: {e}", file=sys.stderr)
            except Exception as e:
                print(f"[warn] OpenAlex error for {j['name']}: {e}", file=sys.stderr)
        if not items:
            try:
                items = fetch_journal_crossref(j)
                sources_used.add("crossref")
            except Exception as e:
                print(f"[error] Crossref failed for {j['name']}: {e}", file=sys.stderr)
        journal_items.extend(items)
        journal_meta.append({
            "name": j["name"],
            "short": j["short"],
            "issn": j["issn"],
            "count": len(items),
        })
        print(f"Journal {j['short']}: {len(items)} papers")
        time.sleep(0.6)

    journal_items.sort(key=lambda x: x["date"], reverse=True)

    hotspot_items = []
    hotspot_meta = []
    for h in HOTSPOTS:
        items = []
        if use_openalex:
            try:
                items = fetch_hotspot_openalex(h, since_date)
                sources_used.add("openalex")
            except RuntimeError as e:
                if "OPENALEX_429" in str(e):
                    print("[info] OpenAlex rate-limited; switching to Crossref fallback.", file=sys.stderr)
                    use_openalex = False
                else:
                    print(f"[warn] OpenAlex failed for {h['key']}: {e}", file=sys.stderr)
            except Exception as e:
                print(f"[warn] OpenAlex error for {h['key']}: {e}", file=sys.stderr)
        if not items:
            try:
                items = fetch_hotspot_crossref(h, since_date)
                sources_used.add("crossref")
            except Exception as e:
                print(f"[error] Crossref failed for {h['key']}: {e}", file=sys.stderr)
        hotspot_items.extend(items)
        hotspot_meta.append({
            "key": h["key"],
            "label": h["key"],
            "query": h["query"],
            "count": len(items),
        })
        print(f"Hotspot {h['key']}: {len(items)} papers")
        time.sleep(0.6)

    hotspot_items.sort(key=lambda x: x["date"], reverse=True)

    source_label = "+".join(sorted(sources_used)) if sources_used else "none"
    (DATA_DIR / "journals.json").write_text(
        json.dumps(
            {
                "updated_at": now_iso,
                "source": source_label,
                "journals": journal_meta,
                "items": journal_items,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    (DATA_DIR / "hotspots.json").write_text(
        json.dumps(
            {
                "updated_at": now_iso,
                "source": source_label,
                "themes": hotspot_meta,
                "items": hotspot_items,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    lib_path = DATA_DIR / "library.json"
    if not lib_path.exists():
        lib_path.write_text(
            json.dumps({"updated_at": now_iso, "items": []}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    print(f"Done. journals={len(journal_items)}, hotspots={len(hotspot_items)}, source={source_label}")


if __name__ == "__main__":
    main()
