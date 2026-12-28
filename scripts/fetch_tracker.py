#!/usr/bin/env python3
"""
Automated 63-journal rolling incremental + historical backfill & 8-hotspot tracker for pfzhao-site.
Uses Python 3 standard library only (zero pip dependencies, no API keys required).
Primary source: OpenAlex API (optional OPENALEX_API_KEY env var).
Automatic fallback: Crossref REST API by ISSN / query.
"""

import argparse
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
STATE_PATH = DATA_DIR / "tracker-state.json"
JOURNALS_PATH = DATA_DIR / "journals.json"
HOTSPOTS_PATH = DATA_DIR / "hotspots.json"
LIBRARY_PATH = DATA_DIR / "library.json"

MAILTO = "pfzhao-tracker@bucea.edu.cn"
USER_AGENT = f"pfzhao-site-tracker/2.0 (mailto:{MAILTO})"
OPENALEX_KEY = os.environ.get("OPENALEX_API_KEY", "").strip()

MIN_BACKFILL_YEAR = 2018
NEW_BATCH_SIZE = 5
INITIAL_SEED_LIMIT = 6
BACKFILL_PAGE_SIZE = 6
MAX_BACKFILL_PAGES_PER_YEAR = 3
MAX_POOL_PER_JOURNAL = 100
HOTSPOT_PER_THEME = 10

TIERS = [
    {"id": "tier0", "label": "原有核心", "full": "核心在追（原有 10 刊）"},
    {"id": "tier1", "label": "UTD24", "full": "UTD24 运筹与管理顶刊"},
    {"id": "tier2", "label": "中科院一区", "full": "中科院一区国际核心（含钻石OA）"},
    {"id": "tier3", "label": "科协 T1/T2", "full": "中国科协 T1/T2 国际权威"},
    {"id": "tier4", "label": "国内顶级中文", "full": "国内顶级中文期刊（科协 T1 / EI）"},
]
TIER_LABELS = {t["id"]: t["label"] for t in TIERS}

# All 63 journals with verified ISSNs and OpenAlex primary_location.source.id
JOURNALS = [
    # Tier 0: 核心在追 (10)
    {"id": "tr-a", "tier": "tier0", "name": "Transportation Research Part A: Policy and Practice", "short": "TR Part A", "issn": "0965-8564", "oa_id": "S159637997"},
    {"id": "tr-b", "tier": "tier0", "name": "Transportation Research Part B: Methodological", "short": "TR Part B", "issn": "0191-2615", "oa_id": "S96305778"},
    {"id": "tr-c", "tier": "tier0", "name": "Transportation Research Part C: Emerging Technologies", "short": "TR Part C", "issn": "0968-090X", "oa_id": "S64511102"},
    {"id": "tr-d", "tier": "tier0", "name": "Transportation Research Part D: Transport and Environment", "short": "TR Part D", "issn": "1361-9209", "oa_id": "S45181156"},
    {"id": "tr-e", "tier": "tier0", "name": "Transportation Research Part E: Logistics and Transportation Review", "short": "TR Part E", "issn": "1366-5545", "oa_id": "S173966628"},
    {"id": "ieee-tits", "tier": "tier0", "name": "IEEE Transactions on Intelligent Transportation Systems", "short": "IEEE T-ITS", "issn": "1524-9050", "oa_id": "S144771191"},
    {"id": "iet-its", "tier": "tier0", "name": "IET Intelligent Transport Systems", "short": "IET ITS", "issn": "1751-956X", "oa_id": "S155689059"},
    {"id": "eswa", "tier": "tier0", "name": "Expert Systems with Applications", "short": "ESWA", "issn": "0957-4174", "oa_id": "S13144211", "filter_query": "transportation OR traffic OR logistics OR vehicle routing OR mobility"},
    {"id": "energy", "tier": "tier0", "name": "Energy", "short": "Energy", "issn": "0360-5442", "oa_id": "S2497375143", "filter_query": "electric vehicle OR charging OR transport OR mobility OR V2G"},
    {"id": "transport-policy", "tier": "tier0", "name": "Transport Policy", "short": "Transport Policy", "issn": "0967-070X", "oa_id": "S186558940"},

    # Tier 1: UTD24 运筹与管理顶刊 (6)
    {"id": "ts", "tier": "tier1", "name": "Transportation Science", "short": "TS", "issn": "0041-1655", "oa_id": "S130252234"},
    {"id": "or", "tier": "tier1", "name": "Operations Research", "short": "OR", "issn": "0030-364X", "oa_id": "S125775545", "filter_query": "transportation OR traffic OR vehicle routing OR logistics OR mobility"},
    {"id": "ms", "tier": "tier1", "name": "Management Science", "short": "MS", "issn": "0025-1909", "oa_id": "S33323087", "filter_query": "transportation OR traffic OR mobility OR logistics OR ride-hailing"},
    {"id": "msom", "tier": "tier1", "name": "Manufacturing & Service Operations Management", "short": "M&SOM", "issn": "1523-4614", "oa_id": "S81410195", "filter_query": "logistics OR delivery OR mobility OR routing OR transportation"},
    {"id": "pom", "tier": "tier1", "name": "Production and Operations Management", "short": "POM", "issn": "1059-1478", "oa_id": "S149070780", "filter_query": "logistics OR intermodal OR transportation OR delivery OR mobility"},
    {"id": "ijoc", "tier": "tier1", "name": "INFORMS Journal on Computing", "short": "IJOC", "issn": "1091-9856", "oa_id": "S165318533", "filter_query": "vehicle routing OR transportation OR network optimization OR traffic"},

    # Tier 2: 中科院一区国际核心（含钻石OA）(20)
    {"id": "cacaie", "tier": "tier2", "name": "Computer-Aided Civil and Infrastructure Engineering", "short": "CACAIE", "issn": "1093-9687", "oa_id": "S206927758", "filter_query": "traffic OR transportation OR pavement OR bridge OR infrastructure OR vehicle"},
    {"id": "aap", "tier": "tier2", "name": "Accident Analysis & Prevention", "short": "AAP", "issn": "0001-4575", "oa_id": "S188336720"},
    {"id": "amar", "tier": "tier2", "name": "Analytic Methods in Accident Research", "short": "AMAR", "issn": "2213-6657", "oa_id": "S2898450762"},
    {"id": "transport-reviews", "tier": "tier2", "name": "Transport Reviews", "short": "Transport Reviews", "issn": "0144-1647", "oa_id": "S194388667"},
    {"id": "jtg", "tier": "tier2", "name": "Journal of Transport Geography", "short": "JTG", "issn": "0966-6923", "oa_id": "S80150607"},
    {"id": "transportation", "tier": "tier2", "name": "Transportation", "short": "Transportation", "issn": "0049-4488", "oa_id": "S62009534"},
    {"id": "tbs", "tier": "tier2", "name": "Travel Behaviour and Society", "short": "TBS", "issn": "2214-367X", "oa_id": "S2764874763"},
    {"id": "ieee-tiv", "tier": "tier2", "name": "IEEE Transactions on Intelligent Vehicles", "short": "IEEE T-IV", "issn": "2379-8858", "oa_id": "S4210199657"},
    {"id": "ieee-tvt", "tier": "tier2", "name": "IEEE Transactions on Vehicular Technology", "short": "IEEE TVT", "issn": "0018-9545", "oa_id": "S10936095"},
    {"id": "ieee-tase", "tier": "tier2", "name": "IEEE Transactions on Automation Science and Engineering", "short": "IEEE T-ASE", "issn": "1545-5955", "oa_id": "S34881539", "filter_query": "transportation OR traffic OR vehicle OR logistics OR routing"},
    {"id": "ejor", "tier": "tier2", "name": "European Journal of Operational Research", "short": "EJOR", "issn": "0377-2217", "oa_id": "S103321696", "filter_query": "transportation OR vehicle routing OR logistics OR traffic"},
    {"id": "omega", "tier": "tier2", "name": "Omega", "short": "Omega", "issn": "0305-0483", "oa_id": "S4210190151", "filter_query": "transportation OR routing OR logistics OR freight"},
    {"id": "cor", "tier": "tier2", "name": "Computers & Operations Research", "short": "COR", "issn": "0305-0548", "oa_id": "S173256270", "filter_query": "transportation OR vehicle routing OR logistics OR transit scheduling"},
    {"id": "applied-energy", "tier": "tier2", "name": "Applied Energy", "short": "Applied Energy", "issn": "0306-2619", "oa_id": "S109565702", "filter_query": "electric vehicle OR charging OR V2G OR transportation OR mobility"},
    {"id": "rser", "tier": "tier2", "name": "Renewable and Sustainable Energy Reviews", "short": "RSER", "issn": "1364-0321", "oa_id": "S68497187", "filter_query": "electric vehicle OR charging OR transportation OR mobility"},
    {"id": "scs", "tier": "tier2", "name": "Sustainable Cities and Society", "short": "SCS", "issn": "2210-6707", "oa_id": "S163634330", "filter_query": "transportation OR traffic OR mobility OR transit OR charging"},
    {"id": "cities", "tier": "tier2", "name": "Cities", "short": "Cities", "issn": "0264-2751", "oa_id": "S137445289", "filter_query": "transportation OR transit OR mobility OR parking OR TOD"},
    {"id": "ress", "tier": "tier2", "name": "Reliability Engineering & System Safety", "short": "RESS", "issn": "0951-8320", "oa_id": "S202403813", "filter_query": "transportation OR traffic OR rail OR maritime OR aviation OR network resilience"},
    {"id": "commtr", "tier": "tier2", "name": "Communications in Transportation Research", "short": "COMMTR", "issn": "2772-4247", "oa_id": "S4210178498", "badge": "钻石OA"},
    {"id": "jtte-en", "tier": "tier2", "name": "Journal of Traffic and Transportation Engineering (English Edition)", "short": "JTTE (En)", "issn": "2095-7564", "oa_id": "S4210170470", "badge": "钻石OA"},

    # Tier 3: 中国科协 T1/T2 国际权威 (14)
    {"id": "transportmetrica-a", "tier": "tier3", "name": "Transportmetrica A: Transport Science", "short": "Transportmetrica A", "issn": "2324-9935", "oa_id": "S4210177949"},
    {"id": "transportmetrica-b", "tier": "tier3", "name": "Transportmetrica B: Transport Dynamics", "short": "Transportmetrica B", "issn": "2168-0566", "oa_id": "S2498450034"},
    {"id": "jits", "tier": "tier3", "name": "Journal of Intelligent Transportation Systems", "short": "JITS", "issn": "1547-2450", "oa_id": "S172631016"},
    {"id": "tr-f", "tier": "tier3", "name": "Transportation Research Part F: Traffic Psychology and Behaviour", "short": "TR Part F", "issn": "1369-8478", "oa_id": "S51141438"},
    {"id": "asce-jte-a", "tier": "tier3", "name": "Journal of Transportation Engineering, Part A: Systems", "short": "ASCE JTE-A", "issn": "2473-2907", "oa_id": "S4210178838"},
    {"id": "asce-jte-b", "tier": "tier3", "name": "Journal of Transportation Engineering, Part B: Pavements", "short": "ASCE JTE-B", "issn": "2573-5438", "oa_id": "S4210235452"},
    {"id": "nets", "tier": "tier3", "name": "Networks and Spatial Economics", "short": "NETS", "issn": "1566-113X", "oa_id": "S80684715"},
    {"id": "trr", "tier": "tier3", "name": "Transportation Research Record", "short": "TRR", "issn": "0361-1981", "oa_id": "S145575934"},
    {"id": "vsd", "tier": "tier3", "name": "Vehicle System Dynamics", "short": "VSD", "issn": "0042-3114", "oa_id": "S59320183"},
    {"id": "jrtpm", "tier": "tier3", "name": "Journal of Rail Transport Planning & Management", "short": "JRTPM", "issn": "2210-9706", "oa_id": "S2898188555"},
    {"id": "imeche-f", "tier": "tier3", "name": "Proceedings of the Institution of Mechanical Engineers, Part F: Journal of Rail and Rapid Transit", "short": "Proc IMechE Part F", "issn": "0954-4097", "oa_id": "S97582030"},
    {"id": "mpm", "tier": "tier3", "name": "Maritime Policy & Management", "short": "MPM", "issn": "0308-8839", "oa_id": "S155850388"},
    {"id": "mel", "tier": "tier3", "name": "Maritime Economics & Logistics", "short": "MEL", "issn": "1479-2931", "oa_id": "S2764994788"},
    {"id": "jatm", "tier": "tier3", "name": "Journal of Air Transport Management", "short": "JATM", "issn": "0969-6997", "oa_id": "S99242495"},

    # Tier 4: 国内顶级中文期刊 (13)
    {"id": "cjht", "tier": "tier4", "name": "中国公路学报", "short": "中国公路学报", "issn": "1001-7372", "oa_id": "S2765015271"},
    {"id": "jtseit", "tier": "tier4", "name": "交通运输系统工程与信息", "short": "交工信", "issn": "1570-6672", "oa_id": "S99901373"},
    {"id": "jtte-cn", "tier": "tier4", "name": "交通运输工程学报", "short": "交通运输工程学报", "issn": "1671-1637", "oa_id": "S2764783009"},
    {"id": "jtju", "tier": "tier4", "name": "同济大学学报（自然科学版）", "short": "同济大学学报", "issn": "0253-374X", "oa_id": "S2764472295", "filter_query": "traffic OR transport OR railway OR vehicle OR road OR 交通 OR 道路 OR 铁道"},
    {"id": "jjlu", "tier": "tier4", "name": "吉林大学学报（工学版）", "short": "吉林大学学报", "issn": "1671-5497", "oa_id": "S2764628485", "filter_query": "traffic OR vehicle OR autonomous OR transport OR 交通 OR 车辆 OR 自动驾驶"},
    {"id": "jseu", "tier": "tier4", "name": "东南大学学报（自然科学版）", "short": "东南大学学报", "issn": "1001-0505", "oa_id": "S2765009323", "filter_query": "traffic OR transport OR road OR parking OR mobility OR 交通 OR 道路 OR 出行"},
    {"id": "jswjtu", "tier": "tier4", "name": "西南交通大学学报", "short": "西南交大学报", "issn": "0258-2724", "oa_id": "S4306535130", "filter_query": "traffic OR railway OR rail OR transport OR logistics OR 交通 OR 铁道 OR 轨道"},
    {"id": "jrs", "tier": "tier4", "name": "铁道学报", "short": "铁道学报", "issn": "1001-8360", "oa_id": "S2764399000"},
    {"id": "crs", "tier": "tier4", "name": "中国铁道科学", "short": "中国铁道科学", "issn": "1001-4632", "oa_id": "S2764783493"},
    {"id": "jrse", "tier": "tier4", "name": "铁道科学与工程学报", "short": "铁道科学与工程学报", "issn": "1672-7029", "oa_id": "S2764559799"},
    {"id": "setp", "tier": "tier4", "name": "系统工程理论与实践", "short": "系统工程理论与实践", "issn": "1000-6788", "oa_id": "S4306556622", "filter_query": "traffic OR transport OR logistics OR routing OR scheduling OR 交通 OR 物流 OR 调度"},
    {"id": "aas", "tier": "tier4", "name": "自动化学报", "short": "自动化学报", "issn": "0254-4156", "oa_id": "S23425967", "filter_query": "traffic OR autonomous vehicle OR routing OR signal control OR 交通 OR 自动驾驶 OR 车辆"},
    {"id": "cad", "tier": "tier4", "name": "控制与决策", "short": "控制与决策", "issn": "1001-0920", "oa_id": "S2764380666", "filter_query": "traffic OR vehicle OR routing OR scheduling OR logistics OR 交通 OR 车辆 OR 调度"},
]

HOTSPOTS = [
    {
        "key": "电动汽车充电",
        "query": "electric vehicle charging OR charging station OR vehicle-to-grid OR battery swapping OR EV fast charging",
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

STOP_CONCEPTS = {
    "computer science", "engineering", "mathematics", "business", "economics",
    "physics", "geography", "medicine", "chemistry", "biology", "psychology",
    "political science", "sociology", "environmental science", "materials science",
    "geology", "art", "history", "philosophy",
}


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
                    if attempt < retries - 1:
                        time.sleep(2.0 * (attempt + 1))
                        continue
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
    s = re.sub(r"<[^>]+>", " ", raw)
    s = html.unescape(s)
    return re.sub(r"\s+", " ", s).strip()


def trim_abstract(text: str, max_len: int = 420) -> str:
    s = re.sub(r"\s+", " ", (text or "")).strip()
    if len(s) <= max_len:
        return s
    cut = s[:max_len]
    # Avoid cutting mid-word for ASCII
    if " " in cut[max_len - 40:]:
        cut = cut.rsplit(" ", 1)[0]
    return cut.rstrip(" ,;:") + "…"


def norm_title(title: str) -> str:
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", (title or "").lower())


def dedup_key(item: dict) -> str:
    doi = (item.get("doi") or "").strip().lower()
    if doi:
        return "doi:" + doi
    nt = norm_title(item.get("title") or "")
    if nt:
        return "t:" + nt[:96]
    return "id:" + str(item.get("id") or "")


def extract_keywords_openalex(w: dict) -> list:
    tags = []
    seen = set()

    def push(name: str):
        n = re.sub(r"\s+", " ", (name or "")).strip()
        if not n or len(n) < 2 or len(n) > 48:
            return
        low = n.lower()
        if low in STOP_CONCEPTS or low in seen:
            return
        seen.add(low)
        tags.append(n)

    for kw in (w.get("keywords") or []):
        if isinstance(kw, dict):
            push(kw.get("display_name") or kw.get("keyword") or "")
        elif isinstance(kw, str):
            push(kw)
        if len(tags) >= 6:
            return tags

    for tp in (w.get("topics") or []):
        if isinstance(tp, dict):
            push(tp.get("display_name") or "")
        if len(tags) >= 6:
            return tags

    for c in (w.get("concepts") or []):
        if isinstance(c, dict) and (c.get("level") or 0) >= 1:
            push(c.get("display_name") or "")
        if len(tags) >= 6:
            return tags

    return tags[:6]


def parse_openalex_work(w: dict, journal: dict, fetched_at: str, source_mode: str) -> dict:
    doi_raw = w.get("doi") or ""
    doi = doi_raw.replace("https://doi.org/", "").replace("http://doi.org/", "").strip()
    title = clean_html_text(w.get("title") or w.get("display_name") or "")
    authors = []
    for a in (w.get("authorships") or [])[:5]:
        name = (a.get("author") or {}).get("display_name") or a.get("raw_author_name") or ""
        if name:
            authors.append(name)
    pub_date = (w.get("publication_date") or "").strip()
    pub_year = w.get("publication_year")
    if not pub_date and pub_year:
        pub_date = f"{pub_year}-01-01"
    if not pub_year and pub_date and len(pub_date) >= 4 and pub_date[:4].isdigit():
        pub_year = int(pub_date[:4])
    abstract = trim_abstract(reconstruct_abstract(w.get("abstract_inverted_index")), 420)
    oa_id = (w.get("id") or "").replace("https://openalex.org/", "")
    primary_loc = w.get("primary_location") or {}
    landing = primary_loc.get("landing_page_url") or (f"https://doi.org/{doi}" if doi else (w.get("id") or ""))
    j_name = journal["name"] if journal else ((primary_loc.get("source") or {}).get("display_name") or "")
    return {
        "id": doi or oa_id or norm_title(title)[:48],
        "title": title,
        "authors": authors,
        "abstract": abstract,
        "year": int(pub_year) if pub_year else 0,
        "date": pub_date,
        "pub_date": pub_date,
        "doi": doi,
        "url": landing,
        "journal_id": journal["id"] if journal else "",
        "journal": j_name,
        "journal_short": journal["short"] if journal else j_name,
        "category": j_name,
        "tier": journal["tier"] if journal else "",
        "tier_label": TIER_LABELS.get(journal["tier"], "") if journal else "",
        "keywords": extract_keywords_openalex(w),
        "cited_by_count": w.get("cited_by_count") or 0,
        "fetched_at": fetched_at,
        "source_mode": source_mode,
    }


def parse_crossref_work(w: dict, journal: dict, fetched_at: str, source_mode: str, category_override: str = "") -> dict:
    doi = (w.get("DOI") or "").strip()
    titles = w.get("title") or []
    title = clean_html_text(titles[0] if titles else "")
    authors = []
    for a in (w.get("author") or [])[:5]:
        given = (a.get("given") or "").strip()
        family = (a.get("family") or "").strip()
        full = f"{given} {family}".strip() or (a.get("name") or "").strip()
        if full:
            authors.append(full)
    pub_date = ""
    pub_year = 0
    for field in ("published-online", "published-print", "issued", "created"):
        parts = ((w.get(field) or {}).get("date-parts") or [[]])[0]
        if parts and parts[0]:
            pub_year = int(parts[0])
            y = str(parts[0]).zfill(4)
            m = str(parts[1]).zfill(2) if len(parts) > 1 and parts[1] else "01"
            d = str(parts[2]).zfill(2) if len(parts) > 2 and parts[2] else "01"
            pub_date = f"{y}-{m}-{d}"
            break
    abstract = trim_abstract(clean_html_text(w.get("abstract") or ""), 420)
    container = w.get("container-title") or []
    j_name = journal["name"] if journal else (container[0] if container else "")
    url = w.get("URL") or (f"https://doi.org/{doi}" if doi else "")
    subjects = [s for s in (w.get("subject") or []) if s and s.lower() not in STOP_CONCEPTS][:5]
    return {
        "id": doi or norm_title(title)[:48],
        "title": title,
        "authors": authors,
        "abstract": abstract,
        "year": pub_year,
        "date": pub_date,
        "pub_date": pub_date,
        "doi": doi,
        "url": url,
        "journal_id": journal["id"] if journal else "",
        "journal": j_name,
        "journal_short": journal["short"] if journal else j_name,
        "category": category_override or j_name,
        "tier": journal["tier"] if journal else "",
        "tier_label": TIER_LABELS.get(journal["tier"], "") if journal else "",
        "keywords": subjects,
        "cited_by_count": w.get("is-referenced-by-count") or 0,
        "fetched_at": fetched_at,
        "source_mode": source_mode,
    }


def openalex_works_query(filter_parts: list, sort: str, per_page: int, page: int = 1, search: str = "") -> list:
    params = {
        "filter": ",".join(filter_parts),
        "sort": sort,
        "per-page": str(per_page),
        "page": str(page),
        "mailto": MAILTO,
        "select": "id,doi,title,display_name,publication_date,publication_year,authorships,abstract_inverted_index,primary_location,cited_by_count,keywords,topics,concepts",
    }
    if search:
        params["search"] = search
    if OPENALEX_KEY:
        params["api_key"] = OPENALEX_KEY
    url = f"https://api.openalex.org/works?{urllib.parse.urlencode(params)}"
    data = http_get_json(url)
    return data.get("results") or []


def crossref_journal_query(j: dict, rows: int, offset: int = 0, year: int = 0, from_date: str = "") -> list:
    filters = ["type:journal-article"]
    if year:
        filters.append(f"from-pub-date:{year}-01-01")
        filters.append(f"until-pub-date:{year}-12-31")
    elif from_date:
        filters.append(f"from-pub-date:{from_date}")
    params = {
        "filter": ",".join(filters),
        "sort": "published",
        "order": "desc",
        "rows": str(rows),
        "offset": str(offset),
        "mailto": MAILTO,
    }
    if j.get("filter_query"):
        params["query"] = j["filter_query"].replace(" OR ", " ")
    url = f"https://api.crossref.org/journals/{urllib.parse.quote(j['issn'])}/works?{urllib.parse.urlencode(params)}"
    data = http_get_json(url)
    return (data.get("message") or {}).get("items") or []


def fetch_journal_batch(j: dict, use_openalex: bool, fetched_at: str, mode: str,
                        from_date: str = "", year: int = 0, page: int = 1, per_page: int = 6):
    """Returns (parsed_items, raw_count, source_used, openalex_still_ok)"""
    filter_q = j.get("filter_query") or ""
    if use_openalex and j.get("oa_id"):
        fparts = [f"primary_location.source.id:{j['oa_id']}", "type:article|review"]
        if year:
            fparts.append(f"publication_year:{year}")
        elif from_date:
            fparts.append(f"from_publication_date:{from_date}")
        if filter_q:
            fparts.append(f"default.search:{filter_q}")
        try:
            raw = openalex_works_query(fparts, "publication_date:desc", per_page=per_page, page=page)
            parsed = []
            for w in raw:
                p = parse_openalex_work(w, j, fetched_at, mode)
                if p["title"]:
                    parsed.append(p)
            return parsed, len(raw), "openalex", True
        except RuntimeError as e:
            if "OPENALEX_429" in str(e):
                print("[info] OpenAlex rate-limited; falling back to Crossref.", file=sys.stderr)
                use_openalex = False
            else:
                print(f"[warn] OpenAlex failed for {j['short']}: {e}", file=sys.stderr)
        except Exception as e:
            print(f"[warn] OpenAlex error for {j['short']}: {e}", file=sys.stderr)

    # Fallback to Crossref
    try:
        offset = (page - 1) * per_page
        raw = crossref_journal_query(j, rows=per_page, offset=offset, year=year, from_date=from_date)
        parsed = []
        for w in raw:
            p = parse_crossref_work(w, j, fetched_at, mode)
            if p["title"]:
                parsed.append(p)
        return parsed, len(raw), "crossref", use_openalex
    except Exception as e:
        print(f"[warn] Crossref fallback failed for {j['short']}: {e}", file=sys.stderr)
        return [], 0, "", use_openalex


def load_existing_data():
    existing_by_journal = {}
    if JOURNALS_PATH.exists():
        try:
            old = json.loads(JOURNALS_PATH.read_text(encoding="utf-8"))
            for item in old.get("items") or []:
                jid = item.get("journal_id") or ""
                if not jid:
                    # Map legacy items by journal name
                    for j in JOURNALS:
                        if j["name"] == item.get("journal") or j["name"] == item.get("category"):
                            jid = j["id"]
                            item["journal_id"] = jid
                            item["journal_short"] = j["short"]
                            item["tier"] = j["tier"]
                            item["tier_label"] = TIER_LABELS.get(j["tier"], "")
                            item.setdefault("pub_date", item.get("date", ""))
                            if not item.get("year") and item.get("date", "")[:4].isdigit():
                                item["year"] = int(item["date"][:4])
                            item.setdefault("keywords", [])
                            item.setdefault("source_mode", "latest")
                            item.setdefault("fetched_at", old.get("updated_at", ""))
                            break
                if jid:
                    existing_by_journal.setdefault(jid, []).append(item)
        except Exception as e:
            print(f"[warn] Could not read existing journals.json: {e}", file=sys.stderr)

    state = {}
    if STATE_PATH.exists():
        try:
            state = json.loads(STATE_PATH.read_text(encoding="utf-8"))
        except Exception as e:
            print(f"[warn] Could not read tracker-state.json: {e}", file=sys.stderr)

    return existing_by_journal, state


def fetch_hotspot_papers(h: dict, since_date: str, use_openalex: bool, fetched_at: str):
    if use_openalex:
        try:
            fparts = [f"from_publication_date:{since_date}", "type:article|review"]
            raw = openalex_works_query(fparts, "relevance_score:desc", per_page=20, page=1, search=h["query"])
            out = []
            seen = set()
            for w in raw:
                p = parse_openalex_work(w, None, fetched_at, "latest")
                p["category"] = h["key"]
                k = dedup_key(p)
                if not p["title"] or k in seen:
                    continue
                seen.add(k)
                out.append(p)
            out.sort(key=lambda x: x["date"], reverse=True)
            return out[:HOTSPOT_PER_THEME], "openalex", True
        except RuntimeError as e:
            if "OPENALEX_429" in str(e):
                use_openalex = False
            else:
                print(f"[warn] OpenAlex hotspot error for {h['key']}: {e}", file=sys.stderr)
        except Exception as e:
            print(f"[warn] OpenAlex hotspot error for {h['key']}: {e}", file=sys.stderr)

    try:
        params = urllib.parse.urlencode({
            "query": h["crossref_query"],
            "filter": f"from-pub-date:{since_date},type:journal-article",
            "sort": "relevance",
            "rows": "20",
            "mailto": MAILTO,
        })
        data = http_get_json(f"https://api.crossref.org/works?{params}")
        out = []
        seen = set()
        for w in (data.get("message") or {}).get("items") or []:
            p = parse_crossref_work(w, None, fetched_at, "latest", category_override=h["key"])
            k = dedup_key(p)
            if not p["title"] or k in seen:
                continue
            seen.add(k)
            out.append(p)
        out.sort(key=lambda x: x["date"], reverse=True)
        return out[:HOTSPOT_PER_THEME], "crossref", use_openalex
    except Exception as e:
        print(f"[error] Crossref hotspot error for {h['key']}: {e}", file=sys.stderr)
        return [], "", use_openalex


def run_journals(now_iso: str, use_openalex: bool):
    existing_by_journal, state_doc = load_existing_data()
    j_states = state_doc.get("journals") if isinstance(state_doc, dict) else {}
    if not isinstance(j_states, dict):
        j_states = {}

    current_year = datetime.date.today().year
    sources_used = set()
    all_items = []
    journal_meta = []

    total_new_latest = 0
    total_new_backfill = 0

    for j in JOURNALS:
        jid = j["id"]
        pool = list(existing_by_journal.get(jid, []))
        seen = {dedup_key(p) for p in pool}

        st = dict(j_states.get(jid) or {})
        latest_pub = st.get("latest_pub_date") or ""
        if not latest_pub and pool:
            dates = [p.get("pub_date") or p.get("date") or "" for p in pool]
            latest_pub = max((d for d in dates if d), default="")

        backfill_year = st.get("backfill_year")
        if not isinstance(backfill_year, int):
            backfill_year = current_year - 1
        backfill_page = int(st.get("backfill_page") or 1)
        exhausted_years = list(st.get("exhausted_years") or [])
        coverage_note = ""

        # Pass 1: Latest rolling incremental
        added_latest = 0
        if latest_pub:
            from_d = latest_pub
            per_p = 8
        else:
            from_d = f"{current_year - 2}-01-01"
            per_p = INITIAL_SEED_LIMIT

        latest_batch, raw_len, src, use_openalex = fetch_journal_batch(
            j, use_openalex, now_iso, "latest", from_date=from_d, per_page=per_p
        )
        if src:
            sources_used.add(src)

        # If journal still has < 3 papers (e.g. Chinese journal with indexing lag or blank-title records), probe wider without date floor
        if len(pool) + len(latest_batch) < 3:
            probe_batch, raw_len, src2, use_openalex = fetch_journal_batch(
                j, use_openalex, now_iso, "latest", from_date="", per_page=25
            )
            latest_batch = (latest_batch + probe_batch)[:INITIAL_SEED_LIMIT]
            if src2:
                sources_used.add(src2)
            if latest_batch:
                max_y = max((p.get("year") or 0 for p in latest_batch), default=0)
                if max_y and max_y < current_year - 1:
                    coverage_note = f"公开索引最新收录至 {max_y} 年"
                    backfill_year = min(backfill_year, max_y - 1)

        for p in latest_batch:
            k = dedup_key(p)
            if k not in seen:
                seen.add(k)
                pool.append(p)
                added_latest += 1

        # Update latest_pub_date
        all_dates = [p.get("pub_date") or p.get("date") or "" for p in pool if p.get("pub_date") or p.get("date")]
        if all_dates:
            latest_pub = max(all_dates)

        # Pass 2: Historical backfill if latest pass yielded < NEW_BATCH_SIZE new papers
        added_backfill = 0
        if added_latest < NEW_BATCH_SIZE and backfill_year >= MIN_BACKFILL_YEAR and len(pool) < MAX_POOL_PER_JOURNAL:
            bf_batch, bf_raw_len, src_bf, use_openalex = fetch_journal_batch(
                j, use_openalex, now_iso, "backfill", year=backfill_year, page=backfill_page, per_page=BACKFILL_PAGE_SIZE
            )
            if src_bf:
                sources_used.add(src_bf)
            for p in bf_batch:
                k = dedup_key(p)
                if k not in seen:
                    seen.add(k)
                    pool.append(p)
                    added_backfill += 1

            # Advance backfill cursor
            if bf_raw_len < BACKFILL_PAGE_SIZE or backfill_page >= MAX_BACKFILL_PAGES_PER_YEAR:
                if backfill_year not in exhausted_years:
                    exhausted_years.append(backfill_year)
                backfill_year -= 1
                backfill_page = 1
            else:
                backfill_page += 1

        # Trim pool cleanly to MAX_POOL_PER_JOURNAL (keep newest + backfill spread)
        pool.sort(key=lambda x: (x.get("pub_date") or x.get("date") or "", x.get("cited_by_count") or 0), reverse=True)
        if len(pool) > MAX_POOL_PER_JOURNAL:
            pool = pool[:MAX_POOL_PER_JOURNAL]

        if not pool and not coverage_note:
            coverage_note = "OpenAlex/Crossref 暂未检出符合条件条目"

        j_states[jid] = {
            "latest_pub_date": latest_pub,
            "backfill_year": backfill_year,
            "backfill_page": backfill_page,
            "exhausted_years": sorted(set(exhausted_years), reverse=True),
            "total_collected": len(pool),
            "last_run_new_latest": added_latest,
            "last_run_new_backfill": added_backfill,
            "coverage_note": coverage_note,
        }

        journal_meta.append({
            "id": jid,
            "tier": j["tier"],
            "tier_label": TIER_LABELS.get(j["tier"], ""),
            "name": j["name"],
            "short": j["short"],
            "issn": j["issn"],
            "oa_id": j.get("oa_id", ""),
            "badge": j.get("badge", ""),
            "filtered": bool(j.get("filter_query")),
            "count": len(pool),
            "latest_pub_date": latest_pub,
            "backfill_year": backfill_year,
            "coverage_note": coverage_note,
        })

        all_items.extend(pool)
        total_new_latest += added_latest
        total_new_backfill += added_backfill
        print(f"  [{j['tier']}] {j['short']:20s} pool={len(pool):3d} (+latest={added_latest}, +bf={added_backfill}, next_bf={backfill_year}p{backfill_page})")
        time.sleep(0.18)

    all_items.sort(key=lambda x: (x.get("pub_date") or x.get("date") or ""), reverse=True)

    source_label = "+".join(sorted(sources_used)) if sources_used else "none"
    run_count = int((state_doc.get("run_count") or 0)) + 1 if isinstance(state_doc, dict) else 1

    new_state = {
        "updated_at": now_iso,
        "run_count": run_count,
        "min_backfill_year": MIN_BACKFILL_YEAR,
        "total_journals": len(JOURNALS),
        "total_papers": len(all_items),
        "last_run_new_latest": total_new_latest,
        "last_run_new_backfill": total_new_backfill,
        "journals": j_states,
    }
    STATE_PATH.write_text(json.dumps(new_state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    journals_payload = {
        "updated_at": now_iso,
        "source": source_label,
        "run_count": run_count,
        "tiers": TIERS,
        "journals": journal_meta,
        "items": all_items,
    }
    JOURNALS_PATH.write_text(json.dumps(journals_payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")

    return len(all_items), total_new_latest, total_new_backfill, source_label, use_openalex


def run_hotspots(now_iso: str, use_openalex: bool):
    since_date = (datetime.date.today() - datetime.timedelta(days=540)).isoformat()
    hotspot_items = []
    hotspot_meta = []
    sources_used = set()
    for h in HOTSPOTS:
        items, src, use_openalex = fetch_hotspot_papers(h, since_date, use_openalex, now_iso)
        if src:
            sources_used.add(src)
        hotspot_items.extend(items)
        hotspot_meta.append({
            "key": h["key"],
            "label": h["key"],
            "query": h["query"],
            "count": len(items),
        })
        print(f"  [hotspot] {h['key']}: {len(items)} papers")
        time.sleep(0.25)

    hotspot_items.sort(key=lambda x: x.get("date") or "", reverse=True)
    source_label = "+".join(sorted(sources_used)) if sources_used else "none"
    HOTSPOTS_PATH.write_text(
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
    return len(hotspot_items), source_label


def main():
    parser = argparse.ArgumentParser(description="Rolling journal & hotspot paper tracker")
    parser.add_argument("--journals-only", action="store_true", help="Only update journals and tracker-state")
    parser.add_argument("--hotspots-only", action="store_true", help="Only update hotspots")
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    now_iso = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    use_openalex = True

    if not args.hotspots_only:
        total_j, nl, nbf, src_j, use_openalex = run_journals(now_iso, use_openalex)
        print(f"Journals done: total={total_j}, +latest={nl}, +backfill={nbf}, source={src_j}")

    if not args.journals_only:
        total_h, src_h = run_hotspots(now_iso, use_openalex)
        print(f"Hotspots done: total={total_h}, source={src_h}")

    if not LIBRARY_PATH.exists():
        LIBRARY_PATH.write_text(
            json.dumps({"updated_at": now_iso, "items": []}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )


if __name__ == "__main__":
    main()
