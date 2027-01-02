/* ==========================================================================
   Hotspot Trend Analytics, 3-Dimension Word Cloud, 63-Journal Screening
   & Local-API Translation Engine for tracker-hotspots.html
   ========================================================================== */
(function () {
  "use strict";
  if (document.body.getAttribute("data-page") !== "tracker-hotspots") return;

  const LS_API_STORE = "pfz_aw_api_store_v2";
  const IDB_API_NAME = "pfzhao_academic_writer_db";
  const IDB_API_STORE = "config";
  const IDB_API_KEY = "api_store_v2";
  const LS_TRANS_CACHE = "pfz_hotspot_trans_v1";
  const LS_LIB_KEY = "pfzhao_library_v1";

  const DIM_COLORS = {
    topic: "var(--ha-col-topic)",
    method: "var(--ha-col-method)",
    keyword: "var(--ha-col-kw)",
  };
  const DIM_LABELS = {
    topic: "研究主题",
    method: "研究方法",
    keyword: "高频关键词",
  };

  const CLIENT_TOPICS = [
    ["电动汽车充电 / EV快充与V2G", "EV Charging", /vehicle-to-grid|\bv2g\b|fast charg|ev charg|electric vehicle charg|charging station|charging network|battery swap|快充|充电站|交能融合/i],
    ["自动驾驶与智能网联 (CAV)", "Autonomous Vehicle", /autonomous vehicl|automated vehicl|connected.+vehicl|\bcav\b|\bv2x\b|self-driving|platoon|车路协同|自动驾驶|智能网联/i],
    ["交通安全与事故致因", "Traffic Safety", /traffic safety|road safety|crash|collision|injury severity|accident|surrogate safety|pedestrian.+conflict|交通安全|事故/i],
    ["城市物流与路径规划 (VRP)", "Urban Logistics", /vehicle routing|\bvrp\b|urban logistics|last[- ]mile|freight|delivery|crowdshipping|supply chain|物流|配送|货运/i],
    ["多式联运 / 轨道与港航", "Multimodal Rail", /multimodal|intermodal|high-speed rail|railway|metro|maritime|port|container|transit|轨道交通|铁路|港口|多式联运/i],
    ["低空交通与无人机 (UAM)", "Urban Air Mobility", /urban air mobility|\buam\b|vertiport|evtol|low[- ]altitude|uav|drone|airspace|低空|无人机|垂直起降/i],
    ["共享出行与网约车调度", "Shared Mobility", /ride[- ]hailing|ride[- ]sourcing|ride[- ]sharing|shared mobility|on-demand mobility|carsharing|bikesharing|共享出行|网约车/i],
    ["共享停车与路侧管理", "Smart Parking", /shared parking|parking allocation|parking pricing|smart parking|curbside|curb space|parking demand|共享停车|停车/i],
    ["交通流预测与信号控制", "Traffic Flow", /traffic flow|traffic prediction|signal control|traffic control|congestion|traffic assignment|network equilibrium|交通流|信号控制/i],
    ["出行行为与交通公平", "Travel Behavior", /travel behavior|travel behaviour|mode choice|transport justice|accessibility|equity|built environment|出行行为|可达性/i],
    ["低碳交通与碳排放", "Decarbonization", /carbon emission|decarboniz|greenhouse gas|energy consumption|electrification|sustainable transport|碳排放|低碳/i],
    ["隐私保护与数据安全", "Privacy Security", /differential privacy|privacy[- ]preserving|federated learning|cybersecurity|location privacy|差分隐私|隐私保护/i],
    ["交通大模型与智能体", "Traffic LLM", /large language model|\bllm\b|foundation model|vision[- ]language|multi[- ]agent|generative ai|world model|大模型|智能体/i],
    ["交通网络韧性与可靠性", "Network Resilience", /resilien|disruption|reliability|vulnerability|evacuation|recovery|韧性|可靠性/i],
    ["枢纽行人流与空间寻路", "Pedestrian Hub", /pedestrian|crowd|wayfinding|station|hub|行人|客流|枢纽/i],
  ];

  const CLIENT_METHODS = [
    ["强化学习 / DRL", "Reinforcement Learning", /reinforcement learning|\bdrl\b|\bmarl\b|q-learning|actor-critic|\bppo\b|强化学习/i],
    ["混合整数规划 (MILP)", "MILP", /mixed[- ]integer|\bmilp\b|\bmip\b|integer programming|linear programming|混合整数|整数规划/i],
    ["深度学习与神经网络", "Deep Learning", /deep learning|neural network|\bcnn\b|\blstm\b|attention mechanism|深度学习|神经网络/i],
    ["图神经网络 (GNN)", "Graph Neural", /graph neural|\bgnn\b|\bgcn\b|spatio[- ]temporal graph|graph convolutional|图神经网络/i],
    ["Transformer / 大模型", "Transformer", /transformer|large language model|\bllm\b|fine[- ]tun|diffusion model|大语言模型/i],
    ["博弈论 / 双层规划", "Game Theory", /game theory|evolutionary game|stackelberg|nash equilibrium|bi[- ]level|bilevel|mechanism design|博弈|双层规划/i],
    ["随机与鲁棒优化 (DRO)", "Robust Optimization", /robust optimization|stochastic optimization|distributionally robust|chance[- ]constrained|鲁棒优化|随机优化/i],
    ["分支定价 / 列生成", "Branch-and-Price", /branch[- ]and[- ]price|branch[- ]and[- ]cut|column generation|benders decomposition|lagrangian relaxation|dynamic programming|分支定价|列生成/i],
    ["元启发式 (GA/ALNS)", "Heuristic", /metaheuristic|genetic algorithm|large neighborhood search|\balns\b|simulated annealing|tabu search|heuristic|启发式|遗传算法/i],
    ["离散选择与计量统计", "Discrete Choice", /logit|discrete choice|random parameter|structural equation|bayesian|panel data|regression|计量|离散选择/i],
    ["因果推断与可解释 ML", "Causal SHAP", /causal|difference[- ]in[- ]differences|\bshap\b|xgboost|random forest|gradient boosting|explainable|因果|可解释/i],
    ["微观仿真与数字孪生", "Digital Twin", /digital twin|microsimulation|agent[- ]based|\bsumo\b|\bvissim\b|monte carlo|仿真|数字孪生/i],
    ["联邦学习与差分隐私", "Federated Learning", /federated learning|differential privacy|privacy[- ]preserving|联邦学习|差分隐私/i],
    ["MPC 与最优控制", "MPC Control", /model predictive control|\bmpc\b|optimal control|trajectory planning|模型预测控制|轨迹规划/i],
  ];

  const THEME_SCREEN_RULES = {
    "电动汽车充电": /vehicle-to-grid|\bv2g\b|fast charg|charging station|charging network|charging infrastructure|ev charg|electric vehicle charg|battery swap|swapping station|highway service area|microgrid|photovoltaic|smart charg|energy storage|charging pile|charging facilit|ultra[- ]fast charg|wireless charg|chargers?\b|交能融合|快充|充电站|充电桩|充电设施|充换电|换电|车网互动|电动汽车充电/i,
    "低空交通与垂直起降场": /urban air mobility|\buam\b|vertiport|evtol|low[- ]altitude|drone delivery|uav routing|uav traffic|unmanned aerial|airspace|air taxi|drone logistics|低空|垂直起降|无人机/i,
    "共享停车与博弈优化": /shared parking|parking allocation|parking pricing|parking reservation|parking demand|parking management|curbside|curb space|parking lot|smart parking|共享停车|停车泊位|停车定价/i,
    "交通大模型与智能体": /large language model|\bllm\b|foundation model|vision[- ]language|\bvlm\b|generative ai|\bgpt\b|ai agent|multi[- ]agent|embodied ai|world model|diffusion model|大模型|智能体|语言模型/i,
    "差分隐私与数据安全": /differential privacy|privacy[- ]preserving|privacy protection|federated learning|data security|cybersecurity|cyber[- ]attack|location privacy|trajectory privacy|anonymization|adversarial attack|差分隐私|隐私保护|联邦学习/i,
    "交通物流": /freight|logistics|supply chain|last[- ]mile|delivery|vehicle routing|\bvrp\b|multimodal|intermodal|electric truck|heavy[- ]duty truck|port|maritime|container|warehouse|parcel|crowdshipping|物流|货运|配送|多式联运|港口|集装箱/i,
    "数学优化方法": /mixed[- ]integer|\bmilp\b|integer programming|robust optimization|stochastic optimization|distributionally robust|bi[- ]level|bilevel|branch[- ]and[- ]price|column generation|benders decomposition|lagrangian relaxation|dynamic programming|game theory|stackelberg|evolutionary game|nash equilibrium|metaheuristic|large neighborhood search|混合整数|鲁棒优化|随机优化|双层规划|博弈/i,
    "交通安全": /traffic safety|road safety|crash|accident|collision|injury severity|pedestrian safety|pedestrian.+conflict|near[- ]miss|surrogate safety|time-to-collision|driving behavior|driver behavior|distracted driving|vulnerable road user|交通安全|事故|碰撞|冲突/i,
  };

  const STOP_EN = new Set([
    "the","and","for","with","from","that","this","based","using","study","analysis","model","models",
    "modeling","approach","method","methods","framework","system","systems","data","network","networks",
    "urban","road","city","cities","new","novel","case","effect","effects","impact","impacts","performance",
    "design","evaluation","assessment","review","research","paper","results","proposed","under","into","over",
    "between","through","across","during","within","towards","high","low","large","small","real","time",
    "multi","dynamic","optimal","smart","transport","transportation","traffic","vehicle","vehicles","mobility",
    "driving","can","are","was","were","has","have","been","not","but","its","their","our","which","such",
    "also","more","than","other","both","two","three","first","different","existing","current","however","while","address","these","those","problem","definition","provide","provides","important","significant","potential","challenge","challenges","key","main","major","well","often","may","must","need","work","works",
  ]);

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Only allow http(s) links so data-supplied URLs cannot inject javascript: etc.
  function safeUrl(u, fallback) {
    const fb = fallback || "#";
    const raw = String(u == null ? "" : u).trim();
    if (!raw) return fb;
    try {
      const x = new URL(raw, location.href);
      return (x.protocol === "http:" || x.protocol === "https:") ? x.href : fb;
    } catch (_) { return fb; }
  }

  function fmtNum(n) {
    return Number(n || 0).toLocaleString("en-US");
  }

  function isEnglishText(s) {
    const t = String(s || "");
    const ascii = (t.match(/[A-Za-z]/g) || []).length;
    const cjk = (t.match(/[\u4e00-\u9fff]/g) || []).length;
    return ascii > 18 && ascii > cjk * 2;
  }

  function symLog(v) {
    return Math.sign(v) * Math.log10(1 + Math.abs(v) / 20);
  }

  let tooltipEl = null;
  function getTooltip() {
    if (!tooltipEl) {
      tooltipEl = document.createElement("div");
      tooltipEl.className = "ha-tooltip";
      tooltipEl.hidden = true;
      document.body.appendChild(tooltipEl);
    }
    return tooltipEl;
  }
  function showTip(evt, html) {
    const el = getTooltip();
    el.innerHTML = html;
    el.hidden = false;
    const pad = 14;
    let x = evt.clientX + pad;
    let y = evt.clientY + pad;
    const r = el.getBoundingClientRect();
    if (x + r.width > window.innerWidth - 10) x = Math.max(10, evt.clientX - r.width - pad);
    if (y + r.height > window.innerHeight - 10) y = Math.max(10, evt.clientY - r.height - pad);
    el.style.left = x + "px";
    el.style.top = y + "px";
  }
  function hideTip() {
    if (tooltipEl) tooltipEl.hidden = true;
  }

  /* ---------------- Local API Config Reader (reuses tools.html pfz_aw_api_store_v2) ---------------- */
  function readApiStoreLS() {
    try {
      const raw = localStorage.getItem(LS_API_STORE);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function readApiStoreIDB() {
    return new Promise((resolve) => {
      if (!window.indexedDB) { resolve(null); return; }
      let req;
      try { req = indexedDB.open(IDB_API_NAME, 1); } catch (_) { resolve(null); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_API_STORE)) db.createObjectStore(IDB_API_STORE);
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction(IDB_API_STORE, "readonly");
          const g = tx.objectStore(IDB_API_STORE).get(IDB_API_KEY);
          g.onsuccess = () => { resolve(g.result || null); db.close(); };
          g.onerror = () => { resolve(null); db.close(); };
        } catch (_) { resolve(null); db.close(); }
      };
      req.onerror = () => resolve(null);
    });
  }

  async function loadApiConfig() {
    const ls = readApiStoreLS();
    const idb = await readApiStoreIDB();
    let chosen = null;
    if (ls && idb) chosen = (Number(idb.updatedAt) || 0) > (Number(ls.updatedAt) || 0) ? idb : ls;
    else chosen = ls || idb;
    if (!chosen || !Array.isArray(chosen.profiles) || !chosen.profiles.length) return null;
    let prof = chosen.profiles.find((p) => p.id === chosen.activeProfileId) || chosen.profiles[0];
    const hasUsable = (p) => p && p.baseUrl && Array.isArray(p.keys) && p.keys.some((k) => k && k.enabled !== false && k.key);
    if (!hasUsable(prof)) {
      const alt = chosen.profiles.find(hasUsable);
      if (alt) prof = alt;
    }
    if (!hasUsable(prof)) return { configured: false, profile: prof, failover: chosen.failover !== false };
    const enabledKeys = prof.keys.filter((k) => k && k.enabled !== false && k.key);
    enabledKeys.sort((a, b) => (a.id === prof.activeKeyId ? -1 : b.id === prof.activeKeyId ? 1 : 0));
    return {
      configured: true,
      baseUrl: String(prof.baseUrl || "").replace(/\/+$/, ""),
      model: String(prof.model || "gpt-4o-mini").trim(),
      keys: enabledKeys,
      failover: chosen.failover !== false,
    };
  }

  function loadTransCache() {
    try {
      const raw = localStorage.getItem(LS_TRANS_CACHE);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }
  function saveTransCache(cache) {
    try { localStorage.setItem(LS_TRANS_CACHE, JSON.stringify(cache)); } catch (_) {}
  }

  async function translatePaperViaApi(title, abstractText, apiCfg) {
    if (!apiCfg || !apiCfg.configured) {
      throw new Error("尚未配置本机 API Key，请先前往「科研工作台 → API 配置」填写并保存（自动同步至此页面）。");
    }
    const endpoint = apiCfg.baseUrl + "/chat/completions";
    const sysPrompt = "你是交通运输工程与智能系统领域学术翻译专家。请将英文论文标题与摘要精准翻译为流畅、专业的中文学术表达。仅返回合法 JSON 对象：{\"title_zh\":\"...\",\"abstract_zh\":\"...\"}，不要输出额外解释或 Markdown 代码块。";
    const userPrompt = "Title: " + (title || "") + (abstractText ? "\nAbstract: " + abstractText : "");

    const keysToTry = apiCfg.failover ? apiCfg.keys : apiCfg.keys.slice(0, 1);
    let lastErr = null;
    for (let i = 0; i < keysToTry.length; i++) {
      const k = keysToTry[i];
      try {
        const resp = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + k.key,
          },
          body: JSON.stringify({
            model: apiCfg.model,
            temperature: 0.2,
            messages: [
              { role: "system", content: sysPrompt },
              { role: "user", content: userPrompt },
            ],
          }),
        });
        if (!resp.ok) {
          const errTxt = await resp.text().catch(() => "");
          const retryable = [401, 402, 403, 429].includes(resp.status);
          lastErr = new Error("API HTTP " + resp.status + (errTxt ? ": " + errTxt.slice(0, 100) : ""));
          if (retryable && i < keysToTry.length - 1) continue;
          throw lastErr;
        }
        const json = await resp.json();
        const content = (json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content) || "";
        const cleaned = content.replace(new RegExp("^\\x60{3}json\\s*", "i"), "").replace(new RegExp("\\x60{3}\\s*$"), "").trim();
        let parsed = null;
        try {
          parsed = JSON.parse(cleaned);
        } catch (_) {
          const m = cleaned.match(/\{[\s\S]*\}/);
          if (m) parsed = JSON.parse(m[0]);
        }
        if (parsed && (parsed.title_zh || parsed.abstract_zh)) {
          return {
            title_zh: String(parsed.title_zh || "").trim(),
            abstract_zh: String(parsed.abstract_zh || "").trim(),
            model: apiCfg.model,
            at: new Date().toISOString().slice(0, 10),
          };
        }
        return { title_zh: cleaned.slice(0, 260), abstract_zh: "", model: apiCfg.model, at: new Date().toISOString().slice(0, 10) };
      } catch (e) {
        lastErr = e;
        if (i === keysToTry.length - 1) throw e;
      }
    }
    throw lastErr || new Error("翻译请求失败");
  }

  function readSavedLib() {
    try { return JSON.parse(localStorage.getItem(LS_LIB_KEY) || "[]"); } catch (_) { return []; }
  }
  function isSavedLib(p) {
    const id = String(p.id || p.doi || p.title || "");
    return readSavedLib().some((x) => String(x.id || x.doi || x.title || "") === id);
  }
  function addToSavedLib(p) {
    const lib = readSavedLib();
    const id = String(p.id || p.doi || p.title || "");
    if (!lib.some((x) => String(x.id || x.doi || x.title || "") === id)) {
      lib.unshift(Object.assign({}, p, { saved_at: new Date().toISOString(), source_page: "tracker-hotspots" }));
      try { localStorage.setItem(LS_LIB_KEY, JSON.stringify(lib)); } catch (_) {}
    }
  }

  async function init() {
    const root = document.getElementById("hotspot-analytics-root");
    if (!root) return;

    let analytics, journalsData, hotspotsData, apiCfg;
    try {
      const [aRes, jRes, hRes, cfg] = await Promise.all([
        fetch("data/hotspots-analytics.json").then((r) => r.json()),
        fetch("data/journals.json").then((r) => r.json()).catch(() => ({ items: [] })),
        fetch("data/hotspots.json").then((r) => r.json()).catch(() => ({ items: [] })),
        loadApiConfig(),
      ]);
      analytics = aRes;
      journalsData = jRes;
      hotspotsData = hRes;
      apiCfg = cfg;
    } catch (err) {
      root.innerHTML = '<p class="note">热点趋势分析数据加载失败：' + esc(err.message) + "</p>";
      return;
    }

    const themes = analytics.themes || [];
    const years = analytics.years || [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
    const themeByKey = new Map(themes.map((t) => [t.key, t]));

    const jItems = Array.isArray(journalsData.items) ? journalsData.items : [];
    const hItems = Array.isArray(hotspotsData.items) ? hotspotsData.items : [];
    const screenedJ63 = [];
    const hKeys = new Set(hItems.map((p) => (p.doi || p.id || p.title || "").toLowerCase()));
    jItems.forEach((p) => {
      const blob = [p.title || "", p.abstract || "", (p.keywords || []).join(" ")].join(" ");
      const matchedThemes = [];
      Object.keys(THEME_SCREEN_RULES).forEach((tk) => {
        if (THEME_SCREEN_RULES[tk].test(blob)) matchedThemes.push(tk);
      });
      if (matchedThemes.length) {
        const dup = hKeys.has((p.doi || p.id || p.title || "").toLowerCase());
        screenedJ63.push(Object.assign({}, p, { _matchedThemes: matchedThemes, _inHotspotFeed: dup }));
      }
    });

    const fullCorpus = [];
    const seenC = new Set();
    jItems.concat(hItems).forEach((p) => {
      const k = (p.doi || p.id || p.title || "").toLowerCase();
      if (!seenC.has(k)) {
        seenC.add(k);
        const blob = [p.title || "", p.abstract || "", (p.keywords || []).join(" ")].join(" ");
        const mts = [];
        Object.keys(THEME_SCREEN_RULES).forEach((tk) => { if (THEME_SCREEN_RULES[tk].test(blob)) mts.push(tk); });
        if (p.category && THEME_SCREEN_RULES[p.category] && !mts.includes(p.category)) mts.push(p.category);
        fullCorpus.push(Object.assign({}, p, { _blob: blob, _matchedThemes: mts }));
      }
    });

    const state = {
      activeTheme: "ALL",
      wcDim: "all",
      wcCustomQuery: "",
      lineMode: "index",
      visibleLines: new Set(themes.map((t) => t.key)),
      burstTheme: themes[0] ? themes[0].key : "",
      feedSource: "hotspots",
      j63Page: 1,
    };

    const transCache = loadTransCache();
    const cs = analytics.corpus_summary || {};
    const kpi = analytics.summary_kpis || {};

    root.innerHTML =
      '<section class="ha-pipeline" aria-label="热点追踪四步处理流水线">' +
        '<div class="ha-pipe-step"><span class="ha-pipe-num">1</span><div class="ha-pipe-body"><strong>63 刊滚动与历史回溯采集</strong><span>整合 ' + esc(cs.journals_count || 63) + ' 刊 ' + fmtNum(cs.journals_papers_total || 811) + ' 篇滚动池 + ' + fmtNum(cs.hotspot_feed_total || 80) + ' 篇专题池 + 2019–2026 全球计量</span></div></div>' +
        '<div class="ha-pipe-step"><span class="ha-pipe-num">2</span><div class="ha-pipe-body"><strong>主题与自定义关键词筛选</strong><span>从 63 刊语料精准筛出 ' + fmtNum(screenedJ63.length) + ' 篇热点相关论文，支持自定义词实时重算</span></div></div>' +
        '<div class="ha-pipe-step"><span class="ha-pipe-num">3</span><div class="ha-pipe-body"><strong>本机 API 智能翻译</strong><span>自动复用「科研工作台」已存模型与多 Key 轮换，一键译出中文标题与摘要并本地缓存</span></div></div>' +
        '<div class="ha-pipe-step"><span class="ha-pipe-num">4</span><div class="ha-pipe-body"><strong>趋势图谱与三维词云</strong><span>年度演进、增速×影响力四象限、突现词/交叉矩阵与主题·方法·关键词三维词云</span></div></div>' +
      '</section>' +

      '<section class="ha-kpi-grid" aria-label="热点趋势核心指标">' +
        '<div class="ha-kpi-card"><span class="ha-kpi-label">8 大专题 2019–2026 指标文献</span><div class="ha-kpi-val">' + fmtNum(kpi.total_bibliometric_works) + ' 篇</div><div class="ha-kpi-sub">本地去重语料 ' + fmtNum(cs.full_corpus_unique) + ' 篇（63 刊命中 ' + fmtNum(screenedJ63.length) + ' 篇）</div></div>' +
        '<div class="ha-kpi-card ha-kpi-card--hot"><span class="ha-kpi-label">近两年增速最快前沿</span><div class="ha-kpi-val">' + esc(kpi.fastest_theme ? kpi.fastest_theme.key : "-") + '</div><div class="ha-kpi-sub">2023→2025 增速 <strong>+' + esc(kpi.fastest_theme ? kpi.fastest_theme.growth_2yr_pct : 0) + '%</strong> · ' + esc(kpi.fastest_theme ? kpi.fastest_theme.stage : "") + '</div></div>' +
        '<div class="ha-kpi-card ha-kpi-card--impact"><span class="ha-kpi-label">学术影响力领先方向</span><div class="ha-kpi-val">' + esc(kpi.highest_impact_theme ? kpi.highest_impact_theme.key : "-") + '</div><div class="ha-kpi-sub">2023–2025 代表作篇均被引 <strong>' + esc(kpi.highest_impact_theme ? kpi.highest_impact_theme.mean_citations_recent : 0) + '</strong> 次</div></div>' +
        '<div class="ha-kpi-card ha-kpi-card--cross"><span class="ha-kpi-label">63 刊最高频交叉融合</span><div class="ha-kpi-val">' + esc(kpi.top_convergence ? kpi.top_convergence.source + " × " + kpi.top_convergence.target : "-") + '</div><div class="ha-kpi-sub">跨专题共现 <strong>' + esc(kpi.top_convergence ? kpi.top_convergence.count : 0) + '</strong> 篇 · 高潜力选题交叉带</div></div>' +
      '</section>' +

      '<section class="ha-card" aria-label="基于实测数据的核心研判结论">' +
        '<div class="ha-card-head">' +
          '<div><h2 class="ha-card-title">数据驱动的核心趋势研判结论</h2><p class="ha-card-sub">每项结论均由 2019–2026 Crossref DOI 期刊出版元数据与本站 63 本核心期刊滚动池实测计算生成（更新：' + esc((analytics.generated_at || "").slice(0, 10)) + '）。</p></div>' +
        '</div>' +
        '<ul class="ha-conclusions">' +
          (analytics.overall_conclusions || []).map((c) => "<li>" + esc(c) + "</li>").join("") +
        '</ul>' +
      '</section>' +

      '<section class="ha-card" aria-label="研究热点三维交互式词云与全方位总结">' +
        '<div class="ha-card-head">' +
          '<div><h2 class="ha-card-title">研究热点词云图 · 三维提取与全方位分析总结</h2><p class="ha-card-sub">基于 63 刊滚动语料与热点池，按「研究主题 / 研究方法 / 高频关键词」三维提取。点击词云中任意词条即可联动筛选下方论文列表。</p></div>' +
          '<div class="ha-controls" id="ha-wc-dims">' +
            '<button type="button" class="ha-seg-btn is-active" data-dim="all">全部综合</button>' +
            '<button type="button" class="ha-seg-btn" data-dim="topic">研究主题</button>' +
            '<button type="button" class="ha-seg-btn" data-dim="method">研究方法</button>' +
            '<button type="button" class="ha-seg-btn" data-dim="keyword">高频关键词</button>' +
          '</div>' +
        '</div>' +
        '<div class="ha-wc-toolbar">' +
          '<div class="ha-wc-search"><input type="search" id="ha-wc-custom-q" placeholder="输入自定义关键词实时筛选语料并重算词云（如 V2G, MILP, LLM, crash）..." aria-label="自定义关键词重算词云"></div>' +
          '<div class="ha-controls" id="ha-wc-scope-info" style="font-size:12px;color:var(--muted);">当前语料范围：全部 8 大热点 · 891 篇</div>' +
        '</div>' +
        '<div class="ha-wc-grid">' +
          '<div class="ha-wc-stage">' +
            '<svg class="ha-wc-svg" id="ha-wc-svg" viewBox="0 0 640 300" role="img" aria-label="研究热点交互式词云图"></svg>' +
            '<div class="ha-wc-legend">' +
              '<div class="ha-wc-legend-dots">' +
                '<span class="ha-dot-item"><i class="ha-dot" style="background:' + DIM_COLORS.topic + '"></i>研究主题</span>' +
                '<span class="ha-dot-item"><i class="ha-dot" style="background:' + DIM_COLORS.method + '"></i>研究方法</span>' +
                '<span class="ha-dot-item"><i class="ha-dot" style="background:' + DIM_COLORS.keyword + '"></i>高频关键词</span>' +
              '</div>' +
              '<span>字号 = 语料出现频次 · 点击词条直达筛选</span>' +
            '</div>' +
          '</div>' +
          '<div class="ha-wc-summary" id="ha-wc-summary"></div>' +
        '</div>' +
      '</section>' +

      '<section class="ha-charts-row" aria-label="热点年度趋势与四象限分析图">' +
        '<div class="ha-card">' +
          '<div class="ha-card-head">' +
            '<div><h2 class="ha-card-title">8 大专题年度发文趋势演进（2019–2026）</h2><p class="ha-card-sub">支持切换归一化增速指数与绝对发文量；点击下方图例可单独对比任意专题（2026 为截至 12 月 28 日统计）。</p></div>' +
            '<div class="ha-controls" id="ha-line-mode">' +
              '<button type="button" class="ha-seg-btn is-active" data-mode="index">增速指数 (2021=100)</button>' +
              '<button type="button" class="ha-seg-btn" data-mode="abs">绝对发文量</button>' +
            '</div>' +
          '</div>' +
          '<div class="ha-svg-wrap"><svg class="ha-svg" id="ha-line-svg" viewBox="0 0 600 290" role="img" aria-label="年度发文趋势折线图"></svg></div>' +
          '<div class="ha-legend-pills" id="ha-line-legend"></div>' +
        '</div>' +
        '<div class="ha-card">' +
          '<div class="ha-card-head">' +
            '<div><h2 class="ha-card-title">增长动能 × 学术影响力四象限矩阵</h2><p class="ha-card-sub">横轴：2023→2025 增速（对数刻度）；纵轴：近三年篇均被引；气泡大小：2019–2026 总发文。点击气泡筛选对应论文。</p></div>' +
          '</div>' +
          '<div class="ha-svg-wrap"><svg class="ha-svg" id="ha-quad-svg" viewBox="0 0 600 290" role="img" aria-label="增长动能与学术影响力四象限气泡图"></svg></div>' +
          '<div class="ha-legend-pills" style="justify-content:space-between;font-size:11.5px;color:var(--muted);">' +
            '<div style="display:flex;gap:12px;flex-wrap:wrap;">' +
              '<span class="ha-dot-item"><i class="ha-dot" style="background:#dc2626"></i>爆发增长期</span>' +
              '<span class="ha-dot-item"><i class="ha-dot" style="background:#0d7a70"></i>快速上升期</span>' +
              '<span class="ha-dot-item"><i class="ha-dot" style="background:#2563eb"></i>高体量成熟期</span>' +
            '</div>' +
            '<span>虚线为 8 专题中位参考线</span>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section class="ha-card" aria-label="突现前沿词与专题交叉融合矩阵">' +
        '<div class="ha-card-head">' +
          '<div><h2 class="ha-card-title">突现前沿关键词（Burst）与 63 刊专题交叉融合热力图</h2><p class="ha-card-sub">左侧为 2024–2026 相对 2020–2022 的突现倍数（×Burst）；右侧为本站 63 刊与热点语料中 8 大专题两两共现篇数。</p></div>' +
        '</div>' +
        '<div class="ha-burst-cross-grid">' +
          '<div>' +
            '<div class="ha-controls" id="ha-burst-tabs" style="margin-bottom:8px;"></div>' +
            '<div id="ha-burst-meta" style="font-size:12px;color:var(--muted);margin-bottom:6px;"></div>' +
            '<div class="ha-burst-list" id="ha-burst-list"></div>' +
          '</div>' +
          '<div class="ha-matrix-wrap" id="ha-matrix-wrap"></div>' +
        '</div>' +
      '</section>' +

      '<section class="ha-card">' +
        '<details class="ha-method-details">' +
          '<summary><span>热点追踪方法与技术框架（融合 3 篇参考文献方法论）</span><span class="ha-method-toggle-hint">展开 / 收起详情 &#9662;</span></summary>' +
          '<div class="ha-method-grid">' +
            (analytics.methodology_sources || []).map((src) =>
              '<div class="ha-method-col">' +
                '<h4><a href="' + esc(safeUrl(src.url)) + '" target="_blank" rel="noopener">' + esc(src.title) + '</a></h4>' +
                '<div class="ha-method-meta">' + esc(src.source) + ' · ' + esc(src.date) + '</div>' +
                '<ul>' + (src.key_methods || []).map((m) => "<li>" + esc(m) + "</li>").join("") + '</ul>' +
              '</div>'
            ).join("") +
          '</div>' +
          '<div class="ha-lifecycle-bar">' +
            '<strong>本页量化生命周期判定规则：</strong>' +
            '<span><b>爆发增长期</b>：' + esc((analytics.lifecycle_rules || {}).explosive) + '</span>' +
            '<span><b>快速上升期</b>：' + esc((analytics.lifecycle_rules || {}).rising) + '</span>' +
            '<span><b>高体量成熟期</b>：' + esc((analytics.lifecycle_rules || {}).mature) + '</span>' +
          '</div>' +
        '</details>' +
      '</section>';

    function applyThemeFilter(themeKey) {
      state.activeTheme = themeKey || "ALL";
      if (themeKey && themeKey !== "ALL") state.burstTheme = themeKey;
      const pills = document.getElementById("tracker-pills");
      if (pills) {
        const target = pills.querySelector('.pill-btn[data-key="' + CSS.escape(state.activeTheme) + '"]');
        if (target && !target.classList.contains("is-active")) target.click();
      }
      renderWordCloudAndSummary();
      renderBurstPanel();
      if (state.feedSource === "j63") { state.j63Page = 1; renderJ63List(); }
    }

    function applySearchFilter(term) {
      const searchEl = document.getElementById("tracker-search");
      if (searchEl) {
        searchEl.value = term;
        searchEl.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (state.feedSource === "j63") { state.j63Page = 1; renderJ63List(); }
      const listAnchor = document.getElementById("ha-feed-bar") || document.getElementById("tracker-list");
      if (listAnchor) listAnchor.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function computeLiveDimensions() {
      const q = state.wcCustomQuery.trim().toLowerCase();
      const subset = fullCorpus.filter((p) => {
        if (state.activeTheme !== "ALL" && !(p._matchedThemes || []).includes(state.activeTheme)) return false;
        if (q && !p._blob.toLowerCase().includes(q)) return false;
        return true;
      });

      const topics = [];
      CLIENT_TOPICS.forEach(([zh, en, rx]) => {
        let c = 0;
        for (let i = 0; i < subset.length; i++) if (rx.test(subset[i]._blob)) c++;
        if (c > 0) topics.push({ term: zh, queryTerm: en, count: c, dim: "topic" });
      });
      topics.sort((a, b) => b.count - a.count);

      const methods = [];
      CLIENT_METHODS.forEach(([zh, en, rx]) => {
        let c = 0;
        for (let i = 0; i < subset.length; i++) if (rx.test(subset[i]._blob)) c++;
        if (c > 0) methods.push({ term: zh, queryTerm: en, count: c, dim: "method" });
      });
      methods.sort((a, b) => b.count - a.count);

      const kwMap = new Map();
      subset.forEach((p) => {
        const clean = (p.title + " " + (p.abstract || "")).toLowerCase().replace(/[^a-z0-9\s-]/g, " ");
        const toks = clean.split(/\s+/).map((w) => w.replace(/^-+|-+$/g, "")).filter((w) => w.length >= 3 && !/^\d+$/.test(w));
        const seenDoc = new Set();
        for (let i = 0; i < toks.length - 1; i++) {
          const a = toks[i], b = toks[i + 1];
          if (STOP_EN.has(a) || STOP_EN.has(b)) continue;
          const bg = a + " " + b;
          if (!seenDoc.has(bg)) {
            seenDoc.add(bg);
            kwMap.set(bg, (kwMap.get(bg) || 0) + 1);
          }
        }
      });
      const keywords = Array.from(kwMap.entries())
        .filter(([, c]) => c >= (subset.length > 40 ? 3 : 2))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([term, count]) => ({ term, queryTerm: term, count, dim: "keyword" }));

      const pairMap = new Map();
      subset.forEach((p) => {
        const ts = CLIENT_TOPICS.filter(([, , rx]) => rx.test(p._blob)).map(([zh]) => zh);
        const ms = CLIENT_METHODS.filter(([, , rx]) => rx.test(p._blob)).map(([zh]) => zh);
        ts.forEach((t) => ms.forEach((m) => {
          const k = t + "||" + m;
          pairMap.set(k, (pairMap.get(k) || 0) + 1);
        }));
      });
      const pairs = Array.from(pairMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k, count]) => {
          const parts = k.split("||");
          return { topic: parts[0], method: parts[1], count };
        });

      return { subsetCount: subset.length, topics, methods, keywords, pairs };
    }

    function renderWordCloudAndSummary() {
      const svg = document.getElementById("ha-wc-svg");
      const sumEl = document.getElementById("ha-wc-summary");
      const scopeEl = document.getElementById("ha-wc-scope-info");
      if (!svg || !sumEl) return;

      const res = computeLiveDimensions();
      if (scopeEl) {
        scopeEl.textContent = "当前语料范围：" + (state.activeTheme === "ALL" ? "全部 8 大热点" : state.activeTheme) +
          (state.wcCustomQuery.trim() ? " · 关键词「" + state.wcCustomQuery.trim() + "」" : "") +
          " · 共 " + fmtNum(res.subsetCount) + " 篇";
      }

      let words = [];
      if (state.wcDim === "topic") words = res.topics.slice(0, 18);
      else if (state.wcDim === "method") words = res.methods.slice(0, 18);
      else if (state.wcDim === "keyword") words = res.keywords.slice(0, 22);
      else {
        words = res.topics.slice(0, 9).concat(res.methods.slice(0, 9)).concat(res.keywords.slice(0, 10));
        words.sort((a, b) => b.count - a.count);
      }

      const W = 640, H = 300, cx = W / 2, cy = H / 2;
      if (!words.length) {
        svg.innerHTML = '<text x="320" y="155" text-anchor="middle" fill="var(--muted)" font-size="14">当前筛选条件下暂无足够词频数据，请清空自定义关键词或切换专题。</text>';
      } else {
        const maxC = words[0].count || 1;
        const minC = words[words.length - 1].count || 1;
        const placed = [];
        const nodes = [];

        words.forEach((w, idx) => {
          const norm = maxC === minC ? 0.6 : (w.count - minC) / (maxC - minC);
          const fontSize = Math.round(12 + norm * 14);
          let estW = 0;
          for (let i = 0; i < w.term.length; i++) {
            estW += w.term.charCodeAt(i) > 255 ? fontSize * 1.04 : fontSize * 0.62;
          }
          const boxW = estW + 16;
          const boxH = fontSize + 10;

          let placedBox = null;
          for (let step = 0; step < 420; step++) {
            const angle = step * 0.35 + idx * 0.7;
            const rad = 2.3 * Math.sqrt(step * 22);
            const x = cx + Math.cos(angle) * rad * 1.65;
            const y = cy + Math.sin(angle) * rad * 0.78;
            const bx1 = x - boxW / 2, by1 = y - boxH / 2, bx2 = x + boxW / 2, by2 = y + boxH / 2;
            if (bx1 < 8 || bx2 > W - 8 || by1 < 10 || by2 > H - 8) continue;
            let hit = false;
            for (let j = 0; j < placed.length; j++) {
              const p = placed[j];
              if (!(bx2 < p.x1 || bx1 > p.x2 || by2 < p.y1 || by1 > p.y2)) { hit = true; break; }
            }
            if (!hit) {
              placedBox = { x, y, x1: bx1, y1: by1, x2: bx2, y2: by2 };
              break;
            }
          }
          if (placedBox) {
            placed.push(placedBox);
            const col = DIM_COLORS[w.dim] || "#0d7a70";
            const weight = norm > 0.55 ? 700 : 600;
            nodes.push(
              '<text class="ha-wc-word" x="' + placedBox.x.toFixed(1) + '" y="' + (placedBox.y + fontSize * 0.35).toFixed(1) +
              '" text-anchor="middle" font-size="' + fontSize + '" font-weight="' + weight + '" fill="' + col +
              '" data-wc-q="' + esc(w.queryTerm) + '" data-wc-term="' + esc(w.term) + '" data-wc-dim="' + esc(DIM_LABELS[w.dim]) + '" data-wc-cnt="' + w.count + '">' +
              esc(w.term) + "</text>"
            );
          }
        });
        svg.innerHTML = nodes.join("");

        svg.querySelectorAll(".ha-wc-word").forEach((el) => {
          el.addEventListener("mousemove", (evt) => {
            showTip(evt, "<strong>" + esc(el.dataset.wcTerm) + "</strong>维度：" + esc(el.dataset.wcDim) + "<br>当前语料命中：<b>" + esc(el.dataset.wcCnt) + "</b> 篇<br><small>点击筛选下方对应论文</small>");
          });
          el.addEventListener("mouseleave", hideTip);
          el.addEventListener("click", () => applySearchFilter(el.dataset.wcQ));
        });
      }

      sumEl.innerHTML =
        '<div class="ha-sum-block">' +
          '<h4><i class="ha-dot" style="background:' + DIM_COLORS.topic + '"></i>Top 5 研究主题（点击筛选）</h4>' +
          '<div class="ha-chip-list">' +
            (res.topics.slice(0, 5).map((t) => '<button type="button" class="ha-dim-chip" data-sum-q="' + esc(t.queryTerm) + '">' + esc(t.term) + ' <b>' + t.count + '</b></button>').join("") || '<span class="note">暂无匹配</span>') +
          '</div>' +
        '</div>' +
        '<div class="ha-sum-block">' +
          '<h4><i class="ha-dot" style="background:' + DIM_COLORS.method + '"></i>Top 5 研究方法（点击筛选）</h4>' +
          '<div class="ha-chip-list">' +
            (res.methods.slice(0, 5).map((m) => '<button type="button" class="ha-dim-chip" data-sum-q="' + esc(m.queryTerm) + '">' + esc(m.term) + ' <b>' + m.count + '</b></button>').join("") || '<span class="note">暂无匹配</span>') +
          '</div>' +
        '</div>' +
        '<div class="ha-sum-block">' +
          '<h4><i class="ha-dot" style="background:#b45309"></i>高频「主题 × 方法」组合洞察</h4>' +
          '<ul class="ha-pair-list">' +
            (res.pairs.map((p) => '<li><span>' + esc(p.topic) + ' × ' + esc(p.method) + '</span><strong>' + p.count + ' 篇</strong></li>').join("") || '<li><span>当前范围暂无高频组合</span></li>') +
          '</ul>' +
        '</div>';

      sumEl.querySelectorAll("[data-sum-q]").forEach((btn) => {
        btn.addEventListener("click", () => applySearchFilter(btn.dataset.sumQ));
      });
    }

    function renderLineChart() {
      const svg = document.getElementById("ha-line-svg");
      const legEl = document.getElementById("ha-line-legend");
      if (!svg || !legEl) return;

      const W = 600, H = 290, padL = 54, padR = 18, padT = 18, padB = 34;
      const plotW = W - padL - padR, plotH = H - padT - padB;
      const activeThemes = themes.filter((t) => state.visibleLines.has(t.key));

      const series = activeThemes.map((t) => {
        const base21 = Math.max(Number((t.annual_counts || {})["2021"]) || Number((t.annual_counts || {})["2020"]) || 1, 1);
        const vals = years.map((y) => {
          const raw = Number((t.annual_counts || {})[String(y)] || 0);
          return state.lineMode === "index" ? Math.round((raw / base21) * 100) : raw;
        });
        return { theme: t, vals };
      });

      let maxVal = 1;
      series.forEach((s) => s.vals.forEach((v) => { if (v > maxVal) maxVal = v; }));
      const useSqrt = state.lineMode === "index" && maxVal > 1200;
      const yMap = (v) => {
        const ratio = useSqrt ? Math.sqrt(Math.max(v, 0)) / Math.sqrt(maxVal) : Math.max(v, 0) / maxVal;
        return padT + plotH * (1 - ratio);
      };
      const xMap = (idx) => padL + (plotW * idx) / Math.max(years.length - 1, 1);

      let html = "";
      const ticks = 4;
      for (let i = 0; i <= ticks; i++) {
        const frac = i / ticks;
        const val = useSqrt ? Math.round(Math.pow(frac * Math.sqrt(maxVal), 2)) : Math.round(frac * maxVal);
        const y = padT + plotH * (1 - frac);
        html += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 3" />';
        html += '<text x="' + (padL - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="10.5" fill="var(--muted)">' + (val >= 1000 ? (val / 1000).toFixed(1) + "k" : val) + '</text>';
      }
      years.forEach((yr, idx) => {
        const x = xMap(idx);
        html += '<text x="' + x.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="11" fill="var(--muted)">' + yr + '</text>';
      });

      series.forEach((s) => {
        const pts = s.vals.map((v, i) => xMap(i).toFixed(1) + "," + yMap(v).toFixed(1)).join(" ");
        html += '<polyline fill="none" stroke="' + s.theme.color + '" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round" points="' + pts + '" />';
        s.vals.forEach((v, i) => {
          html += '<circle cx="' + xMap(i).toFixed(1) + '" cy="' + yMap(v).toFixed(1) + '" r="3.2" fill="' + s.theme.color + '" stroke="var(--card, var(--bg))" stroke-width="1.2" />';
        });
      });

      const colW = plotW / Math.max(years.length - 1, 1);
      html += '<line id="ha-line-crosshair" x1="0" y1="' + padT + '" x2="0" y2="' + (padT + plotH) + '" stroke="var(--accent-teal)" stroke-width="1" stroke-dasharray="4 3" opacity="0" />';
      years.forEach((yr, idx) => {
        const x = xMap(idx);
        html += '<rect class="ha-year-hit" data-yr-idx="' + idx + '" x="' + Math.max(padL, x - colW / 2).toFixed(1) + '" y="' + padT + '" width="' + colW.toFixed(1) + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair" />';
      });

      svg.innerHTML = html;

      const ch = svg.querySelector("#ha-line-crosshair");
      svg.querySelectorAll(".ha-year-hit").forEach((rect) => {
        rect.addEventListener("mousemove", (evt) => {
          const idx = Number(rect.dataset.yrIdx);
          const yr = years[idx];
          if (ch) { ch.setAttribute("x1", xMap(idx)); ch.setAttribute("x2", xMap(idx)); ch.setAttribute("opacity", "0.85"); }
          const rows = series
            .map((s) => ({ name: s.theme.short, col: s.theme.color, raw: Number((s.theme.annual_counts || {})[String(yr)] || 0), idxVal: s.vals[idx] }))
            .sort((a, b) => b.idxVal - a.idxVal)
            .map((r) => '<div style="display:flex;justify-content:space-between;gap:10px;"><span><i style="display:inline-block;width:7px;height:7px;border-radius:50%;background:' + r.col + ';margin-right:5px;"></i>' + esc(r.name) + '</span><b>' + fmtNum(r.raw) + (state.lineMode === "index" ? " (" + r.idxVal + ")" : "") + '</b></div>')
            .join("");
          showTip(evt, "<strong>" + yr + " 年指标期刊发文" + (state.lineMode === "index" ? " (指数)" : "") + "</strong>" + rows);
        });
        rect.addEventListener("mouseleave", () => {
          if (ch) ch.setAttribute("opacity", "0");
          hideTip();
        });
      });

      legEl.innerHTML = themes.map((t) => {
        const on = state.visibleLines.has(t.key);
        return '<button type="button" class="ha-legend-pill' + (on ? "" : " is-dim") + '" data-line-key="' + esc(t.key) + '"><i class="ha-dot" style="background:' + t.color + '"></i>' + esc(t.short) + '</button>';
      }).join("");
      legEl.querySelectorAll("[data-line-key]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const k = btn.dataset.lineKey;
          if (state.visibleLines.has(k) && state.visibleLines.size > 1) state.visibleLines.delete(k);
          else state.visibleLines.add(k);
          renderLineChart();
        });
      });
    }

    function renderQuadrantChart() {
      const svg = document.getElementById("ha-quad-svg");
      if (!svg) return;
      const W = 600, H = 290, padL = 50, padR = 24, padT = 22, padB = 38;
      const plotW = W - padL - padR, plotH = H - padT - padB;

      const xs = themes.map((t) => symLog(t.growth_2yr_pct || 0));
      const ys = themes.map((t) => Number(t.mean_citations_recent || 0));
      const vols = themes.map((t) => Number(t.total_2019_2026 || 1));

      const minX = Math.min.apply(null, xs) - 0.18;
      const maxX = Math.max.apply(null, xs) + 0.25;
      const maxY = Math.max.apply(null, ys) * 1.16 + 2;
      const maxVol = Math.max.apply(null, vols);

      const xPos = (g) => padL + ((symLog(g) - minX) / Math.max(maxX - minX, 0.1)) * plotW;
      const yPos = (c) => padT + plotH * (1 - Math.sqrt(Math.max(c, 0)) / Math.sqrt(maxY));
      const rPos = (v) => 7 + Math.sqrt(v / Math.max(maxVol, 1)) * 15;

      const sortedG = themes.map((t) => t.growth_2yr_pct || 0).sort((a, b) => a - b);
      const medG = sortedG[Math.floor(sortedG.length / 2)] || 50;
      const sortedC = ys.slice().sort((a, b) => a - b);
      const medC = sortedC[Math.floor(sortedC.length / 2)] || 10;

      let html = "";
      const mx = xPos(medG), my = yPos(medC);
      html += '<rect x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="var(--surface)" rx="6" />';
      html += '<line x1="' + mx.toFixed(1) + '" y1="' + padT + '" x2="' + mx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-dasharray="4 4" />';
      html += '<line x1="' + padL + '" y1="' + my.toFixed(1) + '" x2="' + (padL + plotW) + '" y2="' + my.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="4 4" />';
      html += '<text x="' + (W - padR - 6) + '" y="' + (padT + 14) + '" text-anchor="end" font-size="10.5" fill="var(--muted)" font-weight="600">明星前沿（高增速 × 高被引）</text>';
      html += '<text x="' + (padL + 6) + '" y="' + (padT + 14) + '" text-anchor="start" font-size="10.5" fill="var(--muted)">成熟高影响力</text>';
      html += '<text x="' + (W - padR - 6) + '" y="' + (padT + plotH - 6) + '" text-anchor="end" font-size="10.5" fill="var(--muted)">快速扩容赛道</text>';
      html += '<text x="' + (padL + 6) + '" y="' + (padT + plotH - 6) + '" text-anchor="start" font-size="10.5" fill="var(--muted)">稳健基础领域</text>';

      [0, 5, 15, 30, 55].filter((v) => v <= maxY).forEach((cv) => {
        const yy = yPos(cv);
        html += '<text x="' + (padL - 8) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end" font-size="10.5" fill="var(--muted)">' + cv + '</text>';
      });
      [15, 50, 150, 1000].forEach((gv) => {
        const xx = xPos(gv);
        if (xx >= padL + 10 && xx <= W - padR - 10) {
          html += '<text x="' + xx.toFixed(1) + '" y="' + (H - 18) + '" text-anchor="middle" font-size="10.5" fill="var(--muted)">+' + gv + '%</text>';
        }
      });
      html += '<text x="' + (padL + plotW / 2) + '" y="' + (H - 3) + '" text-anchor="middle" font-size="11" fill="var(--muted)">近两年增速 2023→2025（对数刻度）</text>';
      html += '<text x="14" y="' + (padT + plotH / 2) + '" text-anchor="middle" font-size="11" fill="var(--muted)" transform="rotate(-90 14 ' + (padT + plotH / 2) + ')">篇均被引 (2023–2025)</text>';

      // Sort by Y descending so label collision solver nudges cleanly with zero overlap
      const items = themes.map((t) => ({
        t,
        cx: xPos(t.growth_2yr_pct || 0),
        cy: yPos(t.mean_citations_recent || 0),
        r: rPos(t.total_2019_2026 || 1),
        col: (t.lifecycle && t.lifecycle.color) || t.color,
      })).sort((a, b) => a.cy - b.cy);

      items.forEach((it) => {
        html += '<circle class="ha-quad-bubble" data-q-key="' + esc(it.t.key) + '" cx="' + it.cx.toFixed(1) + '" cy="' + it.cy.toFixed(1) + '" r="' + it.r.toFixed(1) + '" fill="' + it.col + '" fill-opacity="0.72" stroke="' + it.col + '" stroke-width="1.8" style="cursor:pointer" />';
      });

      const placedLabels = [];
      items.forEach((it) => {
        const lblW = it.t.short.length * 11;
        // Candidate positions around bubble: top, right, left, bottom, top-right, bottom-left
        const cands = [
          { x: it.cx, y: it.cy - it.r - 6, a: "middle" },
          { x: it.cx + it.r + 6, y: it.cy + 4, a: "start" },
          { x: it.cx - it.r - 6, y: it.cy + 4, a: "end" },
          { x: it.cx, y: it.cy + it.r + 13, a: "middle" },
          { x: it.cx + it.r + 8, y: it.cy - it.r - 2, a: "start" },
          { x: it.cx - it.r - 8, y: it.cy + it.r + 12, a: "end" },
        ];
        let best = cands[0];
        for (let ci = 0; ci < cands.length; ci++) {
          const c = cands[ci];
          const x1 = c.a === "middle" ? c.x - lblW / 2 : c.a === "start" ? c.x : c.x - lblW;
          const x2 = x1 + lblW;
          const y1 = c.y - 11, y2 = c.y + 3;
          if (x1 < padL + 2 || x2 > W - padR - 2 || y1 < padT + 14 || y2 > padT + plotH - 14) continue;
          const hit = placedLabels.some((p) => !(x2 + 4 < p.x1 || x1 - 4 > p.x2 || y2 + 2 < p.y1 || y1 - 2 > p.y2));
          if (!hit) { best = c; placedLabels.push({ x1, x2, y1, y2 }); break; }
        }
        html += '<text x="' + best.x.toFixed(1) + '" y="' + best.y.toFixed(1) + '" text-anchor="' + best.a + '" font-size="11" font-weight="600" fill="var(--ink)" style="pointer-events:none">' + esc(it.t.short) + '</text>';
      });

      svg.innerHTML = html;
      svg.querySelectorAll(".ha-quad-bubble").forEach((b) => {
        const t = themeByKey.get(b.dataset.qKey);
        if (!t) return;
        b.addEventListener("mousemove", (evt) => {
          showTip(evt,
            "<strong>" + esc(t.key) + "（" + esc(t.lifecycle.stage) + "）</strong>" +
            "2023→2025 增速：<b>+" + esc(t.growth_2yr_pct) + "%</b><br>" +
            "2023–2025 篇均被引：<b>" + esc(t.mean_citations_recent) + "</b> 次<br>" +
            "2019–2026 总发文：<b>" + fmtNum(t.total_2019_2026) + "</b> 篇<br>" +
            "63 刊本地语料命中：<b>" + fmtNum(t.corpus_counts.journal_63_matched) + "</b> 篇<br>" +
            "<small>点击气泡筛选下方对应论文</small>"
          );
        });
        b.addEventListener("mouseleave", hideTip);
        b.addEventListener("click", () => applyThemeFilter(t.key));
      });
    }

    function renderBurstPanel() {
      const tabsEl = document.getElementById("ha-burst-tabs");
      const metaEl = document.getElementById("ha-burst-meta");
      const listEl = document.getElementById("ha-burst-list");
      if (!tabsEl || !listEl) return;

      tabsEl.innerHTML = themes.map((t) =>
        '<button type="button" class="ha-seg-btn' + (t.key === state.burstTheme ? " is-active" : "") + '" data-b-key="' + esc(t.key) + '">' + esc(t.short) + '</button>'
      ).join("");
      tabsEl.querySelectorAll("[data-b-key]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.burstTheme = btn.dataset.bKey;
          renderBurstPanel();
        });
      });

      const th = themeByKey.get(state.burstTheme) || themes[0];
      if (!th) return;
      if (metaEl) {
        metaEl.textContent = "专题「" + th.key + "」· 生命周期：" + th.lifecycle.stage + " · 2024–2026 占比 " + th.recent_share_pct + "% · 点击任意突现词筛选论文：";
      }
      listEl.innerHTML = (th.burst_keywords || []).slice(0, 10).map((kw) =>
        '<button type="button" class="ha-burst-chip" data-bk-q="' + esc(kw.term) + '">' +
          '<span>' + esc(kw.term) + '</span>' +
          '<span class="ha-burst-badge">&times;' + esc(kw.burst_ratio) + '</span>' +
        '</button>'
      ).join("");
      listEl.querySelectorAll("[data-bk-q]").forEach((btn) => {
        btn.addEventListener("click", () => applySearchFilter(btn.dataset.bkQ));
      });
    }

    function renderCrossMatrix() {
      const wrap = document.getElementById("ha-matrix-wrap");
      if (!wrap) return;
      const mat = analytics.cross_matrix || {};
      let maxOff = 1;
      themes.forEach((a) => themes.forEach((b) => {
        if (a.key !== b.key) {
          const v = (mat[a.key] && mat[a.key][b.key]) || 0;
          if (v > maxOff) maxOff = v;
        }
      }));

      let html = '<table class="ha-matrix-table"><thead><tr><th class="ha-row-head">专题交叉共现</th>';
      themes.forEach((t, i) => { html += '<th title="' + esc(t.key) + '">T' + (i + 1) + "</th>"; });
      html += "</tr></thead><tbody>";

      themes.forEach((a, i) => {
        html += '<tr><th class="ha-row-head" title="' + esc(a.key) + '">T' + (i + 1) + " " + esc(a.short.slice(0, 6)) + "</th>";
        themes.forEach((b) => {
          const v = (mat[a.key] && mat[a.key][b.key]) || 0;
          if (a.key === b.key) {
            html += '<td style="background:var(--surface);color:var(--muted);" title="' + esc(a.key) + ' 命中总篇数">' + v + "</td>";
          } else {
            const alpha = v > 0 ? (0.12 + 0.65 * (v / maxOff)).toFixed(2) : 0;
            const bg = v > 0 ? "rgba(13, 122, 112, " + alpha + ")" : "transparent";
            const fg = v > maxOff * 0.55 ? "#fff" : "var(--ink)";
            html += '<td class="ha-matrix-cell" data-ca="' + esc(a.key) + '" data-cb="' + esc(b.key) + '" data-cv="' + v + '" style="background:' + bg + ";color:" + fg + ';">' + (v || "·") + "</td>";
          }
        });
        html += "</tr>";
      });
      html += "</tbody></table>";
      wrap.innerHTML = html;

      wrap.querySelectorAll(".ha-matrix-cell").forEach((cell) => {
        cell.addEventListener("mousemove", (evt) => {
          showTip(evt, "<strong>" + esc(cell.dataset.ca) + " × " + esc(cell.dataset.cb) + "</strong>63 刊与热点语料共现：<b>" + esc(cell.dataset.cv) + "</b> 篇<br><small>点击筛选该专题论文</small>");
        });
        cell.addEventListener("mouseleave", hideTip);
        cell.addEventListener("click", () => applyThemeFilter(cell.dataset.ca));
      });
    }

    const trackerList = document.getElementById("tracker-list");
    const trackerPag = document.getElementById("tracker-pagination");
    if (trackerList) {
      const feedBar = document.createElement("div");
      feedBar.className = "ha-feed-bar";
      feedBar.id = "ha-feed-bar";
      const apiBadge = apiCfg && apiCfg.configured
        ? '<span class="ha-api-pill" id="ha-api-status">本机 API 已就绪：' + esc(apiCfg.model) + '（' + apiCfg.keys.length + ' Key）</span>'
        : '<span class="ha-api-pill ha-api-pill--warn" id="ha-api-status">未检测到本机 API Key · <a href="tools.html#both">前往科研工作台配置 &rarr;</a></span>';

      feedBar.innerHTML =
        '<div class="ha-feed-tabs">' +
          '<button type="button" class="ha-seg-btn is-active" data-feed="hotspots">热点专题池 (' + hItems.length + ' 篇)</button>' +
          '<button type="button" class="ha-seg-btn" data-feed="j63">63 刊滚动语料命中 (' + screenedJ63.length + ' 篇)</button>' +
        '</div>' +
        '<div class="ha-trans-bar">' +
          apiBadge +
          '<button type="button" class="btn sm" id="ha-batch-trans-btn">批量翻译本页英文文献</button>' +
        '</div>';
      trackerList.parentNode.insertBefore(feedBar, trackerList);

      const j63Wrap = document.createElement("div");
      j63Wrap.id = "ha-j63-list";
      j63Wrap.className = "paper-list";
      j63Wrap.hidden = true;
      trackerList.parentNode.insertBefore(j63Wrap, trackerPag || trackerList.nextSibling);

      feedBar.querySelectorAll("[data-feed]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.feedSource = btn.dataset.feed;
          feedBar.querySelectorAll("[data-feed]").forEach((b) => b.classList.toggle("is-active", b === btn));
          if (state.feedSource === "hotspots") {
            trackerList.hidden = false;
            if (trackerPag) trackerPag.hidden = false;
            j63Wrap.hidden = true;
          } else {
            trackerList.hidden = true;
            if (trackerPag) trackerPag.hidden = true;
            j63Wrap.hidden = false;
            state.j63Page = 1;
            renderJ63List();
          }
        });
      });

      const batchBtn = document.getElementById("ha-batch-trans-btn");
      if (batchBtn) {
        batchBtn.addEventListener("click", async () => {
          const container = state.feedSource === "hotspots" ? trackerList : j63Wrap;
          const btns = Array.from(container.querySelectorAll("[data-ha-trans-btn]:not(.is-done)"));
          if (!btns.length) {
            batchBtn.textContent = "本页英文文献已全部翻译";
            setTimeout(() => { batchBtn.textContent = "批量翻译本页英文文献"; }, 2200);
            return;
          }
          if (!apiCfg || !apiCfg.configured) {
            apiCfg = await loadApiConfig();
            if (!apiCfg || !apiCfg.configured) {
              alert("尚未检测到本机保存的 API Key。请先打开「科研工作台 → 学术写作与润色」填写一次 API Key（支持 DeepSeek / OpenAI / Gemini / 盈算等），本页会自动复用。");
              return;
            }
          }
          batchBtn.disabled = true;
          const toRun = btns.slice(0, 8);
          for (let i = 0; i < toRun.length; i++) {
            batchBtn.textContent = "正在翻译 (" + (i + 1) + "/" + toRun.length + ")...";
            toRun[i].click();
            await new Promise((r) => setTimeout(r, 450));
          }
          batchBtn.disabled = false;
          batchBtn.textContent = "批量翻译本页英文文献";
        });
      }
    }

    function renderTransBoxHtml(tr) {
      return '<div class="ha-trans-box">' +
        (tr.title_zh ? '<div class="ha-trans-box__title">中文题名：' + esc(tr.title_zh) + '</div>' : '') +
        (tr.abstract_zh ? '<div class="ha-trans-box__abs">' + esc(tr.abstract_zh) + '</div>' : '') +
        '<div class="ha-trans-box__meta">译文已缓存于本机浏览器 · 模型：' + esc(tr.model || "API") + '</div>' +
      '</div>';
    }

    function enhanceCardsWithTranslation(container) {
      if (!container) return;
      container.querySelectorAll("article").forEach((card) => {
        if (card.dataset.haTransBound === "1") return;
        card.dataset.haTransBound = "1";
        const titleEl = card.querySelector("h3, .paper-title");
        const titleTxt = titleEl ? titleEl.textContent.trim() : "";
        if (!isEnglishText(titleTxt)) return;
        const absEl = card.querySelector(".abstract-box");
        const absTxt = absEl ? absEl.textContent.trim() : "";
        const cacheKey = titleTxt.toLowerCase().slice(0, 120);
        const actions = card.querySelector(".paper-actions, .card-actions");
        if (!actions) return;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn sm";
        btn.setAttribute("data-ha-trans-btn", "1");

        const existing = transCache[cacheKey];
        if (existing) {
          btn.textContent = "已翻译 (展开/隐藏)";
          btn.classList.add("is-done");
          const wrap = document.createElement("div");
          wrap.innerHTML = renderTransBoxHtml(existing);
          const box = wrap.firstElementChild;
          card.appendChild(box);
          btn.addEventListener("click", () => { box.hidden = !box.hidden; });
        } else {
          btn.textContent = "翻译标题与摘要";
          btn.addEventListener("click", async () => {
            const oldBox = card.querySelector(".ha-trans-box");
            if (oldBox) { oldBox.hidden = !oldBox.hidden; return; }
            if (!apiCfg || !apiCfg.configured) apiCfg = await loadApiConfig();
            if (!apiCfg || !apiCfg.configured) {
              alert("尚未配置本机 API Key，请先在「科研工作台」中保存一次 API Key，本页将自动复用。");
              return;
            }
            btn.disabled = true;
            btn.textContent = "翻译中...";
            try {
              const tr = await translatePaperViaApi(titleTxt, absTxt, apiCfg);
              transCache[cacheKey] = tr;
              saveTransCache(transCache);
              const wrap = document.createElement("div");
              wrap.innerHTML = renderTransBoxHtml(tr);
              card.appendChild(wrap.firstElementChild);
              btn.textContent = "已翻译 (展开/隐藏)";
              btn.classList.add("is-done");
            } catch (e) {
              btn.textContent = "翻译失败 (重试)";
              alert("翻译失败：" + e.message);
            } finally {
              btn.disabled = false;
            }
          });
        }
        actions.appendChild(btn);
      });
    }

    function renderJ63List() {
      const wrap = document.getElementById("ha-j63-list");
      if (!wrap) return;
      const searchEl = document.getElementById("tracker-search");
      const yearEl = document.getElementById("tracker-year");
      const q = (searchEl ? searchEl.value : "").trim().toLowerCase();
      const yr = yearEl ? yearEl.value : "ALL";

      const visible = screenedJ63.filter((p) => {
        if (isSavedLib(p)) return false;
        if (state.activeTheme !== "ALL" && !(p._matchedThemes || []).includes(state.activeTheme)) return false;
        if (yr !== "ALL" && String(p.year || "") !== String(yr)) return false;
        if (q) {
          const blob = [p.title, (p.authors || []).join(" "), p.journal, p.abstract, (p._matchedThemes || []).join(" ")].join(" ").toLowerCase();
          if (!blob.includes(q)) return false;
        }
        return true;
      });

      const PAGE_SZ = 20;
      const slice = visible.slice(0, state.j63Page * PAGE_SZ);
      if (!slice.length) {
        wrap.innerHTML = '<p class="note">当前筛选条件下 63 刊滚动语料暂无匹配论文。</p>';
        return;
      }

      wrap.innerHTML = slice.map((p, idx) => {
        const authors = Array.isArray(p.authors) ? p.authors.slice(0, 5).join(", ") + (p.authors.length > 5 ? " et al." : "") : "";
        const hasAbs = Boolean(p.abstract);
        return '<article class="paper-card">' +
          '<div class="paper-meta">' +
            '<span class="ha-j63-tag">' + esc(p.tier_label || "63 刊语料") + '</span>' +
            '<span class="ha-j63-tag">' + esc(p.journal_short || p.journal || "") + '</span>' +
            (p._matchedThemes || []).map((mt) => '<span class="chip">' + esc(mt) + '</span>').join("") +
            '<span class="muted">' + esc(p.date || p.year || "") + (p.cited_by_count ? " · 被引 " + p.cited_by_count : "") + '</span>' +
          '</div>' +
          '<h3 class="paper-title">' + (p.url ? '<a href="' + esc(safeUrl(p.url)) + '" target="_blank" rel="noopener">' + esc(p.title) + '</a>' : esc(p.title)) + '</h3>' +
          (authors ? '<p class="paper-authors">' + esc(authors) + '</p>' : '') +
          '<div class="paper-actions">' +
            (hasAbs ? '<button type="button" class="btn sm" data-j63-abs="' + idx + '">展开摘要</button>' : '') +
            '<button type="button" class="btn sm" data-j63-save="' + idx + '">收入资源库</button>' +
          '</div>' +
          (hasAbs ? '<div class="abstract-box" id="j63-abs-' + idx + '" hidden>' + esc(p.abstract) + '</div>' : '') +
        '</article>';
      }).join("") +
      (slice.length < visible.length
        ? '<div style="text-align:center;margin:14px 0;"><button type="button" class="btn sm" id="ha-j63-more">加载更多 63 刊匹配论文（已显示 ' + slice.length + ' / ' + visible.length + '）</button></div>'
        : '');

      wrap.querySelectorAll("[data-j63-abs]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const box = document.getElementById("j63-abs-" + btn.dataset.j63Abs);
          if (box) { box.hidden = !box.hidden; btn.textContent = box.hidden ? "展开摘要" : "收起摘要"; }
        });
      });
      wrap.querySelectorAll("[data-j63-save]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const p = slice[Number(btn.dataset.j63Save)];
          if (!p) return;
          addToSavedLib(p);
          renderJ63List();
        });
      });
      const moreBtn = document.getElementById("ha-j63-more");
      if (moreBtn) moreBtn.addEventListener("click", () => { state.j63Page += 1; renderJ63List(); });

      enhanceCardsWithTranslation(wrap);
    }

    if (trackerList) {
      const obs = new MutationObserver(() => enhanceCardsWithTranslation(trackerList));
      obs.observe(trackerList, { childList: true });
      enhanceCardsWithTranslation(trackerList);
    }

    const wcDims = document.getElementById("ha-wc-dims");
    if (wcDims) {
      wcDims.querySelectorAll("[data-dim]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.wcDim = btn.dataset.dim;
          wcDims.querySelectorAll("[data-dim]").forEach((b) => b.classList.toggle("is-active", b === btn));
          renderWordCloudAndSummary();
        });
      });
    }

    const wcInput = document.getElementById("ha-wc-custom-q");
    if (wcInput) {
      let timer = null;
      wcInput.addEventListener("input", () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          state.wcCustomQuery = wcInput.value || "";
          renderWordCloudAndSummary();
        }, 180);
      });
    }

    const lineModeBox = document.getElementById("ha-line-mode");
    if (lineModeBox) {
      lineModeBox.querySelectorAll("[data-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.lineMode = btn.dataset.mode;
          lineModeBox.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("is-active", b === btn));
          renderLineChart();
        });
      });
    }

    const pillsEl = document.getElementById("tracker-pills");
    if (pillsEl) {
      pillsEl.addEventListener("click", (evt) => {
        const b = evt.target.closest(".pill-btn");
        if (!b) return;
        state.activeTheme = b.dataset.key || "ALL";
        if (state.activeTheme !== "ALL") state.burstTheme = state.activeTheme;
        renderWordCloudAndSummary();
        renderBurstPanel();
        if (state.feedSource === "j63") { state.j63Page = 1; renderJ63List(); }
      });
    }
    const pageSearch = document.getElementById("tracker-search");
    if (pageSearch) pageSearch.addEventListener("input", () => { if (state.feedSource === "j63") { state.j63Page = 1; renderJ63List(); } });
    const pageYear = document.getElementById("tracker-year");
    if (pageYear) pageYear.addEventListener("change", () => { if (state.feedSource === "j63") { state.j63Page = 1; renderJ63List(); } });

    renderWordCloudAndSummary();
    renderLineChart();
    renderQuadrantChart();
    renderBurstPanel();
    renderCrossMatrix();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
