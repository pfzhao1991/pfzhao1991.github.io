#!/usr/bin/env python3
"""
Fetch live social-science, theory, think-tank, and transport/logistics/EV/urban-governance
policy articles from 23 authoritative Chinese official sources.

Standard library only. Zero fabrication: every article in data/social-science.json is
fetched live from official pages during execution.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import hashlib
import html
import json
import re
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "data" / "social-science.json"

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

TIMEOUT_SEC = 14
MAX_WORKERS = 8
MAX_PER_SOURCE = 12
MAX_TOTAL_ITEMS = 180

# 4 categories, 23 official sources
CATEGORIES = [
    {
        "id": "party_theory",
        "name": "一、中央党报党刊与核心理论网站",
        "short": "党报党刊与理论",
        "desc": "聚焦中央高层定调、权威理论阐释与社科管理学前沿评论。",
    },
    {
        "id": "literature_fund",
        "name": "二、社科文献库与基金主管平台",
        "short": "文献库与社科基金",
        "desc": "中文社科开放获取期刊检索与国家社科基金申报、立项官方发布。",
    },
    {
        "id": "think_tanks",
        "name": "三、国家高端智库与高校社科智库",
        "short": "高端与高校智库",
        "desc": "国家级与顶尖高校智库发布的产业经济、能源转型与城市治理政策简报。",
    },
    {
        "id": "policy_industry",
        "name": "四、交通、物流、新能源与城市治理政策研究网站",
        "short": "交通·物流·新能源政策",
        "desc": "部委政策原文、官方解读、月度行业统计数据与垂直领域专业研究。",
    },
]

SOURCES: list[dict[str, Any]] = [
    # 一、中央党报党刊与核心理论网站 (7)
    {
        "id": "people_theory",
        "name": "人民网理论频道",
        "url": "http://theory.people.com.cn/",
        "domain": "theory.people.com.cn",
        "category": "party_theory",
        "color": "#b71c1c",
        "desc": "汇聚《人民日报》理论版文章，常刊发“交通强国”“有效降低全社会物流成本”“低空经济”“绿色低碳转型”等高层定调与学者阐释",
        "fetch_urls": [
            "http://theory.people.com.cn/",
            "http://theory.people.com.cn/GB/49150/49152/index.html",
            "http://theory.people.com.cn/GB/49154/49155/index.html",
        ],
        "specialized": False,
    },
    {
        "id": "gmw_theory",
        "name": "光明网理论频道",
        "url": "https://theory.gmw.cn/",
        "domain": "theory.gmw.cn",
        "category": "party_theory",
        "color": "#1565c0",
        "desc": "《光明日报》理论阵地，社科与管理学视角强，聚焦现代化产业体系、城市治理与新型基础设施建设",
        "fetch_urls": [
            "https://theory.gmw.cn/",
            "https://theory.gmw.cn/node_10133.htm",
            "https://www.gmw.cn/xueshu/",
        ],
        "specialized": False,
    },
    {
        "id": "qstheory",
        "name": "求是网",
        "url": "https://www.qstheory.cn/",
        "domain": "qstheory.cn",
        "category": "party_theory",
        "color": "#c62828",
        "desc": "《求是》及《红旗文稿》官网，集中发布国家重大战略、宏观政策与产业方向的权威理论文章",
        "fetch_urls": [
            "https://www.qstheory.cn/",
            "https://www.qstheory.cn/economy/index.htm",
        ],
        "specialized": False,
    },
    {
        "id": "cssn",
        "name": "中国社会科学网",
        "url": "https://www.cssn.cn/",
        "domain": "cssn.cn",
        "category": "party_theory",
        "color": "#1e3a5f",
        "desc": "中国社科院主办的全国哲学社会科学门户，涵盖经济学、管理学、城市与区域发展等学科动态与《中国社会科学报》文章",
        "fetch_urls": [
            "https://www.cssn.cn/",
            "https://www.cssn.cn/jjx/",
            "https://www.cssn.cn/glx/",
        ],
        "specialized": False,
    },
    {
        "id": "studytimes",
        "name": "学习时报网",
        "url": "https://www.studytimes.cn/",
        "domain": "studytimes.cn",
        "category": "party_theory",
        "color": "#9e1c1c",
        "desc": "中央党校（国家行政学院）主办（原理论网），多刊载部委及地方负责人关于现代物流、低空经济、能源转型与基层治理的实践论述",
        "fetch_urls": [
            "https://www.studytimes.cn/",
        ],
        "specialized": False,
    },
    {
        "id": "ce_views",
        "name": "中国经济网理论频道",
        "url": "http://views.ce.cn/",
        "domain": "views.ce.cn",
        "category": "party_theory",
        "color": "#0d47a1",
        "desc": "《经济日报》理论与评论阵地，偏应用经济学与产业政策，覆盖物流降本、新能源汽车消费与基础设施投资",
        "fetch_urls": [
            "http://views.ce.cn/",
            "http://views.ce.cn/main/qy/",
        ],
        "specialized": False,
    },
    {
        "id": "rmlt",
        "name": "人民论坛网",
        "url": "https://www.rmlt.com.cn/",
        "domain": "rmlt.com.cn",
        "category": "party_theory",
        "color": "#a82424",
        "desc": "《人民论坛》官网，侧重国家治理、城市公共服务、绿色发展与数字治理等社科议题",
        "fetch_urls": [
            "https://www.rmlt.com.cn/",
        ],
        "specialized": False,
    },
    # 二、社科文献库与基金主管平台 (2)
    {
        "id": "ncpssd",
        "name": "国家哲学社会科学文献中心",
        "url": "https://www.ncpssd.cn/",
        "domain": "ncpssd.cn",
        "category": "literature_fund",
        "color": "#283593",
        "desc": "中国社科院建设的免费中文社科期刊开放获取平台，收录两千余种中文社科期刊，适合直接检索管理学、经济学与公共政策论文",
        "fetch_urls": [
            "https://www.ncpssd.cn/",
        ],
        "specialized": False,
    },
    {
        "id": "nopss",
        "name": "全国哲学社会科学工作办公室",
        "url": "http://www.nopss.gov.cn/",
        "domain": "nopss.gov.cn",
        "category": "literature_fund",
        "color": "#8e1c1c",
        "desc": "国家社科基金唯一官方发布平台，可查年度项目、重大项目及后期资助指南与立项名单",
        "fetch_urls": [
            "http://www.nopss.gov.cn/",
            "http://www.nopss.gov.cn/GB/43114/index.html",
        ],
        "specialized": True,
        "default_domain": "governance_fund",
    },
    # 三、国家高端智库与高校社科智库 (4)
    {
        "id": "drc",
        "name": "国务院发展研究中心",
        "url": "https://www.drc.gov.cn/Default.aspx",
        "domain": "drc.gov.cn",
        "category": "think_tanks",
        "color": "#16324f",
        "desc": "国家顶级政策智库，发布产业经济、市场流通、能源转型与城乡区域协调发展的专题研究观点",
        "fetch_urls": [
            "https://www.drc.gov.cn/Default.aspx",
        ],
        "specialized": False,
    },
    {
        "id": "cass",
        "name": "中国社会科学院",
        "url": "http://www.cass.cn/",
        "domain": "cass.cn",
        "category": "think_tanks",
        "color": "#1f4e79",
        "desc": "汇总工业经济、数量经济与技术经济、生态文明等研究所的智库报告与社科成果",
        "fetch_urls": [
            "http://www.cass.cn/",
            "http://www.cass.cn/xueshuchengguo/",
        ],
        "specialized": False,
    },
    {
        "id": "pku_nsd",
        "name": "北京大学国家发展研究院",
        "url": "https://nsd.pku.edu.cn/",
        "domain": "nsd.pku.edu.cn",
        "category": "think_tanks",
        "color": "#8b0012",
        "desc": "偏应用经济学与公共政策研究，涵盖能源低碳、数字经济、平台治理与基础设施政策讨论",
        "fetch_urls": [
            "https://nsd.pku.edu.cn/",
            "https://nsd.pku.edu.cn/sylm/gd/",
        ],
        "specialized": False,
    },
    {
        "id": "ruc_nads",
        "name": "中国人民大学国家发展与战略研究院",
        "url": "https://nads.ruc.edu.cn/",
        "domain": "nads.ruc.edu.cn",
        "category": "think_tanks",
        "color": "#9b1b1b",
        "desc": "聚焦宏观经济、城市治理、绿色发展与公共政策评估，常发专题政策简报",
        "fetch_urls": [
            "https://nads.ruc.edu.cn/",
            "https://nads.ruc.edu.cn/zkcg/index.htm",
        ],
        "specialized": False,
    },
    # 四、交通、物流、新能源与城市治理政策研究网站 (10)
    {
        "id": "ndrc",
        "name": "国家发展和改革委员会",
        "url": "https://www.ndrc.gov.cn/",
        "domain": "ndrc.gov.cn",
        "category": "policy_industry",
        "color": "#1b4f72",
        "desc": "统筹现代物流体系、降低全社会物流成本、低空经济与新型基础设施顶层规划的核心部委官网",
        "fetch_urls": [
            "https://www.ndrc.gov.cn/xwdt/xwfb/",
            "https://www.ndrc.gov.cn/xxgk/jd/jd/",
        ],
        "specialized": False,
    },
    {
        "id": "mot_zcjd",
        "name": "交通运输部政策解读",
        "url": "https://www.mot.gov.cn/gongkai/zcjd/index.html",
        "domain": "mot.gov.cn",
        "category": "policy_industry",
        "color": "#0d47a1",
        "desc": "集中发布综合交通运输体系改革、多式联运、高速服务区充换电与低空/通航等政策原文及官方解读",
        "fetch_urls": [
            "https://www.mot.gov.cn/gongkai/zcjd/index.html",
            "https://www.mot.gov.cn/jiaotongyaowen/index.html",
        ],
        "specialized": True,
        "default_domain": "traffic",
    },
    {
        "id": "mot_shuju",
        "name": "交通运输部数据频道",
        "url": "https://www.mot.gov.cn/shuju/",
        "domain": "mot.gov.cn",
        "category": "policy_industry",
        "color": "#0f6e6b",
        "desc": "提供公路、水路、铁路、民航、城市客运等月度与年度权威统计数据",
        "fetch_urls": [
            "https://www.mot.gov.cn/shuju/",
        ],
        "specialized": True,
        "default_domain": "traffic",
    },
    {
        "id": "nea",
        "name": "国家能源局",
        "url": "https://www.nea.gov.cn/",
        "domain": "nea.gov.cn",
        "category": "policy_industry",
        "color": "#00695c",
        "desc": "发布充电基础设施、车网互动（V2G）试点、新型电力系统与绿色能源政策文件",
        "fetch_urls": [
            "https://www.nea.gov.cn/",
            "https://www.nea.gov.cn/policy/zxwj.htm",
        ],
        "specialized": True,
        "default_domain": "energy_ev",
    },
    {
        "id": "zgjtb",
        "name": "中国交通新闻网",
        "url": "https://www.zgjtb.com/",
        "domain": "zgjtb.com",
        "category": "policy_industry",
        "color": "#0277bd",
        "desc": "《中国交通报》官网，紧跟交通强国试点、低空交通、货运物流与城市交通治理一线案例与评论",
        "fetch_urls": [
            "https://www.zgjtb.com/",
        ],
        "specialized": True,
        "default_domain": "traffic",
    },
    {
        "id": "chinawuliu",
        "name": "中国物流与采购网",
        "url": "http://www.chinawuliu.com.cn/",
        "domain": "chinawuliu.com.cn",
        "category": "policy_industry",
        "color": "#2e7d32",
        "desc": "中国物流与采购联合会官网，发布中国物流业景气指数（LPI）、社会物流总费用等核心统计与行业研究",
        "fetch_urls": [
            "https://www.chinawuliu.com.cn/",
            "http://www.chinawuliu.com.cn/",
            "http://www.chinawuliu.com.cn/xsyj/",
        ],
        "specialized": True,
        "default_domain": "logistics",
    },
    {
        "id": "chinaev100",
        "name": "中国电动汽车百人会",
        "url": "https://chinaev100.com/",
        "domain": "chinaev100.com",
        "category": "policy_industry",
        "color": "#00838f",
        "desc": "车百会研究院官网，重点跟踪新能源汽车、车网互动、车路云一体化与公路超充网络政策研究",
        "fetch_urls": [
            "https://chinaev100.com/",
        ],
        "specialized": True,
        "default_domain": "energy_ev",
    },
    {
        "id": "evcipa",
        "name": "中国充电联盟",
        "url": "https://www.evcipa.org.cn/",
        "domain": "evcipa.org.cn",
        "category": "policy_industry",
        "color": "#1b5e20",
        "desc": "国家能源局指导的充电行业平台，按月公布全国充电基础设施运行数据、重卡大功率充电与星级场站标准",
        "fetch_urls": [
            "https://www.evcipa.org.cn/",
        ],
        "specialized": True,
        "default_domain": "energy_ev",
    },
    {
        "id": "planning",
        "name": "中国城市规划网",
        "url": "https://www.planning.org.cn/",
        "domain": "planning.org.cn",
        "category": "policy_industry",
        "color": "#37474f",
        "desc": "中国城市规划学会官网，涵盖城市交通规划、停车治理、综合客运枢纽与低空基础设施空间规划研究",
        "fetch_urls": [
            "https://www.planning.org.cn/",
            "https://www.planning.org.cn/news/",
        ],
        "specialized": True,
        "default_domain": "parking_urban",
    },
    {
        "id": "stats_data",
        "name": "国家统计局国家数据",
        "url": "https://data.stats.gov.cn/",
        "domain": "data.stats.gov.cn",
        "category": "policy_industry",
        "color": "#1a237e",
        "desc": "官方宏观与分省市经济社会、货运量、客运量及能源消费基础数据库",
        "fetch_urls": [
            "https://data.stats.gov.cn/",
        ],
        "specialized": True,
        "default_domain": "governance_fund",
    },
]

DOMAIN_RULES: list[tuple[str, str, int, list[str]]] = [
    (
        "low_altitude",
        "低空经济",
        10,
        ["低空经济", "低空交通", "低空", "无人机", "通用航空", "通航", "eVTOL", "飞行汽车", "空域", "航空物流"],
    ),
    (
        "parking_urban",
        "城市停车与规划",
        9,
        [
            "停车", "城市交通", "客运枢纽", "交通枢纽", "城市规划", "城市更新", "城市治理",
            "空间规划", "韧性城市", "智慧城市", "都市圈", "城市群", "城乡融合", "国土空间",
        ],
    ),
    (
        "energy_ev",
        "电动汽车充电与V2G",
        9,
        [
            "新能源汽车", "电动汽车", "充电", "换电", "车网互动", "V2G", "超充", "重卡",
            "动力电池", "新型电力系统", "储能", "能源转型", "绿色低碳", "碳达峰", "碳中和",
            "清洁能源", "氢能", "能源", "电力", "双碳", "绿色发展",
        ],
    ),
    (
        "logistics",
        "现代物流",
        9,
        [
            "物流", "供应链", "多式联运", "货运", "冷链", "快递", "仓储", "物流成本",
            "物流业景气", "社会物流", "现代流通", "流通体系", "港口", "航运", "中欧班列", "班列",
        ],
    ),
    (
        "traffic",
        "交通强国",
        8,
        [
            "交通强国", "综合交通", "交通运输", "公路", "高速公路", "铁路", "高铁", "水运",
            "民航", "客运", "轨道交通", "公交", "出行", "智慧交通", "车路云", "自动驾驶",
            "智能网联", "交通基础设施", "春运", "交通",
        ],
    ),
    (
        "governance_fund",
        "国家治理与社科基金",
        5,
        [
            "国家社科基金", "社科基金", "哲学社会科学", "立项", "课题指南", "现代化产业体系",
            "新质生产力", "高质量发展", "区域协调", "数字经济", "数字治理", "平台治理",
            "新型基础设施", "基础设施", "公共政策", "国家治理", "产业政策", "十五五",
            "宏观经济", "扩大内需", "公共服务", "统计", "国民经济", "绿色转型", "人工智能",
        ],
    ),
]

BAD_TITLE_SUBSTRINGS = [
    "首页", "更多", "关于我们", "联系我们", "版权声明", "网站地图", "隐私政策",
    "免责声明", "友情链接", "登录", "注册", "ICP备", "公网安备", "举报", "招聘",
    "广告服务", "English", "RSS", "下载客户端", "微信公众号", "微博", "返回顶部",
    "上一页", "下一页", "尾页", "全文检索", "高级检索", "机构简介", "领导简介",
    "组织机构", "办事指南", "互动交流", "在线留言", "无障碍", "关怀版",
]

DATE_PATTERNS = [
    re.compile(r"(202[4-6])[-/.年](\d{1,2})[-/.月](\d{1,2})"),
    re.compile(r"/t(202[4-6])(\d{2})(\d{2})_"),
    re.compile(r"/(202[4-6])/(\d{2})(\d{2})/"),
    re.compile(r"/(202[4-6])(\d{2})/t\d+"),
    re.compile(r"/(202[4-6])-(\d{2})/(\d{2})/"),
]


def decode_html(raw: bytes, content_type: str | None) -> str:
    if content_type:
        m = re.search(r"charset=([a-zA-Z0-9_-]+)", content_type, re.I)
        if m:
            cs = m.group(1).lower()
            if cs in ("gb2312", "gbk", "gb18030"):
                cs = "gb18030"
            try:
                return raw.decode(cs, errors="replace")
            except LookupError:
                pass
    head = raw[:4096].decode("ascii", errors="ignore")
    m = re.search(r"charset=[\"']?([a-zA-Z0-9_-]+)", head, re.I)
    if m:
        cs = m.group(1).lower()
        if cs in ("gb2312", "gbk", "gb18030"):
            cs = "gb18030"
        try:
            return raw.decode(cs, errors="replace")
        except LookupError:
            pass
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("gb18030", errors="replace")


def fetch_url(url: str) -> tuple[str | None, int, str]:
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6",
        "Connection": "close",
    }
    req = urllib.request.Request(url, headers=headers)
    ctx_default = ssl.create_default_context()
    for ctx in (ctx_default, ssl._create_unverified_context()):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_SEC, context=ctx) as resp:
                status = getattr(resp, "status", 200)
                ctype = resp.headers.get("Content-Type", "")
                raw = resp.read(2_500_000)
                return decode_html(raw, ctype), status, "ok"
        except ssl.SSLError:
            continue
        except urllib.error.HTTPError as e:
            return None, e.code, f"http_{e.code}"
        except urllib.error.URLError as e:
            return None, 0, f"url_error:{str(e.reason)[:60]}"
        except TimeoutError:
            return None, 0, "timeout"
        except Exception as e:
            return None, 0, f"error:{type(e).__name__}"
    return None, 0, "ssl_error"


def clean_text(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\s+202\d[-/.]\d{1,2}[-/.]\d{1,2}$", "", s).strip()
    return s


def extract_date(url: str, context: str) -> str:
    for text in (url, context):
        for pat in DATE_PATTERNS:
            m = pat.search(text)
            if m:
                y = int(m.group(1))
                mo = int(m.group(2))
                d = int(m.group(3)) if len(m.groups()) >= 3 else 1
                if 2024 <= y <= 2026 and 1 <= mo <= 12 and 1 <= d <= 31:
                    return f"{y:04d}-{mo:02d}-{d:02d}"
    return ""


def classify_article(title: str, source: dict[str, Any]) -> tuple[str | None, str | None, int, list[str]]:
    best_domain = None
    best_label = None
    best_score = 0
    matched_tags: list[str] = []

    for dom_id, dom_label, weight, keywords in DOMAIN_RULES:
        hits = [kw for kw in keywords if kw in title]
        if hits:
            matched_tags.append(dom_label)
            score = weight + min(len(hits) - 1, 3) * 2
            if score > best_score:
                best_score = score
                best_domain = dom_id
                best_label = dom_label

    if best_domain:
        return best_domain, best_label, best_score, matched_tags[:3]

    if source.get("specialized"):
        d = source.get("default_domain", "traffic")
        label_map = {r[0]: r[1] for r in DOMAIN_RULES}
        return d, label_map.get(d, "政策研究"), 4, [label_map.get(d, "政策研究")]

    return None, None, 0, []


def is_valid_article(title: str, href: str) -> bool:
    if not title or not href:
        return False
    if href.startswith(("javascript:", "mailto:", "#", "tel:")):
        return False
    if re.search(r"\.(jpg|jpeg|png|gif|svg|webp|css|js|ico|mp4|mp3|zip|rar)(\?|$)", href, re.I):
        return False
    if len(title) < 9 or len(title) > 120:
        return False
    cjk = re.findall(r"[\u4e00-\u9fff]", title)
    if len(cjk) < 5:
        return False
    for bad in BAD_TITLE_SUBSTRINGS:
        if bad == title or (len(title) < 16 and bad in title):
            return False
    if re.match(r"^\d{4}[-/.年]\d{1,2}", title):
        return False
    return True


ANCHOR_RE = re.compile(
    r"<a\b[^>]*href=[\"']([^\"']+)[\"'][^>]*>(.*?)</a>",
    re.I | re.S,
)


def parse_links(page_html: str, base_url: str, source: dict[str, Any]) -> list[dict[str, Any]]:
    cleaned = re.sub(r"<(script|style|noscript)[^>]*>.*?</\1>", " ", page_html, flags=re.I | re.S)
    results: list[dict[str, Any]] = []
    seen_titles: set[str] = set()

    for m in ANCHOR_RE.finditer(cleaned):
        raw_href = m.group(1).strip()
        raw_inner = m.group(2)
        title = clean_text(raw_inner)
        if title.endswith("...") or title.endswith("…"):
            tm = re.search(r'title=["\']([^"\']+)["\']', m.group(0), re.I)
            if tm:
                cand = clean_text(tm.group(1))
                if len(cand) > len(title):
                    title = cand

        if not is_valid_article(title, raw_href):
            continue

        abs_url = urllib.parse.urljoin(base_url, raw_href)
        parsed = urllib.parse.urlparse(abs_url)
        if parsed.scheme not in ("http", "https"):
            continue
        if parsed.path in ("", "/", "/index.html", "/index.htm", "/Default.aspx"):
            continue

        norm_title = re.sub(r"[\s\W_]+", "", title)
        if norm_title in seen_titles:
            continue

        dom_id, dom_label, score, tags = classify_article(title, source)
        if not dom_id:
            continue

        start = max(0, m.start() - 120)
        end = min(len(cleaned), m.end() + 180)
        ctx = clean_text(cleaned[start:end])
        date_str = extract_date(abs_url, ctx)

        seen_titles.add(norm_title)
        item_id = "ss_" + hashlib.md5(abs_url.encode("utf-8")).hexdigest()[:12]
        results.append(
            {
                "id": item_id,
                "title": title,
                "url": abs_url,
                "source_id": source["id"],
                "source_name": source["name"],
                "source_domain": source["domain"],
                "category": source["category"],
                "domain": dom_id,
                "domain_label": dom_label,
                "tags": tags,
                "date": date_str,
                "score": score + (2 if date_str.startswith("2026") else 0),
            }
        )

    results.sort(key=lambda x: (x["score"], x["date"]), reverse=True)
    return results[:MAX_PER_SOURCE]


def crawl_source(source: dict[str, Any]) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    collected: list[dict[str, Any]] = []
    seen_urls: set[str] = set()
    last_status = 0
    last_msg = "not_fetched"
    ok_pages = 0

    for u in source["fetch_urls"]:
        page_html, status, msg = fetch_url(u)
        last_status = status
        last_msg = msg
        if page_html:
            ok_pages += 1
            items = parse_links(page_html, u, source)
            for it in items:
                if it["url"] not in seen_urls:
                    seen_urls.add(it["url"])
                    collected.append(it)
            if len(collected) >= MAX_PER_SOURCE:
                break

    collected.sort(key=lambda x: (x["score"], x["date"]), reverse=True)
    collected = collected[:MAX_PER_SOURCE]

    status_rec = {
        "id": source["id"],
        "name": source["name"],
        "status": "ok" if collected else ("fetched_empty" if ok_pages > 0 else last_msg),
        "http_status": last_status,
        "count": len(collected),
    }
    return collected, status_rec


def main() -> int:
    all_items: list[dict[str, Any]] = []
    sources_status: list[dict[str, Any]] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        fut_map = {ex.submit(crawl_source, s): s for s in SOURCES}
        for fut in concurrent.futures.as_completed(fut_map):
            src = fut_map[fut]
            try:
                items, st = fut.result()
                all_items.extend(items)
                sources_status.append(st)
            except Exception as e:
                sources_status.append(
                    {
                        "id": src["id"],
                        "name": src["name"],
                        "status": f"exception:{type(e).__name__}",
                        "http_status": 0,
                        "count": 0,
                    }
                )

    deduped: list[dict[str, Any]] = []
    seen_urls: set[str] = set()
    seen_titles: set[str] = set()

    all_items.sort(key=lambda x: (x["date"] or "0000-00-00", x["score"]), reverse=True)
    for it in all_items:
        nt = re.sub(r"[\s\W_]+", "", it["title"])
        if it["url"] in seen_urls or nt in seen_titles:
            continue
        seen_urls.add(it["url"])
        seen_titles.add(nt)
        deduped.append(it)

    deduped = deduped[:MAX_TOTAL_ITEMS]

    order_idx = {s["id"]: i for i, s in enumerate(SOURCES)}
    sources_status.sort(key=lambda x: order_idx.get(x["id"], 999))

    now_utc8 = dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
    sources_public = [
        {
            "id": s["id"],
            "name": s["name"],
            "url": s["url"],
            "domain": s["domain"],
            "category": s["category"],
            "color": s["color"],
            "desc": s["desc"],
        }
        for s in SOURCES
    ]

    payload = {
        "meta": {
            "updated_at": now_utc8.strftime("%Y-%m-%d %H:%M UTC+8"),
            "updated_iso": now_utc8.isoformat(timespec="seconds"),
            "total_items": len(deduped),
            "total_sources": len(SOURCES),
            "active_sources": sum(1 for st in sources_status if st["count"] > 0),
            "sources_status": sources_status,
        },
        "categories": CATEGORIES,
        "sources": sources_public,
        "items": deduped,
    }

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    print(
        f"Done: {len(deduped)} real articles from "
        f"{payload['meta']['active_sources']}/{len(SOURCES)} sources -> {OUT_FILE}"
    )
    for st in sources_status:
        print(f"  - {st['name']}: {st['count']} ({st['status']}, http={st['http_status']})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
