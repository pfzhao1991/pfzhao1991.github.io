/* 征稿与招标动态追踪 · Calls for Papers & Tenders Hub */
(function () {
  "use strict";

  const STORAGE_KEY = "pfzhao_calls_saved_v1";
  const IDB_NAME = "pfzhao_calls_hub_db";
  const IDB_STORE = "kv";
  const DELETED_LS_KEY = "pfz_calls_deleted_v1";
  const DELETED_IDB_KEY = "deleted_items";

  let rawData = null;
  let activeItems = [];
  let expiredHiddenCount = 0;
  let savedIds = new Set();
  // 永久删除：records 为删除记录数组（按删除先后排序），每条含该条目的全部匹配键
  let deletedRecords = [];
  let deletedKeySet = new Set();
  let deletedWriteChain = Promise.resolve();

  const PRESETS_KEY = "pfz_calls_filter_presets_v1";
  const DOMAIN_ORDER = ["交通", "物流", "低空", "停车", "电动汽车充电"];
  const KNOWN_TYPES = [
    { id: "journal_si", label: "专刊征稿" },
    { id: "conference", label: "国际会议征稿" },
    { id: "tender", label: "招标与可申请项目" },
  ];
  const TIME_LABELS = {
    all: "全部时间",
    "7": "7天内截止",
    "14": "14天内截止",
    "30": "30天内截止",
    "90": "90天内截止",
    rolling: "长期 / 滚动开放",
    custom: "自定义时间",
  };

  let allItems = [];
  let typeCatalog = KNOWN_TYPES.slice();

  const state = {
    cat: "all",
    view: "feed",
    types: [],
    domains: [],
    time: "all",
    customDays: null,
    rangeFrom: "",
    rangeTo: "",
    showExpired: false,
    source: "",
    sort: "deadline",
    query: "",
    savedOnly: false,
    qsDomain: "交通",
    activePreset: "",
  };

  const PORTAL_GROUPS = [
    {
      id: "journals",
      title: "一、高水平期刊专刊征稿官方入口（非纯开源 / 顶刊优先）",
      items: [
        { name: "Transportation Research Part A CFP", url: "https://www.sciencedirect.com/journal/transportation-research-part-a-policy-and-practice/about/call-for-papers", desc: "政策与实践 · 中科院一区 Top", domains: ["交通", "停车"] },
        { name: "Transportation Research Part B CFP", url: "https://www.sciencedirect.com/journal/transportation-research-part-b-methodological/about/call-for-papers", desc: "交通理论与方法绝对顶刊", domains: ["交通", "停车"] },
        { name: "Transportation Research Part C CFP", url: "https://www.sciencedirect.com/journal/transportation-research-part-c-emerging-technologies/about/call-for-papers", desc: "新兴技术、自动驾驶与低空交通", domains: ["交通", "低空", "停车"] },
        { name: "Transportation Research Part D CFP", url: "https://www.sciencedirect.com/journal/transportation-research-part-d-transport-and-environment/about/call-for-papers", desc: "交通与环境、电动化与低碳", domains: ["交通", "低空", "物流", "电动汽车充电"] },
        { name: "Transportation Research Part E CFP", url: "https://www.sciencedirect.com/journal/transportation-research-part-e-logistics-and-transportation-review/about/call-for-papers", desc: "物流、供应链与多式联运顶刊", domains: ["物流", "交通", "低空"] },
        { name: "Transportation Research Part F CFP", url: "https://www.sciencedirect.com/journal/transportation-research-part-f-traffic-psychology-and-behaviour/about/call-for-papers", desc: "交通心理、驾驶行为与人因", domains: ["交通", "停车"] },
        { name: "Accident Analysis & Prevention CFP", url: "https://www.sciencedirect.com/journal/accident-analysis-and-prevention/about/call-for-papers", desc: "交通安全旗舰期刊 · 中科院一区", domains: ["交通"] },
        { name: "Journal of Transport Geography CFP", url: "https://www.sciencedirect.com/journal/journal-of-transport-geography/about/call-for-papers", desc: "交通地理、TOD 与空间可达性", domains: ["交通", "停车"] },
        { name: "Expert Systems with Applications CFP", url: "https://www.sciencedirect.com/journal/expert-systems-with-applications/about/call-for-papers", desc: "智能优化算法与交通/物流应用", domains: ["交通", "物流", "低空"] },
        { name: "Sustainable Cities and Society CFP", url: "https://www.sciencedirect.com/journal/sustainable-cities-and-society/about/call-for-papers", desc: "智慧城市交通、韧性与低碳出行", domains: ["交通", "停车", "低空", "电动汽车充电"] },
        { name: "Applied Energy CFP", url: "https://www.sciencedirect.com/journal/applied-energy/about/call-for-papers", desc: "交通能源转型与充电网络优化", domains: ["交通", "低空", "电动汽车充电"] },
        { name: "Communications in Transportation Research", url: "https://www.sciencedirect.com/journal/communications-in-transportation-research/about/call-for-papers", desc: "清华大学主办 · 钻石 OA 一区 Top", domains: ["交通", "低空", "物流", "电动汽车充电"] },
        { name: "IEEE T-ITS Special Issues", url: "https://ieee-itss.org/pub/t-its/special-issues/", desc: "IEEE 智能交通系统汇刊官方专刊", domains: ["交通", "低空", "停车", "电动汽车充电"] },
        { name: "IEEE T-IV / ITSM (IEEE ITSS)", url: "https://ieee-itss.org/pub/t-iv/", desc: "IEEE 智能车辆汇刊与 ITS 杂志", domains: ["交通", "低空"] },
        { name: "INFORMS Transportation Science CFP", url: "https://pubsonline.informs.org/journal/trsc", desc: "UTD24 交通运筹顶刊（路径/物流/共享出行）", domains: ["交通", "物流", "低空"] },
        { name: "INFORMS Operations Research / MS", url: "https://pubsonline.informs.org/journal/opre", desc: "UTD24 运筹学与管理科学顶刊", domains: ["物流", "交通"] },
        { name: "Transportmetrica A & B / JITS (T&F)", url: "https://www.tandfonline.com/journals/ttra21", desc: "科协 T1 交通规划、动态交通流与 ITS", domains: ["交通", "停车"] },
        { name: "Springer Transportation / NETS", url: "https://link.springer.com/journal/11116", desc: "出行行为、政策评估与网络空间经济", domains: ["交通", "物流"] },
        { name: "ASCE JTE Part A: Systems", url: "https://ascelibrary.org/journal/jtepbs", desc: "美国土木工程师学会交通系统经典刊", domains: ["交通", "停车", "电动汽车充电"] },
        { name: "中国公路学报 / 交通运输工程学报", url: "http://zgglxb.chd.edu.cn/", desc: "国内公路与综合交通科协 T1 双璧", domains: ["交通", "物流", "低空"] },
        { name: "交通运输系统工程与信息 / 铁道学报", url: "http://www.tcsae.org/", desc: "国内智能交通与轨道交通顶级中文刊", domains: ["交通", "物流"] },
      ],
    },
    {
      id: "conferences",
      title: "二、国际权威学术会议征稿入口（CFP）",
      items: [
        { name: "TRB Annual Meeting", url: "https://www.trb.org/AnnualMeeting/AnnualMeeting.aspx", desc: "美国交通研究委员会年会（全球最大交通会议）", domains: ["交通", "停车", "物流", "低空", "电动汽车充电"] },
        { name: "IEEE ITSC (ITS Conference)", url: "https://ieee-itsc.org/2027/contributions/call-for-papers/", desc: "IEEE 智能交通系统旗舰年度会议", domains: ["交通", "低空", "停车", "电动汽车充电"] },
        { name: "IEEE IV (Intelligent Vehicles)", url: "https://ieee-iv.org/2027/contributions/call-for-papers/", desc: "IEEE 智能车辆与自动驾驶顶会", domains: ["交通", "低空"] },
        { name: "ISTTT 国际交通流理论大会", url: "https://isttt.org/", desc: "交通与交通流理论界奥林匹克（每两年一届）", domains: ["交通"] },
        { name: "WCTR 世界交通研究大会", url: "https://www.wctrs-society.com/", desc: "世界交通研究学会旗舰大会", domains: ["交通", "物流", "停车"] },
        { name: "COTA CICTP 国际交通大会", url: "https://cota-home.org/", desc: "海外华人交通协会年度国际会议", domains: ["交通", "低空", "物流", "停车", "电动汽车充电"] },
        { name: "hEART 欧洲交通研究年会", url: "https://www.heart-web.org/", desc: "欧洲交通研究学会高水平年会", domains: ["交通", "停车", "物流"] },
        { name: "TRISTAN 交通分析三年会", url: "https://www.informs.org/Recognizing-Excellence/Community-Prizes/Transportation-Science-and-Logistics-Society", desc: "交通网络与运筹建模顶级研讨会", domains: ["交通", "物流"] },
        { name: "INFORMS TSL Workshop", url: "https://connect.informs.org/tsl/home", desc: "INFORMS 交通科学与物流分会专题会", domains: ["物流", "交通", "低空"] },
        { name: "EWGT 欧洲交通工作组年会", url: "https://www.ewgt.org/", desc: "EURO 交通建模、优化与控制年会", domains: ["交通", "物流"] },
        { name: "ITS World Congress 世界智能交通大会", url: "https://itsworldcongress.com/", desc: "全球智能交通产学研综合旗舰大会", domains: ["交通", "停车", "低空", "物流", "电动汽车充电"] },
        { name: "WikiCFP 交通与物流征稿库", url: "http://www.wikicfp.com/cfp/call?conference=transportation", desc: "国际会议与期刊专刊实时截稿日历", domains: ["交通", "物流", "低空", "停车"] },
      ],
    },
    {
      id: "tenders",
      title: "三、招标、开标与科研项目申报官方入口",
      items: [
        { name: "中国政府采购网 (CCGP)", url: "https://www.ccgp.gov.cn/", desc: "全国中央及地方政府采购招标/磋商权威平台", domains: ["交通", "物流", "低空", "停车", "电动汽车充电"] },
        { name: "全国公共资源交易平台 (GGZY)", url: "https://www.ggzy.gov.cn/", desc: "全国工程建设与政府采购开标汇总入口", domains: ["交通", "物流", "低空", "停车", "电动汽车充电"] },
        { name: "北京市公共资源交易服务平台", url: "https://ggzyfw.beijing.gov.cn/", desc: "北京市交通、静态交通与市政招标公告", domains: ["交通", "停车", "低空", "物流"] },
        { name: "北京市政府采购网", url: "http://www.ccgp-beijing.gov.cn/", desc: "北京市市级及区级政府采购公开招标", domains: ["交通", "停车", "低空", "物流"] },
        { name: "交通运输部（采购与科技专栏）", url: "https://www.mot.gov.cn/", desc: "部属科技项目、行业标准与政府采购公告", domains: ["交通", "物流", "低空", "电动汽车充电"] },
        { name: "中国招标投标公共服务平台", url: "https://www.cebpubservice.com/", desc: "国企/央企及重大基础设施招标公告汇总", domains: ["交通", "物流", "低空", "停车", "电动汽车充电"] },
        { name: "国家自然科学基金委 (NSFC)", url: "https://www.nsfc.gov.cn/", desc: "面上/青年/重点/重大研究计划项目指南", domains: ["交通", "物流", "低空", "停车", "电动汽车充电"] },
        { name: "北京市自然科学基金委", url: "https://kw.beijing.gov.cn/", desc: "北京市科委与自然基金项目申报通知", domains: ["交通", "低空", "停车"] },
        { name: "全国哲学社会科学工作办公室", url: "http://www.nopss.gov.cn/", desc: "国家社科基金交通政策与城市治理申报", domains: ["交通", "物流", "低空"] },
        { name: "国家科技管理信息系统公共服务平台", url: "https://service.most.gov.cn/", desc: "国家重点研发计划与科技重大专项申报", domains: ["交通", "低空", "物流"] },
      ],
    },
  ];

  const QUICK_SEARCH_KEYWORDS = {
    "交通": { zh: "智慧交通", en: "transportation" },
    "物流": { zh: "智慧物流", en: "logistics" },
    "低空": { zh: "低空经济", en: "low-altitude UAV" },
    "停车": { zh: "智慧停车", en: "smart parking" },
    "电动汽车充电": { zh: "电动汽车充电", en: "electric vehicle charging" },
  };

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function localTodayIso() {
    try {
      var parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Singapore",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date());
      var map = {};
      parts.forEach(function (p) { map[p.type] = p.value; });
      if (map.year && map.month && map.day) return map.year + "-" + map.month + "-" + map.day;
    } catch (_) {}
    var d = new Date(Date.now() + 8 * 3600000);
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
  }

  function pad2(n) { return String(n).padStart(2, "0"); }

  function validYmd(y, m, d) {
    y = Number(y); m = Number(m); d = Number(d);
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return "";
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "";
    return y + "-" + pad2(m) + "-" + pad2(d);
  }

  var EN_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function parseDeadlineIso(value) {
    if (value == null) return "";
    var s = String(value).trim();
    if (!s) return "";
    var m = s.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
    if (m) return validYmd(m[1], m[2], m[3]);
    m = s.match(/(\d{1,2})\s+([A-Za-z]{3,9})\.?\s*,?\s*(\d{4})/);
    if (m && EN_MONTHS[m[2].slice(0, 3).toLowerCase()]) return validYmd(m[3], EN_MONTHS[m[2].slice(0, 3).toLowerCase()], m[1]);
    m = s.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})/);
    if (m && EN_MONTHS[m[1].slice(0, 3).toLowerCase()]) return validYmd(m[3], EN_MONTHS[m[1].slice(0, 3).toLowerCase()], m[2]);
    return "";
  }

  function itemDeadlineIso(item) {
    return parseDeadlineIso(item && item.deadline) || "";
  }

  function isRollingItem(item) {
    if (itemDeadlineIso(item)) return false;
    var label = String((item && (item.deadline_label || item.deadline)) || "");
    if (!String((item && item.deadline) || "").trim() && !label.trim()) return true;
    return /滚动|常年|长期|开放|待定|rolling|open|tbd|ongoing/i.test(label);
  }

  function daysUntil(isoDate) {
    var iso = parseDeadlineIso(isoDate);
    if (!iso) return null;
    const todayIso = localTodayIso();
    const t0 = Date.parse(todayIso + "T00:00:00Z");
    const t1 = Date.parse(iso + "T00:00:00Z");
    if (Number.isNaN(t0) || Number.isNaN(t1)) return null;
    return Math.round((t1 - t0) / 86400000);
  }

  function itemDaysLeft(item) {
    var iso = itemDeadlineIso(item);
    if (!iso) return null;
    return daysUntil(iso);
  }

  function isItemExpired(item) {
    var diff = itemDaysLeft(item);
    return diff !== null && diff < 0;
  }

  function isItemActiveClient(item) {
    var iso = itemDeadlineIso(item);
    if (iso) {
      var diff = daysUntil(iso);
      return diff !== null && diff >= 0;
    }
    return isRollingItem(item);
  }

  function hostnameOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./i, "");
    } catch (_) {
      return "";
    }
  }

  function hashHue(str) {
    let h = 2166136261;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    const hues = [210, 168, 28, 262, 340, 140, 12, 190, 48, 300, 96, 230];
    return hues[h % hues.length];
  }

  function monogramOf(name, host) {
    const src = (name || host || "?").trim();
    const ch = Array.from(src.replace(/^[^A-Za-z0-9\u4e00-\u9fa5]+/, ""))[0] || "?";
    if (/[\u4e00-\u9fa5]/.test(ch)) return ch;
    const m = src.match(/[A-Za-z0-9]{1,2}/);
    return (m ? m[0] : ch).toUpperCase();
  }

  function portalIconHtml(name, url) {
    const host = hostnameOf(url);
    const mono = monogramOf(name, host);
    const hue = hashHue(host || name);
    const img = host
      ? '<img src="https://www.google.com/s2/favicons?domain=' + encodeURIComponent(host) + '&amp;sz=64" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fav-host="' + esc(host) + '" data-fav-step="0">'
      : "";
    return '<span class="portal-ico' + (host ? "" : " is-fallback") + '" style="--mh:' + hue + '" aria-hidden="true">' + esc(mono) + img + "</span>";
  }

  function wireFaviconFallbacks(root) {
    root.querySelectorAll("img[data-fav-host]").forEach(function (img) {
      var fallback = function () {
        var step = Number(img.getAttribute("data-fav-step") || "0");
        var host = img.getAttribute("data-fav-host") || "";
        if (step === 0 && host) {
          img.setAttribute("data-fav-step", "1");
          img.src = "https://icons.duckduckgo.com/ip3/" + encodeURIComponent(host) + ".ico";
        } else {
          var wrap = img.closest(".portal-ico");
          if (wrap) wrap.classList.add("is-fallback");
          img.remove();
        }
      };
      img.addEventListener("error", fallback);
      img.addEventListener("load", function () {
        if (img.naturalWidth > 0 && img.naturalWidth <= 16 && img.getAttribute("data-fav-step") === "0") {
          fallback();
        }
      });
    });
  }

  function openIdb() {
    return new Promise(function (resolve, reject) {
      if (!("indexedDB" in window)) return reject(new Error("no-idb"));
      var req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  async function saveBookmarks() {
    var arr = Array.from(savedIds);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(arr)); } catch (_) {}
    try {
      var db = await openIdb();
      await new Promise(function (res, rej) {
        var tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(arr, STORAGE_KEY);
        tx.oncomplete = res;
        tx.onerror = function () { rej(tx.error); };
      });
    } catch (_) {}
  }

  async function loadBookmarks() {
    var arr = null;
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) arr = JSON.parse(raw);
    } catch (_) {}
    if (!Array.isArray(arr)) {
      try {
        var db = await openIdb();
        arr = await new Promise(function (res) {
          var tx = db.transaction(IDB_STORE, "readonly");
          var req = tx.objectStore(IDB_STORE).get(STORAGE_KEY);
          req.onsuccess = function () { res(req.result); };
          req.onerror = function () { res(null); };
        });
      } catch (_) {}
    }
    if (Array.isArray(arr)) {
      savedIds = new Set(arr.filter(function (x) { return typeof x === "string"; }));
    }
    updateSavedCounter();
  }

  function updateSavedCounter() {
    var el = document.getElementById("calls-saved-count");
    if (!el) return;
    // 仅统计当前仍在有效期内且未被删除的已收藏条目
    var n = activeItems.length
      ? activeItems.filter(function (it) { return savedIds.has(it.id) && !isItemDeleted(it); }).length
      : savedIds.size;
    el.textContent = String(n);
  }


  /* ---------- 永久删除（localStorage + IndexedDB 双写） ---------- */
  function normText(str) {
    return String(str == null ? "" : str)
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\s\u00a0]+/g, " ")
      .replace(/[\u2010-\u2015\u2212]/g, "-")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .trim();
  }

  function normUrl(url) {
    var s = String(url == null ? "" : url).trim();
    if (!s) return "";
    try {
      var u = new URL(s, location.href);
      var host = u.hostname.toLowerCase().replace(/^www\./, "");
      var path = u.pathname.replace(/\/+$/, "");
      var params = Array.from(u.searchParams.entries())
        .filter(function (kv) { return !/^(utm_|fbclid$|gclid$|ref$|spm$)/i.test(kv[0]); })
        .sort(function (a, b) { return (a[0] + "=" + a[1]).localeCompare(b[0] + "=" + b[1]); })
        .map(function (kv) { return kv[0] + "=" + kv[1]; })
        .join("&");
      return host + path + (params ? "?" + params : "");
    } catch (_) {
      return s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
    }
  }

  // 条目匹配键：id + 归一化签名（标题+链接；标题+主办/来源），抓取重新生成 id 后仍能命中
  function itemDeletionKeys(item) {
    var keys = [];
    if (item.id) keys.push("id:" + String(item.id));
    var title = normText(item.title);
    var url = normUrl(item.url);
    if (title) keys.push("sig:" + title + "|" + url);
    else if (url) keys.push("url:" + url);
    var venue = normText(item.organizer || "") || normText(item.source_name || "");
    if (title && venue) keys.push("tv:" + title + "|" + venue);
    return keys;
  }

  function portalDeletionKeys(p) {
    var keys = [];
    var name = normText(p.name);
    var url = normUrl(p.url);
    keys.push("portal:" + name + "|" + url);
    return keys;
  }

  function keysDeleted(keys) {
    for (var i = 0; i < keys.length; i++) if (deletedKeySet.has(keys[i])) return true;
    return false;
  }

  function isItemDeleted(item) { return keysDeleted(itemDeletionKeys(item)); }
  function isPortalDeleted(p) { return keysDeleted(portalDeletionKeys(p)); }

  function visibleActiveItems() {
    return activeItems.filter(function (it) { return !isItemDeleted(it); });
  }

  function rebuildDeletedKeySet() {
    deletedKeySet = new Set();
    deletedRecords.forEach(function (r) {
      (r.keys || []).forEach(function (k) { if (typeof k === "string") deletedKeySet.add(k); });
    });
  }

  function normalizeDeletedPayload(raw) {
    if (!raw) return [];
    if (typeof raw === "string") {
      try { raw = JSON.parse(raw); } catch (_) { return []; }
    }
    var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.records) ? raw.records : []);
    var out = [];
    list.forEach(function (r) {
      if (typeof r === "string") out.push({ keys: [r], title: "", kind: "item", at: 0 });
      else if (r && Array.isArray(r.keys)) {
        out.push({
          keys: r.keys.filter(function (k) { return typeof k === "string" && k; }),
          title: typeof r.title === "string" ? r.title : "",
          kind: r.kind === "portal" ? "portal" : "item",
          at: Number(r.at) || 0,
        });
      }
    });
    return out.filter(function (r) { return r.keys.length; });
  }

  function recordSig(r) { return r.keys.slice().sort().join("\u0001"); }

  function idbGetDeleted() {
    return openIdb().then(function (db) {
      return new Promise(function (res) {
        try {
          var tx = db.transaction(IDB_STORE, "readonly");
          var req = tx.objectStore(IDB_STORE).get(DELETED_IDB_KEY);
          req.onsuccess = function () { res(req.result == null ? null : req.result); };
          req.onerror = function () { res(null); };
        } catch (_) { res(null); }
      });
    }).catch(function () { return null; });
  }

  function idbPutDeleted(payload) {
    return openIdb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(payload, DELETED_IDB_KEY);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { rej(tx.error); };
        tx.onabort = function () { rej(tx.error); };
      });
    });
  }

  async function loadDeleted() {
    var ls = [];
    try { ls = normalizeDeletedPayload(localStorage.getItem(DELETED_LS_KEY)); } catch (_) {}
    var idb = normalizeDeletedPayload(await idbGetDeleted());
    // 合并两处记录：任一处存在的删除都保留（防止其中一处被清理后条目“复活”）
    var merged = [];
    var seen = new Set();
    ls.concat(idb).forEach(function (r) {
      var sig = recordSig(r);
      if (seen.has(sig)) return;
      seen.add(sig);
      merged.push(r);
    });
    merged.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    deletedRecords = merged;
    rebuildDeletedKeySet();
    if (merged.length !== ls.length || merged.length !== idb.length) saveDeleted();
  }

  function saveDeleted() {
    var payload = { v: 1, updatedAt: Date.now(), records: deletedRecords.map(function (r) {
      return { keys: r.keys.slice(), title: r.title || "", kind: r.kind || "item", at: r.at || 0 };
    }) };
    try { localStorage.setItem(DELETED_LS_KEY, JSON.stringify(payload)); } catch (_) {}
    deletedWriteChain = deletedWriteChain.then(function () { return idbPutDeleted(payload); }).catch(function () {});
    return deletedWriteChain;
  }

  function refreshAfterDeletionChange() {
    updateTabCounts();
    updateSavedCounter();
    renderDeletedPill();
    renderFeed();
    renderPortals();
    renderTypeChips();
    syncDomainChips();
    syncTimeChips();
    renderActiveBar();
  }

  function deleteByKeys(keys, title, kind, cardEl) {
    if (!keys.length || keysDeleted(keys)) return;
    deletedRecords.push({ keys: keys, title: title || "", kind: kind || "item", at: Date.now() });
    rebuildDeletedKeySet();
    saveDeleted();
    var finish = function () { refreshAfterDeletionChange(); focusAfterDelete(); };
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (cardEl && !reduce) {
      cardEl.classList.add("is-removing");
      cardEl.setAttribute("aria-hidden", "true");
      setTimeout(finish, 160);
    } else {
      finish();
    }
  }

  function focusAfterDelete() {
    var undo = document.getElementById("calls-undo-delete");
    if (undo && !undo.closest("[hidden]")) { try { undo.focus({ preventScroll: true }); } catch (_) { undo.focus(); } }
  }

  function undoLastDelete() {
    if (!deletedRecords.length) return;
    deletedRecords.pop();
    rebuildDeletedKeySet();
    saveDeleted();
    refreshAfterDeletionChange();
  }

  function restoreAllDeleted() {
    if (!deletedRecords.length) return;
    deletedRecords = [];
    rebuildDeletedKeySet();
    saveDeleted();
    refreshAfterDeletionChange();
  }

  function ensureDeletedPill() {
    if (document.getElementById("calls-deleted-pill")) return;
    var host = document.querySelector(".calls-toolbar__right");
    if (!host) return;
    var pill = document.createElement("span");
    pill.id = "calls-deleted-pill";
    pill.className = "calls-deleted-pill";
    pill.hidden = true;
    pill.setAttribute("role", "status");
    pill.setAttribute("aria-live", "polite");
    pill.innerHTML = '<span class="calls-deleted-pill__text">已删除 <strong id="calls-deleted-count">0</strong> 条</span>' +
      '<button type="button" class="calls-deleted-pill__btn" id="calls-undo-delete" title="撤销最近一次删除">撤销上一条</button>' +
      '<button type="button" class="calls-deleted-pill__btn" id="calls-restore-all" title="恢复所有已删除条目">恢复全部</button>';
    host.appendChild(pill);
    pill.querySelector("#calls-undo-delete").addEventListener("click", undoLastDelete);
    pill.querySelector("#calls-restore-all").addEventListener("click", restoreAllDeleted);
  }

  function renderDeletedPill() {
    ensureDeletedPill();
    var pill = document.getElementById("calls-deleted-pill");
    if (!pill) return;
    var n = deletedRecords.length;
    pill.hidden = n === 0;
    var c = document.getElementById("calls-deleted-count");
    if (c) c.textContent = String(n);
  }

  function renderQuickSearch() {
    var container = document.getElementById("calls-qs-links");
    if (!container) return;
    var kw = QUICK_SEARCH_KEYWORDS[state.qsDomain] || QUICK_SEARCH_KEYWORDS["交通"];
    var zh = encodeURIComponent(kw.zh);
    var en = encodeURIComponent(kw.en);
    var links = [
      { label: "中国政府采购网搜「" + kw.zh + "」", url: "https://search.ccgp.gov.cn/bxsearch?searchtype=1&page_index=1&bidSort=0&pinMu=0&bidType=1&dbselect=bidx&kw=" + zh },
      { label: "全国公共资源交易平台", url: "https://www.ggzy.gov.cn/" },
      { label: "ScienceDirect 专刊", url: "https://www.sciencedirect.com/search?qs=" + en + "%20call%20for%20papers" },
      { label: "IEEE ITSS 征稿", url: "https://ieee-itss.org/pub/t-its/special-issues/" },
      { label: "WikiCFP 搜「" + kw.en + "」", url: "http://www.wikicfp.com/cfp/servlet/tool.search?q=" + en + "&year=f" },
      { label: "国家自然基金委", url: "https://www.nsfc.gov.cn/" },
    ];
    container.innerHTML = links.map(function (l) {
      return '<a class="qs-link" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.label) + " ↗</a>";
    }).join("");
  }

  var CAT_LABELS = { journal_si: "期刊专刊", conference: "国际会议", tender: "招标/项目" };

  function countdownBadgeHtml(item) {
    if (!item.deadline) {
      return '<span class="cd-badge cd-badge--open">' + esc(item.deadline_label || "滚动/常年开放") + "</span>";
    }
    var diff = daysUntil(item.deadline);
    if (diff === null) return '<span class="cd-badge cd-badge--open">' + esc(item.deadline_label || item.deadline || "截止日期待定") + "</span>";
    if (diff < 0) return '<span class="cd-badge cd-badge--expired">已截止 ' + Math.abs(diff) + " 天 · " + esc(itemDeadlineIso(item) || item.deadline) + "</span>";
    var cls = "cd-badge--open";
    if (diff <= 7) cls = "cd-badge--urgent";
    else if (diff <= 14) cls = "cd-badge--soon";
    var dayText = diff === 0 ? "今日截止" : "剩 " + diff + " 天";
    return '<span class="cd-badge ' + cls + '">' + dayText + " · 截止 " + esc(item.deadline) + "</span>";
  }

  function renderCard(item) {
    var isSaved = savedIds.has(item.id);
    var catLabel = typeLabelOf(item.category) || CAT_LABELS[item.category] || "动态";
    var domHtml = (item.domains || []).map(function (d) {
      return '<span class="dom-tag">' + esc(d) + "</span>";
    }).join("");

    var metaBits = [];
    if (item.organizer) metaBits.push("<span><strong>主办/单位：</strong>" + esc(item.organizer) + "</span>");
    if (item.location_or_region) metaBits.push("<span><strong>地区/地点：</strong>" + esc(item.location_or_region) + "</span>");
    if (item.event_date) metaBits.push("<span><strong>会期/开标：</strong>" + esc(item.event_date) + "</span>");
    if (item.budget) metaBits.push('<span class="call-card__budget">预算：' + esc(item.budget) + "</span>");

    return '<article class="call-card" data-call-id="' + esc(item.id) + '">' +
      '<div class="call-card__top"><div class="call-card__badges"><span class="cat-badge cat-badge--' + esc(item.category) + '">' + esc(catLabel) + "</span>" + domHtml + "</div>" + countdownBadgeHtml(item) + "</div>" +
      '<h3 class="call-card__title"><a href="' + esc(item.url) + '" target="_blank" rel="noopener">' + esc(item.title) + "</a></h3>" +
      '<div class="call-card__meta">' + metaBits.join("") + "</div>" +
      '<p class="call-card__summary">' + esc(item.summary || "") + "</p>" +
      '<div class="call-card__foot"><span class="call-card__source">来源：' + esc(item.source_name || hostnameOf(item.url)) + "</span>" +
      '<div class="call-card__actions"><button type="button" class="call-star-btn' + (isSaved ? " is-saved" : "") + '" data-save-id="' + esc(item.id) + '" aria-pressed="' + (isSaved ? "true" : "false") + '">' + (isSaved ? "★ 已收藏" : "☆ 收藏") + "</button>" +
      '<button type="button" class="call-delete-btn" data-delete-id="' + esc(item.id) + '" title="删除此条，之后不再显示" aria-label="删除：' + esc(item.title) + '">删除</button>' +
      '<a class="call-open-btn" href="' + esc(item.url) + '" target="_blank" rel="noopener">查看官方公告 ↗</a></div></div></article>';
  }



  /* ---------- 自定义组合筛选 ---------- */
  function typeLabelOf(id) {
    var found = typeCatalog.filter(function (t) { return t.id === id; })[0];
    if (found) return found.label;
    return (CAT_LABELS && CAT_LABELS[id]) || id;
  }

  function rebuildTypeCatalog() {
    var seen = {};
    var list = KNOWN_TYPES.slice();
    list.forEach(function (t) { seen[t.id] = true; });
    allItems.forEach(function (it) {
      var id = it && it.category ? String(it.category) : "";
      if (!id || seen[id]) return;
      seen[id] = true;
      list.push({ id: id, label: (it.category_label || it.type || CAT_LABELS[id] || id) });
    });
    typeCatalog = list;
  }

  function poolItems() {
    return allItems.filter(function (it) {
      if (isItemDeleted(it)) return false;
      if (!state.showExpired && isItemExpired(it)) return false;
      if (!state.showExpired && !isItemActiveClient(it) && !isItemExpired(it)) return false;
      return true;
    });
  }

  function matchesDomains(item, domains) {
    if (!domains || !domains.length) return true;
    var ds = item.domains || [];
    for (var i = 0; i < domains.length; i++) if (ds.indexOf(domains[i]) !== -1) return true;
    return false;
  }

  function matchesTypes(item, types) {
    if (!types || !types.length) return true;
    return types.indexOf(String(item.category || "")) !== -1;
  }

  function matchesQuery(item, q) {
    if (!q) return true;
    var hay = [item.title, item.organizer, item.location_or_region, item.summary, item.source_name, item.deadline_label, (item.domains || []).join(" ")].join(" ").toLowerCase();
    return hay.indexOf(q) !== -1;
  }

  function matchesSource(item) {
    if (!state.source) return true;
    return String(item.source_name || "") === state.source;
  }

  function matchesSaved(item) {
    return !state.savedOnly || savedIds.has(item.id);
  }

  function normalizedRange() {
    var a = parseDeadlineIso(state.rangeFrom);
    var b = parseDeadlineIso(state.rangeTo);
    if (a && b && a > b) return { from: b, to: a };
    return { from: a, to: b };
  }

  function matchesTime(item) {
    var iso = itemDeadlineIso(item);
    var diff = iso ? daysUntil(iso) : null;
    var rolling = !iso && isRollingItem(item);
    var mode = state.time;

    if (mode === "rolling") return rolling;

    if (mode === "7" || mode === "14" || mode === "30" || mode === "90") {
      if (diff === null) return false;
      return diff >= 0 && diff <= Number(mode);
    }

    if (mode === "custom") {
      var ok = true;
      var hasN = state.customDays !== null && state.customDays !== "" && !Number.isNaN(Number(state.customDays));
      var range = normalizedRange();
      var hasRange = Boolean(range.from || range.to);
      if (!hasN && !hasRange) return true;
      if (hasN) {
        var n = Math.max(0, Math.floor(Number(state.customDays)));
        if (diff === null || diff < 0 || diff > n) ok = false;
      }
      if (hasRange) {
        if (!iso) ok = false;
        else {
          if (range.from && iso < range.from) ok = false;
          if (range.to && iso > range.to) ok = false;
        }
      }
      return ok;
    }
    return true;
  }

  function matchesExcept(item, except) {
    var q = state.query.trim().toLowerCase();
    if (except !== "type" && !matchesTypes(item, state.types)) return false;
    if (except !== "domain" && !matchesDomains(item, state.domains)) return false;
    if (except !== "time" && !matchesTime(item)) return false;
    if (except !== "source" && !matchesSource(item)) return false;
    if (!matchesSaved(item)) return false;
    if (!matchesQuery(item, q)) return false;
    return true;
  }

  function facetBase(except) {
    return poolItems().filter(function (it) { return matchesExcept(it, except); });
  }

  function toggleInList(list, value) {
    var i = list.indexOf(value);
    if (i === -1) list.push(value);
    else list.splice(i, 1);
    return list;
  }

  function snapshotFilters() {
    return {
      types: state.types.slice(),
      domains: state.domains.slice(),
      time: state.time,
      customDays: state.customDays,
      rangeFrom: state.rangeFrom || "",
      rangeTo: state.rangeTo || "",
      showExpired: !!state.showExpired,
      source: state.source || "",
      sort: state.sort || "deadline",
      query: state.query || "",
      savedOnly: !!state.savedOnly,
    };
  }

  function applyFilterSnapshot(f) {
    f = f || {};
    state.types = Array.isArray(f.types) ? f.types.filter(function (x) { return typeof x === "string"; }) : [];
    state.domains = Array.isArray(f.domains) ? f.domains.filter(function (x) { return DOMAIN_ORDER.indexOf(x) !== -1; }) : [];
    var time = f.time || "all";
    if (["all", "7", "14", "30", "90", "rolling", "custom"].indexOf(String(time)) === -1) time = "all";
    state.time = String(time);
    state.customDays = f.customDays === 0 || f.customDays ? Number(f.customDays) : null;
    if (state.customDays !== null && Number.isNaN(state.customDays)) state.customDays = null;
    state.rangeFrom = typeof f.rangeFrom === "string" ? f.rangeFrom : "";
    state.rangeTo = typeof f.rangeTo === "string" ? f.rangeTo : "";
    state.showExpired = !!f.showExpired;
    state.source = typeof f.source === "string" ? f.source : "";
    state.sort = ["deadline", "fetched", "source", "domain"].indexOf(f.sort) !== -1 ? f.sort : "deadline";
    state.query = typeof f.query === "string" ? f.query : "";
    state.savedOnly = !!f.savedOnly;
    if (state.view === "portals") state.view = "feed";
    state.cat = state.types.length === 1 ? state.types[0] : "all";
  }

  function resetFilters() {
    applyFilterSnapshot({});
    state.activePreset = "";
    state.view = "feed";
    state.cat = "all";
  }

  function filtersAreDefault() {
    return !state.types.length && !state.domains.length && state.time === "all" &&
      (state.customDays === null || state.customDays === "") && !state.rangeFrom && !state.rangeTo &&
      !state.showExpired && !state.source && !state.query.trim() && !state.savedOnly;
  }

  var BUILTIN_PRESETS = [
    { id: "builtin-14", name: "14天内截止", builtin: true, filters: { time: "14" } },
    { id: "builtin-si", name: "仅看专刊征稿", builtin: true, filters: { types: ["journal_si"] } },
    { id: "builtin-ev-si", name: "电动汽车充电专刊", builtin: true, filters: { types: ["journal_si"], domains: ["电动汽车充电"] } },
  ];

  function loadUserPresets() {
    try {
      var raw = localStorage.getItem(PRESETS_KEY);
      if (!raw) return [];
      var data = JSON.parse(raw);
      var list = Array.isArray(data) ? data : (data && Array.isArray(data.presets) ? data.presets : []);
      return list.filter(function (p) { return p && typeof p.name === "string" && p.name.trim() && p.filters && typeof p.filters === "object"; }).map(function (p) {
        return { id: String(p.id || ("p-" + Math.random().toString(36).slice(2))), name: p.name.trim().slice(0, 40), builtin: false, filters: p.filters, at: Number(p.at) || 0 };
      });
    } catch (_) { return []; }
  }

  function saveUserPresets(list) {
    var payload = { v: 1, presets: list.map(function (p) { return { id: p.id, name: p.name, filters: p.filters, at: p.at || Date.now() }; }) };
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(payload)); } catch (_) {}
  }

  function renderTypeChips() {
    var host = document.getElementById("cf-type-chips");
    if (!host) return;
    var base = facetBase("type");
    var allOn = state.types.length === 0;
    var html = '<button type="button" class="calls-pill cf-chip' + (allOn ? " is-active" : "") + '" data-type="ALL" aria-pressed="' + (allOn ? "true" : "false") + '">全部类型 <span class="cf-count" data-type-count="ALL">' + base.length + "</span></button>";
    typeCatalog.forEach(function (t) {
      var on = state.types.indexOf(t.id) !== -1;
      var n = base.filter(function (it) { return String(it.category || "") === t.id; }).length;
      html += '<span class="cf-split' + (on ? " is-active" : "") + '">' +
        '<button type="button" class="calls-pill cf-chip' + (on ? " is-active" : "") + '" data-type="' + esc(t.id) + '" aria-pressed="' + (on ? "true" : "false") + '" title="单击切换；双击仅看「' + esc(t.label) + '」">' + esc(t.label) + ' <span class="cf-count" data-type-count="' + esc(t.id) + '">' + n + "</span></button>" +
        '<button type="button" class="cf-only" data-type-only="' + esc(t.id) + '" title="仅看' + esc(t.label) + '" aria-label="仅看' + esc(t.label) + '">仅</button></span>';
    });
    var sig = typeCatalog.map(function (t) { return t.id; }).join("|");
    if (host.getAttribute("data-sig") !== sig) {
      host.innerHTML = html;
      host.setAttribute("data-sig", sig);
    } else {
      host.querySelectorAll("[data-type]").forEach(function (btn) {
        var t = btn.getAttribute("data-type");
        var on = t === "ALL" ? allOn : state.types.indexOf(t) !== -1;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        var wrap = btn.closest(".cf-split");
        if (wrap) wrap.classList.toggle("is-active", on);
        var c = btn.querySelector(".cf-count");
        if (c) c.textContent = t === "ALL" ? String(base.length) : String(base.filter(function (it) { return String(it.category || "") === t; }).length);
      });
    }
  }

  function syncDomainChips() {
    var base = facetBase("domain");
    document.querySelectorAll("#cf-domain-chips [data-domain]").forEach(function (btn) {
      var d = btn.getAttribute("data-domain");
      var on = d === "ALL" ? state.domains.length === 0 : state.domains.indexOf(d) !== -1;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      var wrap = btn.closest(".cf-split");
      if (wrap) wrap.classList.toggle("is-active", on);
    });
    DOMAIN_ORDER.forEach(function (d) {
      var el = document.querySelector('[data-domain-count="' + d + '"]');
      if (el) el.textContent = String(base.filter(function (it) { return (it.domains || []).indexOf(d) !== -1; }).length);
    });
  }

  function syncTimeChips() {
    var base = facetBase("time");
    document.querySelectorAll("#cf-time-chips [data-time]").forEach(function (btn) {
      var t = btn.getAttribute("data-time");
      var on = state.time === t;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var counts = {
      "7": base.filter(function (it) { var d = itemDaysLeft(it); return d !== null && d >= 0 && d <= 7; }).length,
      "14": base.filter(function (it) { var d = itemDaysLeft(it); return d !== null && d >= 0 && d <= 14; }).length,
      "30": base.filter(function (it) { var d = itemDaysLeft(it); return d !== null && d >= 0 && d <= 30; }).length,
      "90": base.filter(function (it) { var d = itemDaysLeft(it); return d !== null && d >= 0 && d <= 90; }).length,
      rolling: base.filter(function (it) { return !itemDeadlineIso(it) && isRollingItem(it); }).length,
    };
    Object.keys(counts).forEach(function (k) {
      var el = document.querySelector('[data-time-count="' + k + '"]');
      if (el) el.textContent = String(counts[k]);
    });
    var daysInput = document.getElementById("cf-custom-days");
    if (daysInput && document.activeElement !== daysInput) daysInput.value = state.customDays === null || state.customDays === "" ? "" : String(state.customDays);
    var fromInput = document.getElementById("cf-range-from");
    if (fromInput && document.activeElement !== fromInput) fromInput.value = state.rangeFrom || "";
    var toInput = document.getElementById("cf-range-to");
    if (toInput && document.activeElement !== toInput) toInput.value = state.rangeTo || "";
    var exp = document.getElementById("cf-show-expired");
    if (exp) exp.checked = !!state.showExpired;
    var customOn = state.time === "custom";
    document.querySelectorAll(".cf-row--custom .cf-input").forEach(function (el) { el.classList.toggle("is-active", customOn); });
  }

  function fillSourceSelect() {
    var sel = document.getElementById("cf-source-select");
    if (!sel) return;
    var names = [];
    allItems.forEach(function (it) {
      var n = String(it.source_name || "").trim();
      if (n && names.indexOf(n) === -1) names.push(n);
    });
    names.sort(function (a, b) { return a.localeCompare(b, "zh-CN"); });
    var current = state.source;
    sel.innerHTML = '<option value="">全部来源</option>' + names.map(function (n) {
      return '<option value="' + esc(n) + '">' + esc(n) + "</option>";
    }).join("");
    sel.value = current;
    if (sel.value !== current) { state.source = ""; sel.value = ""; }
  }

  function syncToolControls() {
    var searchInput = document.getElementById("calls-search-input");
    if (searchInput && document.activeElement !== searchInput) searchInput.value = state.query || "";
    var sortSel = document.getElementById("calls-sort-select");
    if (sortSel) sortSel.value = state.sort || "deadline";
    var sourceSel = document.getElementById("cf-source-select");
    if (sourceSel) sourceSel.value = state.source || "";
    var savedBtn = document.getElementById("calls-saved-toggle");
    if (savedBtn) {
      savedBtn.classList.toggle("is-active", state.savedOnly);
      savedBtn.setAttribute("aria-pressed", state.savedOnly ? "true" : "false");
    }
    document.querySelectorAll(".calls-tab").forEach(function (b) {
      var cat = b.getAttribute("data-cat");
      var on = false;
      if (state.view === "portals") on = cat === "portals";
      else if (cat === "all") on = state.types.length === 0;
      else if (cat !== "portals") on = state.types.length === 1 && state.types[0] === cat;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function activeFilterChips() {
    var chips = [];
    state.types.forEach(function (t) { chips.push({ key: "type", value: t, label: "类型：" + typeLabelOf(t) }); });
    state.domains.forEach(function (d) { chips.push({ key: "domain", value: d, label: "方向：" + d }); });
    if (state.time === "custom") {
      if (state.customDays !== null && state.customDays !== "") chips.push({ key: "customDays", value: "", label: "自定义 " + state.customDays + " 天内截止" });
      var range = normalizedRange();
      if (range.from || range.to) chips.push({ key: "range", value: "", label: "截止日期 " + (range.from || "不限") + " — " + (range.to || "不限") });
      if ((state.customDays === null || state.customDays === "") && !range.from && !range.to) chips.push({ key: "time", value: "", label: "自定义时间" });
    } else if (state.time !== "all") {
      chips.push({ key: "time", value: "", label: TIME_LABELS[state.time] || state.time });
    }
    if (state.showExpired) chips.push({ key: "expired", value: "", label: "显示已截止" });
    if (state.source) chips.push({ key: "source", value: "", label: "来源：" + state.source });
    if (state.savedOnly) chips.push({ key: "saved", value: "", label: "仅看已收藏" });
    if (state.query.trim()) chips.push({ key: "query", value: "", label: "关键词：" + state.query.trim() });
    return chips;
  }

  function renderActiveBar() {
    var countEl = document.getElementById("calls-match-count");
    var chipsEl = document.getElementById("calls-active-chips");
    var shown = state.view === "portals" ? countMatchedPortals() : filteredFeedItems().length;
    var total = state.view === "portals" ? countVisiblePortals() : poolItems().length;
    if (countEl) countEl.textContent = "当前显示 " + shown + " / " + total + " 条";
    if (!chipsEl) return;
    var chips = activeFilterChips();
    if (!chips.length) {
      chipsEl.innerHTML = '<span class="cf-active-empty">未设置筛选条件</span>';
      return;
    }
    chipsEl.innerHTML = chips.map(function (c) {
      return '<button type="button" class="cf-active-chip" data-clear-key="' + esc(c.key) + '" data-clear-value="' + esc(c.value) + '" title="移除该筛选">' + esc(c.label) + ' <span aria-hidden="true">×</span></button>';
    }).join("");
  }

  function renderPresets() {
    var host = document.getElementById("cf-preset-list");
    if (!host) return;
    var users = loadUserPresets();
    var all = BUILTIN_PRESETS.concat(users);
    host.innerHTML = all.map(function (p) {
      var on = state.activePreset === p.id;
      return '<span class="cf-preset' + (on ? " is-active" : "") + (p.builtin ? " is-builtin" : "") + '">' +
        '<button type="button" class="cf-preset__apply" data-preset-apply="' + esc(p.id) + '" aria-pressed="' + (on ? "true" : "false") + '">' + esc(p.name) + "</button>" +
        (p.builtin ? "" : '<button type="button" class="cf-preset__del" data-preset-del="' + esc(p.id) + '" title="删除方案「' + esc(p.name) + '」" aria-label="删除方案 ' + esc(p.name) + '">×</button>') +
        "</span>";
    }).join("");
  }

  function findPreset(id) {
    var all = BUILTIN_PRESETS.concat(loadUserPresets());
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }

  function refreshFiltersAndViews() {
    renderTypeChips();
    syncDomainChips();
    syncTimeChips();
    syncToolControls();
    updateTabCounts();
    updateSavedCounter();
    renderFeed();
    renderPortals();
    renderActiveBar();
    renderPresets();
  }

  function markPresetDirty() { state.activePreset = ""; }

  function filteredFeedItems() {
    return poolItems().filter(function (it) { return matchesExcept(it, ""); });
  }

  function sortDeadlineKey(item) {
    return itemDeadlineIso(item) || "9999-12-31";
  }

  function renderFeed() {
    var feedSection = document.getElementById("calls-feed-section");
    var grid = document.getElementById("calls-feed-grid");
    var titleEl = document.getElementById("calls-feed-title");
    var subEl = document.getElementById("calls-feed-sub");
    if (!feedSection || !grid) return;

    if (state.view === "portals") {
      feedSection.hidden = true;
      return;
    }
    feedSection.hidden = false;

    var list = filteredFeedItems();
    if (titleEl) {
      if (state.types.length === 1) titleEl.textContent = typeLabelOf(state.types[0]) + "（组合筛选）";
      else if (state.types.length > 1) titleEl.textContent = "已选 " + state.types.length + " 类动态（组合筛选）";
      else titleEl.textContent = state.showExpired ? "征稿与招标动态（含已截止）" : "当前有效期内动态（专刊 · 会议 · 招标）";
    }
    if (subEl) {
      var hiddenNote = expiredHiddenCount > 0 && !state.showExpired ? " · 已自动隐藏 " + expiredHiddenCount + " 条过期条目" : "";
      subEl.textContent = "当前筛选命中 " + list.length + " 条（基准日期：" + localTodayIso() + "，新加坡时间 UTC+8" + hiddenNote + "）";
    }

    if (!list.length) {
      var delNote = deletedRecords.length ? "已删除的条目可通过筛选栏中的「撤销上一条」或「恢复全部」找回。" : "";
      grid.innerHTML = '<div class="calls-empty">当前筛选条件下暂无匹配条目。可点击「清空全部筛选」，或放宽类型、方向与截止时间条件。' + delNote + "</div>";
      return;
    }

    if (state.sort === "domain") {
      var chunks = [];
      var placed = {};
      DOMAIN_ORDER.forEach(function (dom) {
        var group = list.filter(function (x) { return (x.domains || [])[0] === dom; });
        if (!group.length) return;
        group.forEach(function (x) { placed[x.id] = true; });
        chunks.push('<div class="calls-group-heading">' + esc(dom) + "方向（" + group.length + " 条）</div>");
        chunks.push(group.map(renderCard).join(""));
      });
      var rest = list.filter(function (x) { return !placed[x.id]; });
      if (rest.length) {
        chunks.push('<div class="calls-group-heading">其他方向（' + rest.length + " 条）</div>");
        chunks.push(rest.map(renderCard).join(""));
      }
      grid.innerHTML = chunks.join("");
      return;
    }

    var sorted = list.slice().sort(function (a, b) {
      if (state.sort === "fetched") {
        return String(b.fetched_at || "").localeCompare(String(a.fetched_at || "")) ||
          sortDeadlineKey(a).localeCompare(sortDeadlineKey(b));
      }
      if (state.sort === "source") {
        return String(a.source_name || "").localeCompare(String(b.source_name || ""), "zh-CN") ||
          sortDeadlineKey(a).localeCompare(sortDeadlineKey(b));
      }
      var da = itemDaysLeft(a);
      var db = itemDaysLeft(b);
      if (da === null && db === null) return 0;
      if (da === null) return 1;
      if (db === null) return -1;
      return da - db || sortDeadlineKey(a).localeCompare(sortDeadlineKey(b));
    });
    grid.innerHTML = sorted.map(renderCard).join("");
  }

  function renderPortals() {
    var container = document.getElementById("calls-portals-container");
    var section = document.getElementById("calls-portals-section");
    if (!container || !section) return;

    var q = state.query.trim().toLowerCase();
    var html = PORTAL_GROUPS.map(function (grp) {
      var matched = grp.items.filter(function (p) {
        if (isPortalDeleted(p)) return false;
        if (!matchesDomains(p, state.domains)) return false;
        if (q) {
          var hay = [p.name, p.desc, p.url, (p.domains || []).join(" ")].join(" ").toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });
      if (!matched.length) return "";
      var cards = matched.map(function (p) {
        var host = hostnameOf(p.url);
        var tags = (p.domains || []).map(function (d) {
          return '<span class="portal-card__tag">' + esc(d) + "</span>";
        }).join("");
        return '<div class="portal-card portal-card--deletable" data-portal-key="' + esc(portalDeletionKeys(p)[0]) + '">' +
          '<a class="portal-card__link" href="' + esc(p.url) + '" target="_blank" rel="noopener">' +
          portalIconHtml(p.name, p.url) +
          '<div class="portal-card__body"><div class="portal-card__name" title="' + esc(p.name) + '">' + esc(p.name) + "</div>" +
          '<div class="portal-card__desc">' + esc(p.desc) + "</div>" +
          '<div class="portal-card__host"><span>' + esc(host) + '</span><span class="portal-card__tags">' + tags + "</span></div></div></a>" +
          '<button type="button" class="call-delete-btn portal-delete-btn" data-delete-portal="' + esc(portalDeletionKeys(p)[0]) + '" title="删除此入口，之后不再显示" aria-label="删除：' + esc(p.name) + '">删除</button></div>';
      }).join("");
      return '<div class="portal-group"><div class="portal-group__head"><h3 class="portal-group__title">' + esc(grp.title) + ' <span class="portal-group__count">' + matched.length + '</span></h3></div><div class="portal-grid">' + cards + "</div></div>";
    }).join("");

    container.innerHTML = html || '<div class="calls-empty">没有匹配当前关键词或方向的官方入口。' + (deletedRecords.length ? "已删除的入口可通过筛选栏中的「撤销上一条」或「恢复全部」找回。" : "") + "</div>";
    wireFaviconFallbacks(container);

    var pCount = document.querySelector('[data-cat-count="portals"]');
    if (pCount) pCount.textContent = String(countVisiblePortals());
  }

  function countMatchedPortals() {
    var q = state.query.trim().toLowerCase();
    return PORTAL_GROUPS.reduce(function (s, g) {
      return s + g.items.filter(function (p) {
        if (isPortalDeleted(p)) return false;
        if (!matchesDomains(p, state.domains)) return false;
        if (q) {
          var hay = [p.name, p.desc, p.url, (p.domains || []).join(" ")].join(" ").toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      }).length;
    }, 0);
  }

  function countVisiblePortals() {
    return PORTAL_GROUPS.reduce(function (s, g) {
      return s + g.items.filter(function (p) { return !isPortalDeleted(p); }).length;
    }, 0);
  }

  function updateTabCounts() {
    var vis = visibleActiveItems();
    var counts = {
      all: vis.length,
      journal_si: vis.filter(function (x) { return x.category === "journal_si"; }).length,
      conference: vis.filter(function (x) { return x.category === "conference"; }).length,
      tender: vis.filter(function (x) { return x.category === "tender"; }).length,
      portals: countVisiblePortals(),
    };
    Object.keys(counts).forEach(function (k) {
      var el = document.querySelector('[data-cat-count="' + k + '"]');
      if (el) el.textContent = String(counts[k]);
    });
    var totalEl = document.getElementById("calls-stat-total");
    if (totalEl) totalEl.textContent = counts.all + " 条（" + counts.portals + " 官网入口）";
  }

  function wireControls() {
    document.querySelectorAll(".calls-tab").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cat = btn.getAttribute("data-cat") || "all";
        if (cat === "portals") {
          state.view = "portals";
          state.cat = "portals";
        } else {
          state.view = "feed";
          state.types = cat === "all" ? [] : [cat];
          state.cat = cat;
          markPresetDirty();
        }
        refreshFiltersAndViews();
        if (cat === "portals") {
          var sec = document.getElementById("calls-portals-section");
          if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });

    var typeHost = document.getElementById("cf-type-chips");
    if (typeHost) {
      typeHost.addEventListener("click", function (e) {
        var only = e.target.closest("[data-type-only]");
        if (only) {
          state.types = [only.getAttribute("data-type-only")];
          state.view = "feed";
          markPresetDirty();
          refreshFiltersAndViews();
          return;
        }
        var btn = e.target.closest("[data-type]");
        if (!btn) return;
        var t = btn.getAttribute("data-type");
        if (t === "ALL") state.types = [];
        else toggleInList(state.types, t);
        state.view = "feed";
        markPresetDirty();
        refreshFiltersAndViews();
      });
      typeHost.addEventListener("dblclick", function (e) {
        var btn = e.target.closest("[data-type]");
        if (!btn) return;
        var t = btn.getAttribute("data-type");
        if (!t || t === "ALL") return;
        state.types = [t];
        state.view = "feed";
        markPresetDirty();
        refreshFiltersAndViews();
      });
    }

    var domHost = document.getElementById("cf-domain-chips");
    if (domHost) {
      domHost.addEventListener("click", function (e) {
        var only = e.target.closest("[data-domain-only]");
        var btn = e.target.closest("[data-domain]");
        var d = only ? only.getAttribute("data-domain-only") : (btn ? btn.getAttribute("data-domain") : "");
        if (!d) return;
        if (only || d === "ALL") state.domains = d === "ALL" ? [] : [d];
        else toggleInList(state.domains, d);
        if (state.domains.length === 1 && QUICK_SEARCH_KEYWORDS[state.domains[0]]) {
          state.qsDomain = state.domains[0];
          document.querySelectorAll(".qs-dom-btn").forEach(function (b) {
            b.classList.toggle("is-active", b.getAttribute("data-qs-dom") === state.qsDomain);
          });
          renderQuickSearch();
        }
        markPresetDirty();
        refreshFiltersAndViews();
      });
      domHost.addEventListener("dblclick", function (e) {
        var btn = e.target.closest("[data-domain]");
        if (!btn) return;
        var d = btn.getAttribute("data-domain");
        if (!d || d === "ALL") return;
        state.domains = [d];
        markPresetDirty();
        refreshFiltersAndViews();
      });
    }

    var timeHost = document.getElementById("cf-time-chips");
    if (timeHost) {
      timeHost.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-time]");
        if (!btn) return;
        state.time = btn.getAttribute("data-time") || "all";
        if (state.time !== "custom") {
          state.customDays = null;
          state.rangeFrom = "";
          state.rangeTo = "";
        }
        markPresetDirty();
        refreshFiltersAndViews();
      });
    }

    function enterCustomTime() {
      state.time = "custom";
      markPresetDirty();
      refreshFiltersAndViews();
    }

    var daysInput = document.getElementById("cf-custom-days");
    if (daysInput) {
      daysInput.addEventListener("input", function () {
        var v = daysInput.value.trim();
        if (v === "") {
          state.customDays = null;
          if (!state.rangeFrom && !state.rangeTo) state.time = "all";
          else state.time = "custom";
        } else {
          var n = Number(v);
          if (Number.isNaN(n) || n < 0) return;
          state.customDays = Math.floor(n);
          state.time = "custom";
        }
        markPresetDirty();
        refreshFiltersAndViews();
      });
    }

    function onRangeChange() {
      var fromInput = document.getElementById("cf-range-from");
      var toInput = document.getElementById("cf-range-to");
      state.rangeFrom = fromInput ? fromInput.value : "";
      state.rangeTo = toInput ? toInput.value : "";
      if (state.rangeFrom || state.rangeTo || (state.customDays !== null && state.customDays !== "")) state.time = "custom";
      else if (state.time === "custom") state.time = "all";
      markPresetDirty();
      refreshFiltersAndViews();
    }
    var fromInput = document.getElementById("cf-range-from");
    var toInput = document.getElementById("cf-range-to");
    if (fromInput) fromInput.addEventListener("change", onRangeChange);
    if (toInput) toInput.addEventListener("change", onRangeChange);

    var exp = document.getElementById("cf-show-expired");
    if (exp) {
      exp.addEventListener("change", function () {
        state.showExpired = !!exp.checked;
        markPresetDirty();
        refreshFiltersAndViews();
      });
    }

    var sourceSel = document.getElementById("cf-source-select");
    if (sourceSel) {
      sourceSel.addEventListener("change", function () {
        state.source = sourceSel.value || "";
        markPresetDirty();
        refreshFiltersAndViews();
      });
    }

    document.querySelectorAll(".qs-dom-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.qsDomain = btn.getAttribute("data-qs-dom") || "交通";
        document.querySelectorAll(".qs-dom-btn").forEach(function (b) { b.classList.toggle("is-active", b.getAttribute("data-qs-dom") === state.qsDomain); });
        renderQuickSearch();
      });
    });

    var searchInput = document.getElementById("calls-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", function () {
        state.query = searchInput.value || "";
        markPresetDirty();
        refreshFiltersAndViews();
      });
    }

    var sortSel = document.getElementById("calls-sort-select");
    if (sortSel) {
      sortSel.addEventListener("change", function () {
        state.sort = sortSel.value || "deadline";
        renderFeed();
      });
    }

    var savedBtn = document.getElementById("calls-saved-toggle");
    if (savedBtn) {
      savedBtn.addEventListener("click", function () {
        state.savedOnly = !state.savedOnly;
        markPresetDirty();
        refreshFiltersAndViews();
      });
    }

    var clearBtn = document.getElementById("calls-clear-filters");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        resetFilters();
        refreshFiltersAndViews();
      });
    }

    var chipsEl = document.getElementById("calls-active-chips");
    if (chipsEl) {
      chipsEl.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-clear-key]");
        if (!btn) return;
        var key = btn.getAttribute("data-clear-key");
        var value = btn.getAttribute("data-clear-value") || "";
        if (key === "type") state.types = state.types.filter(function (t) { return t !== value; });
        else if (key === "domain") state.domains = state.domains.filter(function (d) { return d !== value; });
        else if (key === "time") state.time = "all";
        else if (key === "customDays") {
          state.customDays = null;
          if (!state.rangeFrom && !state.rangeTo) state.time = "all";
        } else if (key === "range") {
          state.rangeFrom = "";
          state.rangeTo = "";
          if (state.customDays === null || state.customDays === "") state.time = "all";
        } else if (key === "expired") state.showExpired = false;
        else if (key === "source") state.source = "";
        else if (key === "saved") state.savedOnly = false;
        else if (key === "query") state.query = "";
        markPresetDirty();
        refreshFiltersAndViews();
      });
    }

    var presetForm = document.getElementById("cf-preset-form");
    if (presetForm) {
      presetForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var nameInput = document.getElementById("cf-preset-name");
        var name = nameInput ? nameInput.value.trim() : "";
        if (!name) {
          if (nameInput) nameInput.focus();
          return;
        }
        var users = loadUserPresets();
        var existing = users.filter(function (p) { return p.name === name; })[0];
        var id = existing ? existing.id : ("user-" + Date.now().toString(36));
        var rec = { id: id, name: name.slice(0, 40), filters: snapshotFilters(), at: Date.now(), builtin: false };
        if (existing) users = users.map(function (p) { return p.id === id ? rec : p; });
        else users.push(rec);
        saveUserPresets(users);
        state.activePreset = id;
        if (nameInput) nameInput.value = "";
        renderPresets();
      });
    }

    var presetList = document.getElementById("cf-preset-list");
    if (presetList) {
      presetList.addEventListener("click", function (e) {
        var del = e.target.closest("[data-preset-del]");
        if (del) {
          var did = del.getAttribute("data-preset-del");
          saveUserPresets(loadUserPresets().filter(function (p) { return p.id !== did; }));
          if (state.activePreset === did) state.activePreset = "";
          renderPresets();
          return;
        }
        var apply = e.target.closest("[data-preset-apply]");
        if (!apply) return;
        var preset = findPreset(apply.getAttribute("data-preset-apply"));
        if (!preset) return;
        applyFilterSnapshot(preset.filters);
        state.activePreset = preset.id;
        refreshFiltersAndViews();
      });
    }

    var feedGrid = document.getElementById("calls-feed-grid");
    if (feedGrid) {
      feedGrid.addEventListener("click", function (e) {
        var delBtn = e.target.closest("button[data-delete-id]");
        if (delBtn) {
          var did = delBtn.getAttribute("data-delete-id");
          var target = allItems.filter(function (it) { return String(it.id) === did; })[0];
          if (!target) return;
          deleteByKeys(itemDeletionKeys(target), target.title, "item", delBtn.closest(".call-card"));
          return;
        }
        var btn = e.target.closest("button[data-save-id]");
        if (!btn) return;
        var id = btn.getAttribute("data-save-id");
        if (!id) return;
        if (savedIds.has(id)) savedIds.delete(id);
        else savedIds.add(id);
        updateSavedCounter();
        saveBookmarks();
        renderFeed();
        renderActiveBar();
        renderTypeChips();
        syncDomainChips();
        syncTimeChips();
      });
    }

    var portalsBox = document.getElementById("calls-portals-container");
    if (portalsBox) {
      portalsBox.addEventListener("click", function (e) {
        var delBtn = e.target.closest("button[data-delete-portal]");
        if (!delBtn) return;
        e.preventDefault();
        var key = delBtn.getAttribute("data-delete-portal");
        var found = null;
        PORTAL_GROUPS.forEach(function (g) {
          g.items.forEach(function (p) { if (!found && portalDeletionKeys(p)[0] === key) found = p; });
        });
        if (!found) return;
        deleteByKeys(portalDeletionKeys(found), found.name, "portal", delBtn.closest(".portal-card"));
      });
    }

    window.addEventListener("storage", function (e) {
      if (e.key === DELETED_LS_KEY) {
        deletedRecords = normalizeDeletedPayload(e.newValue);
        rebuildDeletedKeySet();
        refreshAfterDeletionChange();
      }
      if (e.key === PRESETS_KEY) renderPresets();
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        var tag = (document.activeElement && document.activeElement.tagName) || "";
        if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
          e.preventDefault();
          if (searchInput) searchInput.focus();
        }
      }
    });
  }

  async function init() {
    await loadBookmarks();
    await loadDeleted();
    renderDeletedPill();
    wireControls();
    renderQuickSearch();
    renderPortals();
    renderPresets();

    try {
      var resp = await fetch("data/calls.json?v=" + Date.now());
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      rawData = await resp.json();
      var all = Array.isArray(rawData.items) ? rawData.items : [];
      allItems = all;
      activeItems = all.filter(isItemActiveClient);
      expiredHiddenCount = all.filter(isItemExpired).length;
      rebuildTypeCatalog();
      fillSourceSelect();
      updateSavedCounter();

      var updatedEl = document.getElementById("calls-stat-updated");
      if (updatedEl) updatedEl.textContent = rawData.updated_at || localTodayIso();

      refreshFiltersAndViews();
    } catch (err) {
      var grid = document.getElementById("calls-feed-grid");
      if (grid) {
        grid.innerHTML = '<div class="calls-empty">动态数据加载失败（' + esc(err && err.message || err) + "）。您仍可使用上方「快速直达实时检索」及下方官方入口汇总。</div>";
      }
      updateTabCounts();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
