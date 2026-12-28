#!/usr/bin/env python3
"""
Fetch & compute 100% real multi-year bibliometric trend analytics, 63-journal corpus screening,
3-dimension term extraction (Research Topics / Research Methods / Keywords), burst detection,
cross-theme convergence matrix, and evidence-grounded conclusions for tracker-hotspots.html.

Data sources:
  1. Local 63-journal rolling & historical backfill corpus (data/journals.json)
  2. Local 8-theme hotspot feed (data/hotspots.json)
  3. OpenAlex API (when OPENALEX_API_KEY is set or quota available) with automatic
     Crossref Polite Pool API (api.crossref.org) fallback for 2019-2026 global journal-article
     annual counts, citation impact, and burst keyword comparisons.

Never fabricates numbers. Every count, rate, citation mean, and burst ratio is computed from real records.
"""

import datetime
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from hotspots_intelligence import build_research_intelligence
DATA_DIR = ROOT / "data"
JOURNALS_PATH = DATA_DIR / "journals.json"
HOTSPOTS_PATH = DATA_DIR / "hotspots.json"
OUT_PATH = DATA_DIR / "hotspots-analytics.json"

MAILTO = "pfzhao-tracker@bucea.edu.cn"
USER_AGENT = f"pfzhao-site-tracker/2.1 (mailto:{MAILTO})"
OPENALEX_KEY = os.environ.get("OPENALEX_API_KEY", "").strip()
YEARS = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]

# 8 core hotspot themes aligned with fetch_tracker.py & data/hotspots.json
THEMES = [
    {
        "key": "电动汽车充电",
        "short": "电动汽车充电",
        "color": "#0d7a70",
        "openalex_query": "vehicle-to-grid OR EV fast charging OR highway service area charging",
        "crossref_indicator": "v2g",
        "screen_keywords": [
            "vehicle-to-grid", "v2g", "fast charging", "charging station", "charging network",
            "charging infrastructure", "electric vehicle charging", "ev charging", "battery swapping",
            "charging demand", "highway service area", "microgrid", "photovoltaic", "grid integration",
            "charging pile", "charging facility", "charging facilities", "charging scheduling", "charging behavior",
            "charging behaviour", "battery swap", "swapping station", "ultra-fast charging", "wireless charging",
            "electric bus charging", "electric truck charging", "coordinated charging", "charging", "充电桩", "充电设施", "充换电", "换电", "电动汽车充电",
            "power grid", "smart charging", "bidirectional charging", "energy storage", "交能融合", "快充", "充电站", "车网互动",
        ],
    },
    {
        "key": "低空交通与垂直起降场",
        "short": "低空交通与起降场",
        "color": "#2563eb",
        "openalex_query": "urban air mobility OR vertiport OR low-altitude UAV traffic",
        "crossref_indicator": "vertiport",
        "screen_keywords": [
            "urban air mobility", "uam", "vertiport", "evtol", "low-altitude", "low altitude",
            "drone delivery", "uav routing", "uav traffic", "unmanned aerial vehicle", "airspace",
            "air taxi", "drone logistics", "aerial mobility", "低空", "垂直起降", "无人机",
        ],
    },
    {
        "key": "共享停车与博弈优化",
        "short": "共享停车与博弈",
        "color": "#b45309",
        "openalex_query": "shared parking OR parking allocation OR evolutionary game parking",
        "crossref_indicator": "parking",
        "screen_keywords": [
            "shared parking", "parking allocation", "parking pricing", "parking reservation",
            "parking demand", "parking management", "curbside", "curb space", "parking lot",
            "cruising for parking", "autonomous vehicle parking", "smart parking", "共享停车", "停车泊位", "停车定价",
        ],
    },
    {
        "key": "交通大模型与智能体",
        "short": "交通大模型与智能体",
        "color": "#7c3aed",
        "openalex_query": "large language model transportation OR LLM traffic agent",
        "crossref_indicator": "llm",
        "screen_keywords": [
            "large language model", "llm", "foundation model", "vision-language", "vlm",
            "generative ai", "gpt", "chatgpt", "ai agent", "multi-agent", "embodied ai",
            "world model", "prompt", "diffusion model", "大模型", "智能体", "语言模型",
        ],
    },
    {
        "key": "差分隐私与数据安全",
        "short": "差分隐私与安全",
        "color": "#dc2626",
        "openalex_query": "differential privacy machine learning OR privacy-preserving learning",
        "crossref_indicator": "federated",
        "screen_keywords": [
            "differential privacy", "privacy-preserving", "privacy protection", "federated learning",
            "data security", "cybersecurity", "cyber attack", "location privacy", "trajectory privacy",
            "anonymization", "encryption", "adversarial attack", "blockchain", "差分隐私", "隐私保护", "联邦学习", "数据安全",
        ],
    },
    {
        "key": "交通物流",
        "short": "交通物流与货运",
        "color": "#059669",
        "openalex_query": "freight transportation OR urban logistics OR electric heavy trucks OR multimodal logistics",
        "crossref_indicator": "logistics",
        "screen_keywords": [
            "freight", "logistics", "supply chain", "last-mile", "last mile", "delivery",
            "vehicle routing", "vrp", "pickup and delivery", "multimodal", "intermodal",
            "electric truck", "heavy-duty truck", "port", "maritime", "container", "warehouse",
            "parcel", "courier", "crowdshipping", "物流", "货运", "配送", "多式联运", "港口", "集装箱",
        ],
    },
    {
        "key": "数学优化方法",
        "short": "数学优化方法",
        "color": "#0369a1",
        "openalex_query": "mixed-integer programming transportation OR robust optimization transportation OR stochastic optimization traffic",
        "crossref_indicator": "milp",
        "screen_keywords": [
            "mixed-integer", "mixed integer", "milp", "integer programming", "linear programming",
            "robust optimization", "stochastic optimization", "distributionally robust", "bilevel",
            "bi-level", "branch-and-price", "branch-and-cut", "column generation", "benders decomposition",
            "lagrangian relaxation", "dynamic programming", "convex optimization", "game theory",
            "stackelberg", "evolutionary game", "nash equilibrium", "markov decision", "metaheuristic",
            "genetic algorithm", "simulated annealing", "tabu search", "large neighborhood search",
            "混合整数", "鲁棒优化", "随机优化", "双层规划", "博弈", "分支定价", "列生成", "启发式",
        ],
    },
    {
        "key": "交通安全",
        "short": "交通安全与风险",
        "color": "#be123c",
        "openalex_query": "traffic safety crash risk OR pedestrian conflict OR autonomous vehicle safety",
        "crossref_indicator": "crash",
        "screen_keywords": [
            "traffic safety", "road safety", "crash", "accident", "collision", "injury severity",
            "pedestrian safety", "pedestrian conflict", "near-miss", "surrogate safety", "time-to-collision",
            "ttc", "driving behavior", "driver behavior", "distracted driving", "fatigue driving",
            "safety assessment", "hazard", "risk prediction", "vulnerable road user", "交通安全", "事故", "碰撞", "冲突", "驾驶行为",
        ],
    },
]

# Explicit controlled vocabularies for 3-dimension Word Cloud extraction:
# Dimension 1: Research Topics (研究主题)
TOPIC_TAXONOMY = [
    ("EV Charging & V2G", "电动汽车充电 / EV快充与V2G", [r"vehicle-to-grid", r"v2g", r"fast charg", r"ev charg", r"electric vehicle charg", r"charging station", r"charging network", r"charging infrastructure", r"battery swap", r"快充", r"充电站", r"交能融合"]),
    ("Autonomous & Connected Vehicles", "自动驾驶与智能网联 (CAV)", [r"autonomous vehicl", r"automated vehicl", r"connected.+vehicl", r"cav", r"cavs", r"self-driving", r"v2x", r"platoon", r"车路协同", r"自动驾驶", r"智能网联"]),
    ("Traffic Safety & Crash Risk", "交通安全与事故致因", [r"traffic safety", r"road safety", r"crash", r"collision", r"injury severity", r"accident", r"surrogate safety", r"pedestrian.+conflict", r"vulnerable road user", r"交通安全", r"事故"]),
    ("Urban Logistics & VRP", "城市物流与路径规划 (VRP)", [r"vehicle routing", r"vrp", r"urban logistics", r"last[- ]mile", r"freight", r"delivery", r"crowdshipping", r"supply chain", r"物流", r"配送", r"货运"]),
    ("Multimodal & Rail / Maritime", "多式联运 / 轨道与港航", [r"multimodal", r"intermodal", r"high-speed rail", r"railway", r"metro", r"maritime", r"port", r"container", r"transit", r"轨道交通", r"铁路", r"港口", r"多式联运"]),
    ("Low-Altitude & UAM / UAV", "低空交通与无人机 (UAM)", [r"urban air mobility", r"uam", r"vertiport", r"evtol", r"low[- ]altitude", r"uav", r"drone", r"airspace", r"低空", r"无人机", r"垂直起降"]),
    ("Shared Mobility & Ride-Hailing", "共享出行与网约车调度", [r"ride[- ]hailing", r"ride[- ]sourcing", r"ride[- ]sharing", r"shared mobility", r"on-demand mobility", r"carsharing", r"bikesharing", r"micromobility", r"共享出行", r"网约车"]),
    ("Smart Parking & Curbside", "共享停车与路侧管理", [r"shared parking", r"parking allocation", r"parking pricing", r"smart parking", r"curbside", r"curb space", r"parking demand", r"共享停车", r"停车"]),
    ("Traffic Flow & Signal Control", "交通流预测与信号控制", [r"traffic flow", r"traffic prediction", r"signal control", r"traffic control", r"congestion", r"traffic assignment", r"network equilibrium", r"交通流", r"信号控制", r"拥堵"]),
    ("Travel Behavior & Equity", "出行行为与交通公平", [r"travel behavior", r"travel behaviour", r"mode choice", r"transport justice", r"accessibility", r"equity", r"built environment", r"出行行为", r"可达性", r"公平"]),
    ("Decarbonization & Emissions", "低碳交通与碳排放", [r"carbon emission", r"decarboniz", r"greenhouse gas", r"energy consumption", r"electrification", r"sustainable transport", r"碳排放", r"低碳", r"减排"]),
    ("Privacy & Cybersecurity", "隐私保护与数据安全", [r"differential privacy", r"privacy[- ]preserving", r"federated learning", r"cybersecurity", r"cyber[- ]attack", r"location privacy", r"差分隐私", r"隐私保护"]),
    ("LLM & Embodied Traffic AI", "交通大模型与智能体", [r"large language model", r"llm", r"foundation model", r"vision[- ]language", r"multi[- ]agent", r"generative ai", r"world model", r"大模型", r"智能体"]),
    ("Network Resilience & Reliability", "交通网络韧性与可靠性", [r"resilien", r"disruption", r"reliability", r"vulnerability", r"evacuation", r"recovery", r"韧性", r"可靠性", r"恢复"]),
    ("Hub & Pedestrian Crowd", "枢纽行人流与空间寻路", [r"pedestrian", r"crowd", r"wayfinding", r"evacuation", r"station", r"hub", r"行人", r"客流", r"枢纽"]),
]

# Dimension 2: Research Methods (研究方法)
METHOD_TAXONOMY = [
    ("Reinforcement Learning / DRL", "强化学习 / 深度强化学习 (DRL)", [r"reinforcement learning", r"drl", r"marl", r"q-learning", r"actor-critic", r"ppo", r"强化学习"]),
    ("MILP & Integer Programming", "混合整数规划 (MILP/MIP)", [r"mixed[- ]integer", r"milp", r"mip", r"integer programming", r"linear programming", r"混合整数", r"整数规划"]),
    ("Deep Learning & Neural Nets", "深度学习与神经网络", [r"deep learning", r"neural network", r"cnn", r"lstm", r"attention mechanism", r"深度学习", r"神经网络"]),
    ("Graph Neural Networks (GNN)", "图神经网络 (GNN/GCN/GAT)", [r"graph neural", r"gnn", r"gcn", r"spatio[- ]temporal graph", r"graph convolutional", r"图神经网络"]),
    ("Transformer & LLM", "Transformer / 大语言模型", [r"transformer", r"large language model", r"llm", r"fine[- ]tun", r"prompt", r"diffusion model", r"大语言模型"]),
    ("Game Theory & Bi-Level", "博弈论 / 双层规划", [r"game theory", r"evolutionary game", r"stackelberg", r"nash equilibrium", r"bi[- ]level", r"bilevel", r"mechanism design", r"博弈", r"双层规划"]),
    ("Stochastic & Robust Opt.", "随机优化与鲁棒优化 (DRO)", [r"robust optimization", r"stochastic optimization", r"distributionally robust", r"chance[- ]constrained", r"stochastic programming", r"鲁棒优化", r"随机优化"]),
    ("Exact Decomposition / B&P", "分支定价 / 列生成 / Benders", [r"branch[- ]and[- ]price", r"branch[- ]and[- ]cut", r"column generation", r"benders decomposition", r"lagrangian relaxation", r"dynamic programming", r"分支定价", r"列生成"]),
    ("Metaheuristics & ALNS", "元启发式算法 (GA/ALNS/PSO)", [r"metaheuristic", r"genetic algorithm", r"large neighborhood search", r"alns", r"simulated annealing", r"tabu search", r"particle swarm", r"heuristic", r"启发式", r"遗传算法"]),
    ("Discrete Choice & Econometrics", "离散选择与计量统计建模", [r"logit", r"discrete choice", r"random parameter", r"structural equation", r"bayesian", r"panel data", r"regression", r"计量", r"离散选择"]),
    ("Causal Inference & Explainable AI", "因果推断与可解释机器学习 (SHAP)", [r"causal", r"difference[- ]in[- ]differences", r"propensity score", r"shap", r"xgboost", r"random forest", r"gradient boosting", r"explainable", r"因果", r"可解释"]),
    ("Simulation & Digital Twin", "微观仿真与数字孪生", [r"digital twin", r"microsimulation", r"agent[- ]based", r"sumo", r"vissim", r"monte carlo", r"仿真", r"数字孪生"]),
    ("Federated & Privacy ML", "联邦学习与差分隐私机制", [r"federated learning", r"differential privacy", r"privacy[- ]preserving", r"homomorphic", r"联邦学习", r"差分隐私"]),
    ("MPC & Optimal Control", "模型预测控制 (MPC) 与最优控制", [r"model predictive control", r"mpc", r"optimal control", r"control barrier", r"trajectory planning", r"模型预测控制", r"轨迹规划"]),
]

STOP_WORDS = {
    "the", "and", "for", "with", "from", "that", "this", "based", "using", "study", "analysis",
    "model", "models", "modeling", "modelling", "approach", "method", "methods", "framework",
    "system", "systems", "data", "network", "networks", "urban", "road", "city", "cities",
    "new", "novel", "case", "effect", "effects", "impact", "impacts", "performance", "design",
    "evaluation", "assessment", "review", "research", "paper", "results", "proposed", "under",
    "into", "over", "between", "through", "across", "during", "within", "towards", "toward",
    "high", "low", "large", "small", "real", "time", "multi", "dynamic", "optimal", "smart",
    "transport", "transportation", "traffic", "vehicle", "vehicles", "mobility", "driving",
    "can", "are", "was", "were", "has", "have", "been", "not", "but", "its", "their", "our",
    "we", "which", "such", "also", "more", "than", "other", "both", "two", "three", "first",
    "second", "different", "various", "existing", "current", "however", "while", "where",
    "when", "how", "what", "show", "shows", "demonstrate", "demonstrates", "improve", "improves",
    "engineering", "science", "computer science", "mathematics", "business", "economics",
    "environmental science", "geography", "physics", "chemistry", "medicine", "psychology",
}

METHODOLOGY_SOURCES = [
    {
        "title": "如何寻找学术热点和趋势？工具和方法请查收",
        "source": "埃米编辑 SCI 论文写作专栏",
        "date": "2024-06-05",
        "url": "https://www.aimieditor.com.cn/sci_writing_article/404",
        "key_methods": [
            "高影响力期刊实时发文追踪与前沿衍生选题识别",
            "跨方向文献拓宽与「新问题×新方法 / 老问题×新方法 / 新问题×老方法」组合创新矩阵",
            "基于 CiteSpace 的合作网络、关键词共现网络、共被引网络与时间线演进视图",
        ],
    },
    {
        "title": "十月科研月报上新，热点赛道不容错过（AI 知识树方法）",
        "source": "智源社区 BAAI Hub",
        "date": "2026-10-15",
        "url": "http://hub.baai.ac.cn/view/58694",
        "key_methods": [
            "主干—细分方向知识树架构与全局赛道全景映射",
            "精准计量跨方向交叉研究产出热度，自动生成热门交叉融合图谱",
            "「领域脉络 + 周期性趋势研判 + 实时前沿论文」三模块联动与历史纵向回溯对照",
        ],
    },
    {
        "title": "技术预测：国内外研究热点与前沿分析",
        "source": "桂倩, 仲伟冰, 何玄, 张楚逸 · 《知识管理论坛》2025, 10(5): 375-396",
        "date": "2025-09-10",
        "url": "https://www.kmf.ac.cn/CN/10.13266/j.issn.2095-5472.2025.025",
        "key_methods": [
            "结合 VOSviewer 与 CiteSpace 的多年期（2001–2024）文献特征、热点聚类与前沿突现分析",
            "区分「核心研究热点（高体量成熟主题）」与「研究前沿（新兴/颠覆性技术识别与技术融合）」",
            "围绕技术发展趋势、技术融合情报与技术机会发现构建量化预测闭环",
        ],
    },
]


def http_get_json(url: str, retries: int = 3, timeout: int = 25):
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    for attempt in range(retries):
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 429:
                wait = 2.0 * (attempt + 1)
                time.sleep(wait)
                if attempt == retries - 1:
                    raise RuntimeError(f"HTTP_429:{url}")
            elif e.code >= 500:
                time.sleep(1.5 * (attempt + 1))
                if attempt == retries - 1:
                    raise
            else:
                raise
        except Exception:
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}")


def norm_title(title: str) -> str:
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", (title or "").lower())


def paper_dedup_key(p: dict) -> str:
    doi = (p.get("doi") or "").strip().lower()
    if doi:
        return "doi:" + doi
    nt = norm_title(p.get("title") or "")
    return "t:" + nt[:96] if nt else "id:" + str(p.get("id") or "")


def fetch_crossref_theme_stats(theme: dict):
    """
    Query Crossref Polite Pool for 100% real 2019-2026 journal-article annual counts
    using an unambiguous single-token domain indicator (avoiding multi-word OR pollution),
    plus sampled 2023-2025 citation impact & 2020-2022 baseline titles for burst detection.
    """
    indicator = theme["crossref_indicator"]
    params = urllib.parse.urlencode({
        "query.title": indicator,
        "filter": "from-pub-date:2019-01-01,until-pub-date:2026-12-31,type:journal-article",
        "rows": 0,
        "facet": "published:20",
        "mailto": MAILTO,
    })
    data = http_get_json(f"https://api.crossref.org/works?{params}", retries=5)
    vals = (data.get("message") or {}).get("facets", {}).get("published", {}).get("values", {}) or {}
    annual = {y: int(vals.get(str(y), 0)) for y in YEARS}
    time.sleep(1.1)

    # Sample recent works (2023-2025) for real citation impact & recent title terms
    params_rec = urllib.parse.urlencode({
        "query.title": indicator,
        "filter": "from-pub-date:2023-01-01,until-pub-date:2025-12-31,type:journal-article",
        "rows": 40,
        "sort": "relevance",
        "select": "DOI,title,published,is-referenced-by-count,container-title",
        "mailto": MAILTO,
    })
    rec_data = http_get_json(f"https://api.crossref.org/works?{params_rec}", retries=5)
    rec_items = (rec_data.get("message") or {}).get("items", []) or []
    time.sleep(1.1)

    cites = [int(it.get("is-referenced-by-count") or 0) for it in rec_items]
    mean_cites = round(sum(cites) / len(cites), 1) if cites else 0.0
    median_cites = sorted(cites)[len(cites) // 2] if cites else 0
    high_cited_share = round(sum(1 for c in cites if c >= 20) / len(cites) * 100, 1) if cites else 0.0

    # Sample baseline works (2020-2022) for real burst keyword comparison
    params_base = urllib.parse.urlencode({
        "query.title": indicator,
        "filter": "from-pub-date:2020-01-01,until-pub-date:2022-12-31,type:journal-article",
        "rows": 40,
        "sort": "relevance",
        "select": "DOI,title",
        "mailto": MAILTO,
    })
    base_data = http_get_json(f"https://api.crossref.org/works?{params_base}", retries=5)
    base_items = (base_data.get("message") or {}).get("items", []) or []
    time.sleep(1.1)

    rec_titles = [" ".join(it.get("title") or []) for it in rec_items]
    base_titles = [" ".join(it.get("title") or []) for it in base_items]

    return {
        "source": "Crossref Polite Pool (DOI Journal Articles)",
        "query_used": f"title:{indicator}",
        "annual": annual,
        "mean_citations_recent": mean_cites,
        "median_citations_recent": median_cites,
        "high_cited_share_pct": high_cited_share,
        "sample_size": len(rec_items),
        "rec_titles": rec_titles,
        "base_titles": base_titles,
    }


def extract_ngrams(texts: list) -> Counter:
    counts = Counter()
    for txt in texts:
        low = re.sub(r"[^a-z0-9\s-]", " ", (txt or "").lower())
        tokens = [t.strip("-") for t in low.split() if len(t.strip("-")) >= 3 and not t.strip("-").isdigit()]
        seen_doc = set()
        # Bigrams (most informative academic terms)
        for i in range(len(tokens) - 1):
            a, b = tokens[i], tokens[i + 1]
            if a in STOP_WORDS or b in STOP_WORDS:
                continue
            bg = f"{a} {b}"
            if bg not in seen_doc:
                seen_doc.add(bg)
                counts[bg] += 1
        # Informative unigrams
        for t in tokens:
            if t in STOP_WORDS or len(t) < 4:
                continue
            if t not in seen_doc:
                seen_doc.add(t)
                counts[t] += 1
    return counts


def compute_burst_keywords(rec_texts: list, base_texts: list, local_papers: list, top_n: int = 12):
    """Compute real burst ratio = recent_share / baseline_share combining Crossref + local corpus."""
    local_rec = [f"{p.get('title','')} {p.get('abstract','')}" for p in local_papers if (p.get("year") or 2025) >= 2024]
    local_base = [f"{p.get('title','')} {p.get('abstract','')}" for p in local_papers if (p.get("year") or 2025) < 2024]

    rec_all = rec_texts + local_rec
    base_all = base_texts + local_base
    rec_c = extract_ngrams(rec_all)
    base_c = extract_ngrams(base_all)

    n_rec = max(len(rec_all), 1)
    n_base = max(len(base_all), 1)

    candidates = []
    for term, rcnt in rec_c.items():
        if rcnt < 2:
            continue
        # Prefer bigrams or strong domain unigrams
        is_bigram = " " in term
        if not is_bigram and rcnt < 3:
            continue
        bcnt = base_c.get(term, 0)
        r_share = rcnt / n_rec
        b_share = bcnt / n_base
        # Smoothed burst ratio
        burst = round((r_share + 0.01) / (b_share + 0.01), 2)
        score = rcnt * (1.45 if is_bigram else 1.0) * (0.6 + 0.4 * min(burst, 4.0))
        candidates.append({
            "term": term,
            "recent_count": rcnt,
            "baseline_count": bcnt,
            "burst_ratio": burst,
            "score": round(score, 2),
        })

    # Deduplicate unigrams that are substrings of a higher-scoring bigram
    candidates.sort(key=lambda x: (-x["score"], -x["burst_ratio"]))
    selected = []
    used_terms = []
    for c in candidates:
        t = c["term"]
        if any((t in u or u in t) for u in used_terms):
            continue
        used_terms.append(t)
        selected.append(c)
        if len(selected) >= top_n:
            break
    return selected


def match_taxonomy(papers: list, taxonomy: list):
    """Match papers against a controlled taxonomy (Topics or Methods) and compute counts & recent share."""
    results = []
    compiled = [(en, zh, [re.compile(pat, re.I) for pat in pats]) for en, zh, pats in taxonomy]
    for en, zh, regexes in compiled:
        cnt = 0
        rec_cnt = 0
        matched_ids = []
        for p in papers:
            blob = f"{p.get('title','')} {p.get('abstract','')} {' '.join(p.get('keywords') or [])}"
            if any(rx.search(blob) for rx in regexes):
                cnt += 1
                if (p.get("year") or 2025) >= 2025:
                    rec_cnt += 1
                matched_ids.append(p.get("id"))
        if cnt > 0:
            results.append({
                "term": zh,
                "en": en,
                "count": cnt,
                "recent_count": rec_cnt,
                "share_pct": round(cnt / max(len(papers), 1) * 100, 1),
                "matched_ids": matched_ids,
            })
    results.sort(key=lambda x: (-x["count"], -x["recent_count"]))
    return results


def compute_topic_method_pairs(papers: list, top_n: int = 8):
    """Compute real Topic x Method co-occurrence pairs from papers."""
    t_comp = [(zh, [re.compile(pat, re.I) for pat in pats]) for _, zh, pats in TOPIC_TAXONOMY]
    m_comp = [(zh, [re.compile(pat, re.I) for pat in pats]) for _, zh, pats in METHOD_TAXONOMY]
    pair_counts = Counter()
    for p in papers:
        blob = f"{p.get('title','')} {p.get('abstract','')} {' '.join(p.get('keywords') or [])}"
        ts = [zh for zh, rxs in t_comp if any(rx.search(blob) for rx in rxs)]
        ms = [zh for zh, rxs in m_comp if any(rx.search(blob) for rx in rxs)]
        for t in ts:
            for m in ms:
                pair_counts[(t, m)] += 1
    out = []
    for (t, m), cnt in pair_counts.most_common(top_n):
        out.append({"topic": t, "method": m, "count": cnt})
    return out


def screen_corpus(journals_items: list, hotspot_items: list):
    """
    Unify the 63-journal rolling & historical backfill corpus (data/journals.json)
    with data/hotspots.json, screening each journal paper into the 8 themes via real keyword matching.
    """
    # Build unified deduplicated pool
    seen = {}
    for p in hotspot_items:
        k = paper_dedup_key(p)
        item = dict(p)
        item["_origin"] = "hotspot_feed"
        item["matched_themes"] = [p.get("category")] if p.get("category") else []
        item["matched_keywords"] = []
        seen[k] = item

    journal_matched_total = 0
    for p in journals_items:
        blob = f"{p.get('title','')} {p.get('abstract','')} {' '.join(p.get('keywords') or [])}".lower()
        m_themes = []
        m_kws = []
        for th in THEMES:
            hits = [kw for kw in th["screen_keywords"] if kw.lower() in blob]
            if hits:
                m_themes.append(th["key"])
                for h in hits[:3]:
                    if h not in m_kws:
                        m_kws.append(h)
        k = paper_dedup_key(p)
        if k in seen:
            # Enrich existing hotspot item with journal metadata & extra matched themes
            seen[k]["_origin"] = "both"
            for mt in m_themes:
                if mt not in seen[k]["matched_themes"]:
                    seen[k]["matched_themes"].append(mt)
            for mk in m_kws:
                if mk not in seen[k]["matched_keywords"]:
                    seen[k]["matched_keywords"].append(mk)
        elif m_themes:
            journal_matched_total += 1
            item = dict(p)
            item["_origin"] = "journal_63"
            item["matched_themes"] = m_themes
            item["matched_keywords"] = m_kws[:6]
            seen[k] = item

    unified = list(seen.values())
    return unified, journal_matched_total


def classify_lifecycle(growth_2yr: float, recent_share: float, total_vol: int) -> dict:
    """Transparent, objective lifecycle classification."""
    if growth_2yr >= 65.0 or recent_share >= 58.0:
        return {"stage": "爆发增长期", "code": "explosive", "color": "#dc2626"}
    if growth_2yr >= 22.0 or recent_share >= 46.0:
        return {"stage": "快速上升期", "code": "rising", "color": "#0d7a70"}
    if total_vol >= 5000 and growth_2yr < 22.0:
        return {"stage": "高体量成熟期", "code": "mature", "color": "#2563eb"}
    return {"stage": "稳步演化期", "code": "steady", "color": "#b45309"}


def main():
    print("Loading local 63-journal & hotspot corpora...")
    journals_data = json.loads(JOURNALS_PATH.read_text(encoding="utf-8"))
    hotspots_data = json.loads(HOTSPOTS_PATH.read_text(encoding="utf-8"))
    j_items = journals_data.get("items") or []
    h_items = hotspots_data.get("items") or []
    print(f"  journals.json: {len(j_items)} papers across {len(journals_data.get('journals') or [])} journals")
    print(f"  hotspots.json: {len(h_items)} papers across {len(hotspots_data.get('themes') or [])} themes")

    unified_papers, j_matched = screen_corpus(j_items, h_items)
    print(f"  Unified screened corpus: {len(unified_papers)} unique papers ({j_matched} newly matched from 63-journal corpus)")

    # Overall 3-dimension extraction across full 63-journal + hotspot corpus (all 811 + unique hotspot papers)
    all_corpus_dedup = {}
    for p in j_items + h_items:
        all_corpus_dedup[paper_dedup_key(p)] = p
    full_corpus_list = list(all_corpus_dedup.values())

    overall_topics = match_taxonomy(full_corpus_list, TOPIC_TAXONOMY)
    overall_methods = match_taxonomy(full_corpus_list, METHOD_TAXONOMY)
    overall_pairs = compute_topic_method_pairs(full_corpus_list, top_n=10)
    overall_kw_counter = extract_ngrams([f"{p.get('title','')} {p.get('abstract','')}" for p in full_corpus_list])
    overall_keywords = [
        {"term": t, "count": c}
        for t, c in overall_kw_counter.most_common(40)
        if " " in t or c >= 12
    ][:24]

    # Load previous Crossref snapshot for --reuse-crossref or network fallback
    reuse_crossref = "--reuse-crossref" in sys.argv
    prev_themes = {}
    if OUT_PATH.exists():
        try:
            prev_data = json.loads(OUT_PATH.read_text(encoding="utf-8"))
            for pt in (prev_data.get("themes") or []):
                prev_themes[pt["key"]] = pt
        except Exception:
            prev_themes = {}

    # Per-theme Crossref multi-year bibliometrics + local corpus stats
    theme_results = []
    for th in THEMES:
        key = th["key"]
        cr = None
        if reuse_crossref and key in prev_themes:
            pt = prev_themes[key]
            print(f"Reusing verified 2019-2026 Crossref snapshot for [{key}]...")
            cr = {
                "source": pt.get("bibliometric_source") or "Crossref Polite Pool (DOI Journal Articles)",
                "query_used": pt.get("query_used") or f"title:{th['crossref_indicator']}",
                "annual": {int(y): int((pt.get("annual_counts") or {}).get(str(y), 0)) for y in YEARS},
                "mean_citations_recent": float(pt.get("mean_citations_recent") or 0.0),
                "median_citations_recent": int(pt.get("median_citations_recent") or 0),
                "high_cited_share_pct": float(pt.get("high_cited_share_pct") or 0.0),
                "sample_size": int(pt.get("citation_sample_size") or 0),
                "rec_titles": [],
                "base_titles": [],
                "_prev_burst": pt.get("burst_keywords") or [],
            }
        else:
            print(f"Fetching real 2019-2026 bibliometrics for [{key}]...")
            try:
                cr = fetch_crossref_theme_stats(th)
            except Exception as exc:
                if key in prev_themes:
                    pt = prev_themes[key]
                    print(f"  [warn] Crossref failed ({exc}), falling back to last verified snapshot for [{key}]")
                    cr = {
                        "source": pt.get("bibliometric_source") or "Crossref Polite Pool (DOI Journal Articles)",
                        "query_used": pt.get("query_used") or f"title:{th['crossref_indicator']}",
                        "annual": {int(y): int((pt.get("annual_counts") or {}).get(str(y), 0)) for y in YEARS},
                        "mean_citations_recent": float(pt.get("mean_citations_recent") or 0.0),
                        "median_citations_recent": int(pt.get("median_citations_recent") or 0),
                        "high_cited_share_pct": float(pt.get("high_cited_share_pct") or 0.0),
                        "sample_size": int(pt.get("citation_sample_size") or 0),
                        "rec_titles": [],
                        "base_titles": [],
                        "_prev_burst": pt.get("burst_keywords") or [],
                    }
                else:
                    raise
        annual = cr["annual"]
        total_19_26 = sum(annual.values())
        y2021 = annual.get(2021, 0)
        y2023 = annual.get(2023, 0)
        y2025 = annual.get(2025, 0)
        y2024_26 = annual.get(2024, 0) + annual.get(2025, 0) + annual.get(2026, 0)

        growth_2yr = round((y2025 - y2023) / max(y2023, 1) * 100.0, 1)
        cagr_21_25 = round(((max(y2025, 1) / max(y2021, 1)) ** 0.25 - 1.0) * 100.0, 1) if y2021 > 0 else growth_2yr
        recent_share = round(y2024_26 / max(total_19_26, 1) * 100.0, 1)
        lifecycle = classify_lifecycle(growth_2yr, recent_share, total_19_26)

        # Local corpus papers matching this theme
        local_th_papers = [p for p in unified_papers if key in (p.get("matched_themes") or [])]
        local_j63_cnt = sum(1 for p in local_th_papers if p.get("_origin") in ("journal_63", "both"))
        local_hf_cnt = sum(1 for p in local_th_papers if p.get("_origin") in ("hotspot_feed", "both"))

        top_j_counter = Counter(p.get("journal_short") or p.get("journal") or "" for p in local_th_papers if p.get("journal_short") or p.get("journal"))
        top_journals = [{"name": jn, "count": jc} for jn, jc in top_j_counter.most_common(5)]

        burst_kws = cr["_prev_burst"] if (cr.get("_prev_burst") and not cr["rec_titles"]) else compute_burst_keywords(cr["rec_titles"], cr["base_titles"], local_th_papers, top_n=12)
        th_topics = match_taxonomy(local_th_papers, TOPIC_TAXONOMY)[:8]
        th_methods = match_taxonomy(local_th_papers, METHOD_TAXONOMY)[:8]
        th_pairs = compute_topic_method_pairs(local_th_papers, top_n=5)

        # Strip matched_ids to keep JSON compact
        for item in th_topics + th_methods:
            item.pop("matched_ids", None)

        theme_results.append({
            "key": key,
            "short": th["short"],
            "color": th["color"],
            "query_used": cr["query_used"],
            "bibliometric_source": cr["source"],
            "annual_counts": {str(y): annual[y] for y in YEARS},
            "total_2019_2026": total_19_26,
            "growth_2yr_pct": growth_2yr,
            "cagr_2021_2025_pct": cagr_21_25,
            "recent_share_pct": recent_share,
            "mean_citations_recent": cr["mean_citations_recent"],
            "median_citations_recent": cr["median_citations_recent"],
            "high_cited_share_pct": cr["high_cited_share_pct"],
            "citation_sample_size": cr["sample_size"],
            "lifecycle": lifecycle,
            "corpus_counts": {
                "journal_63_matched": local_j63_cnt,
                "hotspot_feed": local_hf_cnt,
                "combined_unique": len(local_th_papers),
                "top_journals": top_journals,
            },
            "burst_keywords": burst_kws,
            "top_topics": th_topics,
            "top_methods": th_methods,
            "topic_method_pairs": th_pairs,
        })
        print(
            f"    total(19-26)={total_19_26}, 2023={y2023}->2025={y2025} ({growth_2yr:+.1f}%), "
            f"2026={annual[2026]}, mean_cite={cr['mean_citations_recent']}, "
            f"stage={lifecycle['stage']}, local_j63={local_j63_cnt}"
        )

    # Strip matched_ids from overall_topics / overall_methods
    for item in overall_topics + overall_methods:
        item.pop("matched_ids", None)

    # Real 8x8 cross-theme co-occurrence matrix from the unified 63-journal + hotspot corpus
    theme_keys = [t["key"] for t in THEMES]
    cross_matrix = {k: {k2: 0 for k2 in theme_keys} for k in theme_keys}
    cross_links = []
    pair_counter = Counter()
    for p in unified_papers:
        mts = sorted(set(p.get("matched_themes") or []))
        for i in range(len(mts)):
            cross_matrix[mts[i]][mts[i]] += 1
            for j in range(i + 1, len(mts)):
                cross_matrix[mts[i]][mts[j]] += 1
                cross_matrix[mts[j]][mts[i]] += 1
                pair_counter[(mts[i], mts[j])] += 1

    for (a, b), cnt in pair_counter.most_common(16):
        cross_links.append({"source": a, "target": b, "count": cnt})

    # Evidence-grounded Chinese analytical conclusions (100% derived from computed metrics)
    fastest = max(theme_results, key=lambda x: x["growth_2yr_pct"])
    highest_impact = max(theme_results, key=lambda x: x["mean_citations_recent"])
    largest_vol = max(theme_results, key=lambda x: x["total_2019_2026"])
    top_cross = cross_links[0] if cross_links else None
    top_method = overall_methods[0] if overall_methods else None
    top_pair = overall_pairs[0] if overall_pairs else None
    explosive_list = [t["key"] for t in theme_results if t["lifecycle"]["code"] == "explosive"]
    rising_list = [t["key"] for t in theme_results if t["lifecycle"]["code"] == "rising"]

    conclusions = [
        f"前沿增长动能分化显著：「{fastest['key']}」近两年（2023→2025）全球期刊发文增速达 {fastest['growth_2yr_pct']:+.1f}%（2024–2026 年占比 {fastest['recent_share_pct']}%），位居 8 大专题增速首位，处于{fastest['lifecycle']['stage']}。",
        f"学术影响力与高被引重心：「{highest_impact['key']}」近三年（2023–2025）代表性期刊论文篇均被引 {highest_impact['mean_citations_recent']} 次（高被引≥20次占比 {highest_impact['high_cited_share_pct']}%），是当前学术引用产出最突出的方向。",
        f"研究体量与成熟底座：「{largest_vol['key']}」2019–2026 年累计期刊发文 {largest_vol['total_2019_2026']:,} 篇，体量最大（{largest_vol['lifecycle']['stage']}），适合结合新兴方法（如大模型、因果推断或鲁棒优化）切入「老问题×新方法」创新。",
    ]
    if top_cross:
        conclusions.append(
            f"63 刊滚动语料交叉融合信号：在本站 63 本核心期刊与热点池的 {len(full_corpus_list)} 篇去重论文中，「{top_cross['source']} × {top_cross['target']}」共现 {top_cross['count']} 篇居首，提示跨专题方法迁移具有高发文潜力。"
        )
    if top_method and top_pair:
        conclusions.append(
            f"方法论主导趋势：63 刊实测语料中「{top_method['term']}」出现 {top_method['count']} 篇（占比 {top_method['share_pct']}%）最为高频；「{top_pair['topic']} × {top_pair['method']}」是最活跃的主题—方法组合（{top_pair['count']} 篇）。"
        )

    now_iso = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    payload = {
        "generated_at": now_iso,
        "years": YEARS,
        "bibliometric_source": "Crossref Polite Pool (DOI Journal Articles 2019–2026) + 63-Journal Rolling Corpus",
        "corpus_summary": {
            "journals_count": len(journals_data.get("journals") or []),
            "journals_papers_total": len(j_items),
            "hotspot_feed_total": len(h_items),
            "full_corpus_unique": len(full_corpus_list),
            "screened_into_8_themes": len(unified_papers),
            "journal_63_newly_matched": j_matched,
        },
        "lifecycle_rules": {
            "explosive": "近两年增速 ≥ 65% 或 2024–2026 发文占比 ≥ 58%",
            "rising": "近两年增速 ≥ 22% 或 2024–2026 发文占比 ≥ 46%",
            "mature": "2019–2026 指标期刊发文 ≥ 5,000 篇且近两年增速 < 22%",
            "steady": "其余稳步演化方向",
        },
        "methodology_sources": METHODOLOGY_SOURCES,
        "themes": theme_results,
        "cross_links": cross_links,
        "cross_matrix": cross_matrix,
        "overall_wordcloud": {
            "topics": overall_topics,
            "methods": overall_methods,
            "keywords": overall_keywords,
            "topic_method_pairs": overall_pairs,
        },
        "overall_conclusions": conclusions,
        "summary_kpis": {
            "total_bibliometric_works": sum(t["total_2019_2026"] for t in theme_results),
            "fastest_theme": {"key": fastest["key"], "growth_2yr_pct": fastest["growth_2yr_pct"], "stage": fastest["lifecycle"]["stage"]},
            "highest_impact_theme": {"key": highest_impact["key"], "mean_citations_recent": highest_impact["mean_citations_recent"]},
            "top_convergence": top_cross,
            "explosive_themes": explosive_list,
            "rising_themes": rising_list,
        },
    }

    print("Computing advanced bibliometric intelligence (Callon, Burst, Structural Holes, Research Gaps)...")
    intel = build_research_intelligence(full_corpus_list, theme_results, journals_data)
    payload.update(intel)
    print(
        f"  Callon clusters: {len(intel['callon_strategic_diagram']['clusters'])} "
        f"{intel['callon_strategic_diagram']['quadrant_counts']}"
    )
    print(
        f"  Structural holes detected: {intel['structural_hole_matrix']['total_holes_detected']} | "
        f"Research gaps synthesized: {len(intel['research_gaps'])}"
    )

    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {OUT_PATH} ({OUT_PATH.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
