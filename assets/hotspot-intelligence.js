/* ==========================================================================
   Research Intelligence Workbench (tracker-hotspots.html)
   Callon Strategic Diagram | Burt Structural Hole Matrix | Burst Frontiers
   Research Gap & Academic Innovation Proposal Workbench
   ========================================================================== */
(function () {
  "use strict";

  const LS_LIB_KEY = "pfzhao_library_v1";
  const DIR_COLORS = {
    "交通": "#16324f",
    "物流": "#059669",
    "低空": "#2563eb",
    "停车": "#b45309",
    "电动汽车充电": "#0d7a70",
  };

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
    const v = Number(n);
    return Number.isFinite(v) ? v.toLocaleString("zh-CN") : "-";
  }

  function showToast(msg) {
    const el = document.getElementById("tracker-toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(el._hiTimer);
    el._hiTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  async function copyText(txt, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(txt);
      } else {
        const ta = document.createElement("textarea");
        ta.value = txt;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      showToast(okMsg || "已复制到剪贴板");
    } catch (_) {
      showToast("复制失败，请手动复制");
    }
  }

  function readLib() {
    try { return JSON.parse(localStorage.getItem(LS_LIB_KEY) || "[]"); } catch (_) { return []; }
  }
  function isGapSaved(gapId) {
    return readLib().some((x) => String(x.id || "") === "gap:" + gapId);
  }
  function saveGapToLib(gap) {
    const lib = readLib();
    const id = "gap:" + gap.id;
    if (lib.some((x) => String(x.id || "") === id)) return false;
    const refText = (gap.evidence_papers || [])
      .map((p) => p.title + " (" + p.journal + ", " + p.year + (p.doi ? ", DOI: " + p.doi : "") + ")")
      .join(" | ");
    lib.unshift({
      id: id,
      title: "[研究空白选题] " + gap.title,
      authors: ["热点追踪·空白推断引擎"],
      journal: gap.direction + " · " + gap.gap_type + " · " + gap.inference_method,
      year: 2026,
      date: new Date().toISOString().slice(0, 10),
      category: gap.direction,
      tier_label: "机会评分 " + gap.opportunity_score,
      abstract:
        "【量化证据】" + gap.quantitative_evidence +
        " 【可检验科学问题】" + gap.scientific_question +
        " 【建议方法路径】" + gap.methodology_path +
        (refText ? " 【实证文献】" + refText : ""),
      url: "https://pfzhao1991.github.io/tracker-hotspots.html#hi-gaps",
      saved_at: new Date().toISOString(),
      source_page: "tracker-hotspots-gaps",
    });
    try {
      localStorage.setItem(LS_LIB_KEY, JSON.stringify(lib));
    } catch (_) {}
    document.querySelectorAll("[data-lib-count]").forEach((el) => {
      el.textContent = String(lib.length);
    });
    return true;
  }

  function buildGapMarkdown(gap) {
    const lines = [
      "## " + gap.title,
      "",
      "- **研究方向**：" + gap.direction,
      "- **空白类型（Müller-Bloch / Miles 分类）**：" + gap.gap_type,
      "- **推断方法**：" + gap.inference_method,
      "- **综合机会评分**：" + gap.opportunity_score + " / 100" +
        (gap.score_breakdown
          ? "（突现动量 " + gap.score_breakdown.burst_momentum + " × 稀缺度 " + gap.score_breakdown.sparsity_index + " × 迁移先例 " + gap.score_breakdown.transfer_precedent + "）"
          : ""),
      "- **潜在适配顶刊**：" + (gap.target_journals || []).join(" / "),
      "",
      "### 1. 量化证据链（来自 63 刊真实语料）",
      gap.quantitative_evidence,
    ];
    if (gap.swanson_abc) {
      lines.push(
        "",
        "### 2. Swanson ABC 桥接路径",
        "- **A（目标问题）**：" + gap.swanson_abc.A,
        "- **B（桥接概念）**：" + gap.swanson_abc.B,
        "- **C（迁移方法）**：" + gap.swanson_abc.C + "（语料直接共现 A∩C = " + gap.swanson_abc.direct_ac_count + " 篇）"
      );
    }
    lines.push(
      "",
      "### 主流假设与问题化反设（Alvesson & Sandberg）",
      "- **现有主流假设**：" + gap.dominant_assumption,
      "- **局限与反设剖析**：" + gap.problematization_critique,
      "",
      "### 可检验科学问题（Research Question）",
      gap.scientific_question,
      "",
      "### 建议方法路径",
      gap.methodology_path,
      "",
      "### 实证参考文献（100% 真实 DOI）"
    );
    (gap.evidence_papers || []).forEach((p, idx) => {
      lines.push(
        (idx + 1) + ". [" + (p.role || "实证文献") + "] " + p.title +
        " — *" + p.journal + "* (" + p.year + ")" +
        (p.doi ? " https://doi.org/" + p.doi : "")
      );
    });
    return lines.join("\n");
  }

  function buildAiPrompt(gap) {
    const refs = (gap.evidence_papers || [])
      .map((p, i) => (i + 1) + ". " + p.title + " (" + p.journal + ", " + p.year + (p.doi ? ", DOI:" + p.doi : "") + ")")
      .join("\n");
    return [
      "你是一位交通运输工程与运筹管理顶刊（Transportation Research Part B/C/E, IEEE TITS）资深审稿人与博士生导师。",
      "请基于以下来自 63 本核心期刊真实语料推断出的研究空白，为我撰写一份可直接用于顶刊投稿立项或国自然申报的深度研究设计方案：",
      "",
      "【拟定选题】" + gap.title,
      "【研究方向】" + gap.direction + " | 【空白类型】" + gap.gap_type + " | 【推断方法】" + gap.inference_method,
      "【量化证据】" + gap.quantitative_evidence,
      "【主流假设批判】" + gap.dominant_assumption + " -> " + gap.problematization_critique,
      "【核心科学问题】" + gap.scientific_question,
      "【初步方法路径】" + gap.methodology_path,
      "【已有真实基准文献】\n" + refs,
      "",
      "请输出：1) 精准的数学建模/符号体系与核心假设；2) 相比现有文献的 3 条可证伪理论/方法创新点；3) 实验数据集、对比基线（Baselines）与消融实验设计；4) 审稿人最可能质疑的 3 个硬伤及预先应对策略。",
    ].join("\n");
  }

  let tipEl = null;
  function getTip() {
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.className = "hi-tooltip";
      document.body.appendChild(tipEl);
    }
    return tipEl;
  }
  function showTip(evt, html) {
    const t = getTip();
    t.innerHTML = html;
    t.classList.add("is-visible");
    const pad = 14;
    let x = evt.clientX + pad;
    let y = evt.clientY + pad;
    const rect = t.getBoundingClientRect();
    if (x + rect.width > window.innerWidth - 10) x = evt.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 10) y = evt.clientY - rect.height - pad;
    t.style.left = Math.max(8, x) + "px";
    t.style.top = Math.max(8, y) + "px";
  }
  function hideTip() {
    if (tipEl) tipEl.classList.remove("is-visible");
  }

  function renderSparklineSvg(series, color) {
    if (!series || series.length < 2) return "";
    const vals = series.map((s) => Number(s.count) || 0);
    const maxV = Math.max.apply(null, vals.concat([1]));
    const minV = Math.min.apply(null, vals);
    const span = Math.max(maxV - minV, 1);
    const w = 78, h = 24, p = 3;
    const pts = vals.map((v, i) => {
      const x = p + (i / (vals.length - 1)) * (w - 2 * p);
      const y = h - p - ((v - minV) / span) * (h - 2 * p);
      return x.toFixed(1) + "," + y.toFixed(1);
    });
    const last = pts[pts.length - 1].split(",");
    return (
      '<svg class="hi-spark" viewBox="0 0 ' + w + " " + h + '" aria-hidden="true">' +
      '<polyline fill="none" stroke="' + esc(color || "#0f6e6b") + '" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" points="' + pts.join(" ") + '"/>' +
      '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="2.4" fill="' + esc(color || "#0f6e6b") + '"/>' +
      "</svg>"
    );
  }

  async function init() {
    const root = document.getElementById("hotspot-intelligence-root");
    if (!root) return;

    let data;
    try {
      const res = await fetch("data/hotspots-analytics.json?v=20261228f");
      if (!res.ok) throw new Error("HTTP " + res.status);
      data = await res.json();
    } catch (err) {
      root.innerHTML = '<p class="note">高级热点智能分析数据加载失败：' + esc(err.message) + "</p>";
      return;
    }

    const kpis = data.intelligence_kpis || {};
    const callon = data.callon_strategic_diagram || { clusters: [] };
    const burst = data.burst_frontiers || { global_themes: [], corpus_methods: [] };
    const shMatrix = data.structural_hole_matrix || { directions: [], methods: [], cells: [], top_holes: [] };
    const gaps = data.research_gaps || [];
    const methFw = data.methodology_framework || [];

    const state = {
      direction: "ALL",
      callonColorMode: "direction", // "direction" | "burst"
      selectedClusterId: (callon.clusters[0] && callon.clusters[0].id) || "",
      selectedCellKey: shMatrix.top_holes[0]
        ? shMatrix.top_holes[0].direction + "::" + shMatrix.top_holes[0].method
        : (shMatrix.cells[0] ? shMatrix.cells[0].direction + "::" + shMatrix.cells[0].method : ""),
      gapType: "ALL",
      gapMethod: "ALL",
      gapSort: "score",
    };

    const dirSummaryByKey = new Map((shMatrix.directions || []).map((d) => [d.key, d]));

    root.innerHTML =
      '<nav class="hi-jump-nav" aria-label="本页分析模块快速导航">' +
        '<span class="hi-jump-nav__label">研究智能工作台</span>' +
        '<a class="hi-jump-link" href="#hi-callon">① Callon 战略坐标</a>' +
        '<a class="hi-jump-link" href="#hi-holes">② 结构洞矩阵</a>' +
        '<a class="hi-jump-link" href="#hi-burst">③ Burst 突现前沿</a>' +
        '<a class="hi-jump-link" href="#hi-gaps">④ 研究空白与选题工作台</a>' +
        '<a class="hi-jump-link" href="#hotspot-analytics-root">⑤ 三维词云与年度趋势</a>' +
        '<a class="hi-jump-link" href="#tracker-list">⑥ 63 刊论文列表</a>' +
      '</nav>' +

      '<section class="hi-kpi-ribbon" aria-label="核心文献计量与空白推断指标">' +
        '<div class="hi-kpi"><span class="hi-kpi__label">追踪核心期刊</span><div class="hi-kpi__value">' + fmtNum(kpis.journals_tracked || 63) + ' 刊</div><div class="hi-kpi__sub">中科院一区 / UTD24 / 科协 T1·T2 / 中文顶刊</div></div>' +
        '<div class="hi-kpi hi-kpi--teal"><span class="hi-kpi__label">实测去重语料</span><div class="hi-kpi__value">' + fmtNum(kpis.corpus_papers_analyzed || 891) + ' 篇</div><div class="hi-kpi__sub">全球计量跨度 ' + esc(kpis.year_span || "2019–2026") + ' · 100% 真实 DOI</div></div>' +
        '<div class="hi-kpi"><span class="hi-kpi__label">Callon 主题簇 / 突现前沿</span><div class="hi-kpi__value">' + fmtNum(kpis.callon_clusters_count || 18) + ' / ' + fmtNum(kpis.burst_frontiers_count || 15) + '</div><div class="hi-kpi__sub">Q1 驱动 ' + ((callon.quadrant_counts || {}).Q1 || 0) + ' · Q2 细分 ' + ((callon.quadrant_counts || {}).Q2 || 0) + ' · Q3 新兴 ' + ((callon.quadrant_counts || {}).Q3_emerging || 0) + '</div></div>' +
        '<div class="hi-kpi hi-kpi--gold"><span class="hi-kpi__label">高潜力结构洞（方向×方法）</span><div class="hi-kpi__value">' + fmtNum(kpis.structural_holes_count || 0) + ' 处</div><div class="hi-kpi__sub">5 大方向 × 9 类前沿方法观测/期望赤字识别</div></div>' +
        '<div class="hi-kpi hi-kpi--red"><span class="hi-kpi__label">可检验研究空白与选题</span><div class="hi-kpi__value">' + fmtNum(kpis.research_gaps_count || gaps.length) + ' 项</div><div class="hi-kpi__sub">覆盖 Müller-Bloch 5 类空白 + Swanson ABC 桥接</div></div>' +
      '</section>' +

      '<details class="hi-method-drawer">' +
        '<summary><span>方法论说明与量化公式（Callon 战略坐标 · Burst 突现度 · Burt 结构洞 · Swanson ABC · 问题化范式）</span><span class="hi-method-drawer__hint">展开 / 收起算法透明度 &#9662;</span></summary>' +
        '<div class="hi-method-grid">' +
          methFw.map((m) =>
            '<article class="hi-method-card">' +
              '<h4>' + esc(m.name) + '</h4>' +
              '<div class="hi-method-card__cite">' + esc(m.citation) + '</div>' +
              '<div class="hi-method-card__formula">' + esc(m.formula) + '</div>' +
              '<p>' + esc(m.role) + '</p>' +
            '</article>'
          ).join("") +
        '</div>' +
      '</details>' +

      '<div class="hi-dir-bar" id="hi-dir-bar" role="region" aria-label="按 5 大正式研究方向全局联动筛选">' +
        '<div class="hi-dir-pills" id="hi-dir-pills"></div>' +
        '<div class="hi-dir-meta" id="hi-dir-meta"></div>' +
      '</div>' +

      /* 1. Callon Strategic Diagram */
      '<section class="hi-panel" id="hi-callon" aria-label="Callon 战略坐标图">' +
        '<div class="hi-panel__head">' +
          '<div>' +
            '<p class="hi-panel__kicker">MODULE 01 · CALLON STRATEGIC DIAGRAM (1991)</p>' +
            '<h2 class="hi-panel__title">Callon 战略坐标图（共词中心度 × 内部密度）</h2>' +
            '<p class="hi-panel__sub">基于 891 篇去重语料精确计算共词等价指数 e<sub>ij</sub> = c<sub>ij</sub>²/(c<sub>i</sub>·c<sub>j</sub>)。横轴反映主题对全网的辐射枢纽性（中心度），纵轴反映主题内部概念与方法成熟度（密度）；点击任意气泡查看该簇代表性真实文献。</p>' +
          '</div>' +
          '<div class="hi-seg-group" id="hi-callon-color-mode">' +
            '<button type="button" class="hi-seg is-active" data-mode="direction">按 5 大方向着色</button>' +
            '<button type="button" class="hi-seg" data-mode="burst">按突现强度着色</button>' +
          '</div>' +
        '</div>' +
        '<div class="hi-callon-grid">' +
          '<div class="hi-callon-stage">' +
            '<svg class="hi-callon-svg" id="hi-callon-svg" viewBox="0 0 640 390" role="img" aria-label="Callon 战略坐标四象限气泡图"></svg>' +
            '<div class="hi-callon-legend" id="hi-callon-legend"></div>' +
          '</div>' +
          '<aside class="hi-inspector" id="hi-callon-inspector" aria-live="polite"></aside>' +
        '</div>' +
      '</section>' +

      /* 2. Direction x Method Structural Hole Matrix */
      '<section class="hi-panel" id="hi-holes" aria-label="方向与方法结构洞热力矩阵">' +
        '<div class="hi-panel__head">' +
          '<div>' +
            '<p class="hi-panel__kicker">MODULE 02 · BURT STRUCTURAL HOLE MATRIX</p>' +
            '<h2 class="hi-panel__title">5 大研究方向 × 9 类前沿方法结构洞热力矩阵</h2>' +
            '<p class="hi-panel__sub">单元格主数字为 63 刊语料实测观测篇数（下行为独立性期望篇数）。<strong style="color:var(--accent-gold);">金色虚线框（HOLE）</strong>标记高潜力方法迁移结构洞：该方法在邻近方向已成熟或高爆发，但在目标方向几乎空白。点击任意格查看基准文献或邻近方向迁移先例。</p>' +
          '</div>' +
        '</div>' +
        '<div class="hi-matrix-scroll" id="hi-hm-wrap"></div>' +
        '<div class="hi-hm-diag" id="hi-hm-diag" aria-live="polite"></div>' +
      '</section>' +

      /* 3. Burst Frontiers & Method Momentum */
      '<section class="hi-panel" id="hi-burst" aria-label="突现前沿与方法动量榜">' +
        '<div class="hi-panel__head">' +
          '<div>' +
            '<p class="hi-panel__kicker">MODULE 03 · BURST DETECTION &amp; MOMENTUM</p>' +
            '<h2 class="hi-panel__title">Burst 突现前沿榜与前沿方法渗透动量</h2>' +
            '<p class="hi-panel__sub">左侧基于 2019–2026 Crossref 全球逐年曲线计算 Kleinberg 启发式加速 Z-Score 与微趋势线；右侧统计 9 类前沿方法在 63 刊语料中的 2026 新颖度、突现倍数与跨方向渗透广度。</p>' +
          '</div>' +
        '</div>' +
        '<div class="hi-burst-grid">' +
          '<div class="hi-subcard"><h3>全球 2019–2026 专题突现动量（Burst Z-Score）</h3><div id="hi-burst-global"></div></div>' +
          '<div class="hi-subcard"><h3>63 刊前沿方法动量与 5 方向渗透度</h3><div id="hi-burst-methods"></div></div>' +
        '</div>' +
      '</section>' +

      /* 4. Research Gap & Innovation Proposal Workbench */
      '<section class="hi-panel" id="hi-gaps" aria-label="研究空白与学术创新选题工作台">' +
        '<div class="hi-panel__head">' +
          '<div>' +
            '<p class="hi-panel__kicker">MODULE 04 · RESEARCH GAP &amp; INNOVATION WORKBENCH</p>' +
            '<h2 class="hi-panel__title">数据驱动的研究空白推断与可检验创新选题工作台</h2>' +
            '<p class="hi-panel__sub">综合 Müller-Bloch 空白分类、Swanson ABC 桥接与 Alvesson &amp; Sandberg 问题化反设，为 5 大研究方向自动凝练高价值、可检验的顶刊选题方案。每条空白均附真实语料量化证据与可点击 DOI 参考文献，支持一键复制 Markdown 简报或收藏至「我的资源库」（同步至 GitHub 私有云）。</p>' +
          '</div>' +
        '</div>' +
        '<div class="hi-gap-controls">' +
          '<div class="hi-gap-selects">' +
            '<select id="hi-gap-type" aria-label="按空白类型筛选">' +
              '<option value="ALL">全部空白类型（Müller-Bloch）</option>' +
              '<option value="方法迁移空白">方法迁移空白</option>' +
              '<option value="跨方向融合空白">跨方向融合空白</option>' +
              '<option value="理论机制空白">理论机制空白</option>' +
              '<option value="实证与场景空白">实证与场景空白</option>' +
              '<option value="证据与边界冲突空白">证据与边界冲突空白</option>' +
            '</select>' +
            '<select id="hi-gap-method" aria-label="按推断方法筛选">' +
              '<option value="ALL">全部推断方法</option>' +
              '<option value="Swanson ABC桥接">Swanson ABC桥接</option>' +
              '<option value="结构洞矩阵">结构洞矩阵</option>' +
              '<option value="Callon象限迁移">Callon象限迁移</option>' +
              '<option value="问题化反设">问题化反设</option>' +
            '</select>' +
            '<select id="hi-gap-sort" aria-label="排序方式">' +
              '<option value="score">按机会评分降序（默认）</option>' +
              '<option value="direction">按研究方向分组</option>' +
            '</select>' +
          '</div>' +
          '<span class="hi-gap-count" id="hi-gap-count"></span>' +
        '</div>' +
        '<div class="hi-gap-list" id="hi-gap-list"></div>' +
      '</section>';

    /* ---------------- Render Direction Bar ---------------- */
    function renderDirBar() {
      const pillsEl = document.getElementById("hi-dir-pills");
      const metaEl = document.getElementById("hi-dir-meta");
      const dirs = [{ key: "ALL", short: "全部 5 方向", paper_count: kpis.corpus_papers_analyzed || 891 }].concat(
        shMatrix.directions || []
      );
      pillsEl.innerHTML = dirs.map((d) =>
        '<button type="button" class="hi-dir-btn' + (state.direction === d.key ? " is-active" : "") + '" data-dir="' + esc(d.key) + '">' +
          '<span>' + esc(d.short || d.key) + '</span>' +
          '<span class="hi-dir-btn__cnt">' + fmtNum(d.paper_count) + '</span>' +
        '</button>'
      ).join("");

      if (state.direction === "ALL") {
        metaEl.textContent = "全局联动：点击任一方向，同步高亮 Callon 坐标、结构洞行并筛选对应研究空白";
      } else {
        const info = dirSummaryByKey.get(state.direction);
        metaEl.textContent = info
          ? info.label + " · 香农方法多样性 H' = " + info.shannon_diversity + " · 检出结构洞 " + info.hole_count + " 处"
          : "";
      }

      pillsEl.querySelectorAll(".hi-dir-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.direction = btn.getAttribute("data-dir") || "ALL";
          // Auto-select a cluster in that direction for the inspector
          if (state.direction !== "ALL") {
            const firstCl = (callon.clusters || []).find((c) => c.direction === state.direction);
            if (firstCl) state.selectedClusterId = firstCl.id;
            const firstHole = (shMatrix.top_holes || []).find((h) => h.direction === state.direction)
              || (shMatrix.cells || []).find((c) => c.direction === state.direction);
            if (firstHole) state.selectedCellKey = firstHole.direction + "::" + firstHole.method;
          }
          renderAll();
        });
      });
    }

    /* ---------------- Render Callon Strategic Diagram ---------------- */
    function renderCallon() {
      const svg = document.getElementById("hi-callon-svg");
      const legEl = document.getElementById("hi-callon-legend");
      const clusters = callon.clusters || [];
      if (!clusters.length) return;

      const W = 640, H = 390;
      const pad = { l: 54, r: 26, t: 28, b: 44 };
      const plotW = W - pad.l - pad.r;
      const plotH = H - pad.t - pad.b;

      // Use log1p scale so high-density niche clusters (e.g. D=49.6) don't squash others
      const xVals = clusters.map((c) => Math.log1p(c.centrality));
      const yVals = clusters.map((c) => Math.log1p(c.density));
      const minX = Math.max(0, Math.min.apply(null, xVals) - 0.15);
      const maxX = Math.max.apply(null, xVals) + 0.18;
      const minY = Math.max(0, Math.min.apply(null, yVals) - 0.15);
      const maxY = Math.max.apply(null, yVals) + 0.22;

      const mapX = (v) => pad.l + ((Math.log1p(v) - minX) / Math.max(maxX - minX, 0.1)) * plotW;
      const mapY = (v) => pad.t + plotH - ((Math.log1p(v) - minY) / Math.max(maxY - minY, 0.1)) * plotH;

      const mx = mapX(callon.median_centrality || 0);
      const my = mapY(callon.median_density || 0);

      function burstColor(score) {
        if (score >= 88) return "#c62828";
        if (score >= 80) return "#b8862d";
        return "#0f6e6b";
      }

      let out = "";
      // Subtle 4-quadrant tint fills
      out += '<rect x="' + mx + '" y="' + pad.t + '" width="' + (pad.l + plotW - mx) + '" height="' + (my - pad.t) + '" fill="rgba(15,110,107,0.06)"/>';
      out += '<rect x="' + pad.l + '" y="' + pad.t + '" width="' + (mx - pad.l) + '" height="' + (my - pad.t) + '" fill="rgba(37,99,235,0.05)"/>';
      out += '<rect x="' + pad.l + '" y="' + my + '" width="' + (mx - pad.l) + '" height="' + (pad.t + plotH - my) + '" fill="rgba(184,134,45,0.05)"/>';
      out += '<rect x="' + mx + '" y="' + my + '" width="' + (pad.l + plotW - mx) + '" height="' + (pad.t + plotH - my) + '" fill="rgba(22,50,79,0.04)"/>';

      // Frame border
      out += '<rect x="' + pad.l + '" y="' + pad.t + '" width="' + plotW + '" height="' + plotH + '" fill="none" stroke="var(--border)" stroke-width="1"/>';

      // Median crosshairs
      out += '<line x1="' + mx.toFixed(1) + '" y1="' + pad.t + '" x2="' + mx.toFixed(1) + '" y2="' + (pad.t + plotH) + '" stroke="var(--muted-light)" stroke-dasharray="4 4" stroke-width="1.2"/>';
      out += '<line x1="' + pad.l + '" y1="' + my.toFixed(1) + '" x2="' + (pad.l + plotW) + '" y2="' + my.toFixed(1) + '" stroke="var(--muted-light)" stroke-dasharray="4 4" stroke-width="1.2"/>';

      // Quadrant corner captions
      out += '<text x="' + (pad.l + plotW - 8) + '" y="' + (pad.t + 16) + '" text-anchor="end" font-size="11" font-weight="700" fill="var(--accent-teal)">Q1 核心驱动 (Motor)</text>';
      out += '<text x="' + (pad.l + 8) + '" y="' + (pad.t + 16) + '" text-anchor="start" font-size="11" font-weight="700" fill="var(--accent)">Q2 专业细分 (Niche)</text>';
      out += '<text x="' + (pad.l + 8) + '" y="' + (pad.t + plotH - 8) + '" text-anchor="start" font-size="11" font-weight="700" fill="var(--accent-gold)">Q3 新兴前沿 / 边缘</text>';
      out += '<text x="' + (pad.l + plotW - 8) + '" y="' + (pad.t + plotH - 8) + '" text-anchor="end" font-size="11" font-weight="700" fill="var(--muted)">Q4 基础横断 (Basic)</text>';

      // Axis labels
      out += '<text x="' + (pad.l + plotW / 2) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--ink-secondary)">Callon 中心度 Centrality（外部网络桥接强度，对数刻度）→</text>';
      out += '<text x="16" y="' + (pad.t + plotH / 2) + '" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--ink-secondary)" transform="rotate(-90 16 ' + (pad.t + plotH / 2) + ')">Callon 密度 Density（内部凝聚度，对数刻度）→</text>';

      // Bubbles with greedy label collision avoidance
      const placedLabels = [];
      clusters.forEach((c) => {
        const cx = mapX(c.centrality);
        const cy = mapY(c.density);
        const r = Math.max(8, Math.min(23, 5.5 + Math.sqrt(c.paper_count) * 1.5));
        const fill = state.callonColorMode === "burst"
          ? burstColor(c.burst_score)
          : (DIR_COLORS[c.direction] || "#16324f");
        const isDim = state.direction !== "ALL" && c.direction !== state.direction;
        const isSel = c.id === state.selectedClusterId;
        const shortLabel = c.name.length > 7 ? c.name.slice(0, 6) + "…" : c.name;
        const estW = shortLabel.length * 10.5;

        const candidates = [
          { x: cx, y: cy - r - 4 },
          { x: cx, y: cy + r + 12 },
          { x: cx, y: cy - r - 17 },
          { x: cx, y: cy + r + 24 },
          { x: Math.min(pad.l + plotW - estW / 2, cx + r + estW / 2 + 4), y: cy + 3 },
        ];
        let chosen = candidates[0];
        for (const cand of candidates) {
          const lx = Math.max(pad.l + estW / 2 + 2, Math.min(pad.l + plotW - estW / 2 - 2, cand.x));
          const ly = Math.max(pad.t + 12, Math.min(pad.t + plotH - 4, cand.y));
          const hit = placedLabels.some((p) => Math.abs(p.x - lx) < (p.w + estW) * 0.48 && Math.abs(p.y - ly) < 13);
          if (!hit) { chosen = { x: lx, y: ly }; break; }
        }
        placedLabels.push({ x: chosen.x, y: chosen.y, w: estW });

        out +=
          '<g class="hi-callon-bubble' + (isDim ? " is-dim" : "") + (isSel ? " is-selected" : "") + '" data-cid="' + esc(c.id) + '" tabindex="0" role="button" aria-label="' + esc(c.name) + '">' +
            '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + fill + '" fill-opacity="0.78" stroke="var(--card)" stroke-width="1.6"/>' +
            '<text x="' + chosen.x.toFixed(1) + '" y="' + chosen.y.toFixed(1) + '" text-anchor="middle" font-size="10.2" font-weight="600" fill="var(--ink)" paint-order="stroke" stroke="var(--surface)" stroke-width="3">' + esc(shortLabel) + '</text>' +
          '</g>';
      });

      svg.innerHTML = out;

      // Bind hover + click
      const clusterById = new Map(clusters.map((c) => [c.id, c]));
      svg.querySelectorAll(".hi-callon-bubble").forEach((g) => {
        const c = clusterById.get(g.getAttribute("data-cid"));
        if (!c) return;
        g.addEventListener("mousemove", (evt) => {
          showTip(
            evt,
            "<strong>" + esc(c.name) + "</strong> (" + esc(c.direction) + ")<br>" +
            "象限：" + esc(c.quadrant_label) + "<br>" +
            "中心度 C = " + c.centrality + " · 密度 D = " + c.density + "<br>" +
            "语料篇数：" + c.paper_count + " 篇 · 突现分：" + c.burst_score
          );
        });
        g.addEventListener("mouseleave", hideTip);
        g.addEventListener("click", () => {
          state.selectedClusterId = c.id;
          renderCallon();
          renderCallonInspector();
        });
        g.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            state.selectedClusterId = c.id;
            renderCallon();
            renderCallonInspector();
          }
        });
      });

      // Legend
      if (state.callonColorMode === "direction") {
        legEl.innerHTML =
          '<div class="hi-legend-items">' +
            Object.keys(DIR_COLORS).map((dk) =>
              '<span class="hi-dot-leg"><i style="background:' + DIR_COLORS[dk] + '"></i>' + esc(dk) + '</span>'
            ).join("") +
          '</div><span>气泡面积 = 文献体量 · 虚线为中位数 (C=' + callon.median_centrality + ', D=' + callon.median_density + ')</span>';
      } else {
        legEl.innerHTML =
          '<div class="hi-legend-items">' +
            '<span class="hi-dot-leg"><i style="background:#c62828"></i>极高突现 (≥88)</span>' +
            '<span class="hi-dot-leg"><i style="background:#b8862d"></i>高突现 (80–87)</span>' +
            '<span class="hi-dot-leg"><i style="background:#0f6e6b"></i>稳步演化 (&lt;80)</span>' +
          '</div><span>点击任意气泡查看右侧代表性真实论文</span>';
      }
    }

    function renderCallonInspector() {
      const el = document.getElementById("hi-callon-inspector");
      const c = (callon.clusters || []).find((x) => x.id === state.selectedClusterId) || (callon.clusters || [])[0];
      if (!c) { el.innerHTML = ""; return; }
      const reps = c.representative_papers || [];
      el.innerHTML =
        '<span class="hi-inspector__badge">' + esc(c.quadrant_label) + ' · ' + esc(c.direction) + '</span>' +
        '<h3>' + esc(c.name) + '</h3>' +
        '<div class="hi-inspector__metrics">' +
          '<div class="hi-mini-stat"><span>Callon 中心度 C</span><strong>' + c.centrality + '</strong></div>' +
          '<div class="hi-mini-stat"><span>Callon 密度 D</span><strong>' + c.density + '</strong></div>' +
          '<div class="hi-mini-stat"><span>63 刊语料篇数</span><strong>' + c.paper_count + ' 篇</strong></div>' +
          '<div class="hi-mini-stat"><span>突现指数 / 2026占比</span><strong>' + c.burst_score + ' / ' + c.share_2026_pct + '%</strong></div>' +
        '</div>' +
        '<p class="hi-inspector__desc">' + esc(c.quadrant_desc) + '</p>' +
        '<div style="font-size:12px;font-weight:700;color:var(--ink);">代表性真实文献（' + reps.length + ' 篇）</div>' +
        '<ul class="hi-rep-list">' +
          reps.map((p) =>
            '<li class="hi-rep-item">' +
              '<a href="' + esc(safeUrl(p.url || (p.doi ? "https://doi.org/" + p.doi : ""))) + '" target="_blank" rel="noopener">' + esc(p.title) + '</a>' +
              '<div class="hi-rep-meta">' + esc(p.journal) + ' · ' + esc(p.year) + (p.cited_by_count ? " · 被引 " + p.cited_by_count : "") + (p.doi ? " · DOI" : "") + '</div>' +
            '</li>'
          ).join("") +
        '</ul>';
    }

    /* ---------------- Render Structural Hole Heatmap ---------------- */
    function renderHeatmap() {
      const wrap = document.getElementById("hi-hm-wrap");
      const dirs = shMatrix.directions || [];
      const meths = shMatrix.methods || [];
      const cells = shMatrix.cells || [];
      const cellByKey = new Map(cells.map((c) => [c.direction + "::" + c.method, c]));
      const maxObs = Math.max.apply(null, cells.map((c) => c.observed).concat([1]));

      function cellBg(obs, isHole) {
        if (obs === 0) return isHole ? "rgba(184, 134, 45, 0.11)" : "var(--surface)";
        const alpha = 0.12 + 0.62 * Math.pow(obs / maxObs, 0.55);
        return "rgba(15, 110, 107, " + alpha.toFixed(2) + ")";
      }

      let html = '<table class="hi-hm-table"><thead><tr><th class="hi-hm-rowhead">研究方向 \ 前沿方法</th>';
      meths.forEach((m) => {
        html += '<th>' + esc(m.short) + '<span class="hi-hm-dir-sub">总 ' + m.total + ' 篇</span></th>';
      });
      html += '</tr></thead><tbody>';

      dirs.forEach((d) => {
        const isRowDim = state.direction !== "ALL" && d.key !== state.direction;
        html += '<tr><th class="hi-hm-rowhead">' + esc(d.short) + '<span class="hi-hm-dir-sub">' + d.paper_count + ' 篇 · H&#39;=' + d.shannon_diversity + '</span></th>';
        meths.forEach((m) => {
          const ck = d.key + "::" + m.key;
          const cell = cellByKey.get(ck);
          if (!cell) { html += "<td>-</td>"; return; }
          const bg = cellBg(cell.observed, cell.is_structural_hole);
          const isSel = state.selectedCellKey === ck;
          const darkText = cell.observed / maxObs > 0.45 ? "color:#ffffff;" : "color:var(--ink);";
          html +=
            '<td class="hi-hm-cell' + (cell.is_structural_hole ? " is-hole" : "") + (isSel ? " is-selected" : "") + (isRowDim ? " is-dim" : "") + '" ' +
            'style="background:' + bg + ';' + darkText + '" data-ck="' + esc(ck) + '" tabindex="0" role="button">' +
              (cell.is_structural_hole ? '<span class="hi-hm-hole-dot">HOLE</span>' : "") +
              '<span class="hi-hm-val">' + cell.observed + '</span>' +
              '<span class="hi-hm-exp">期 ' + cell.expected + '</span>' +
            '</td>';
        });
        html += '</tr>';
      });
      html += '</tbody></table>';
      wrap.innerHTML = html;

      wrap.querySelectorAll(".hi-hm-cell").forEach((td) => {
        const ck = td.getAttribute("data-ck");
        const cell = cellByKey.get(ck);
        if (!cell) return;
        td.addEventListener("click", () => {
          state.selectedCellKey = ck;
          renderHeatmap();
          renderHeatmapDiag();
        });
        td.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            state.selectedCellKey = ck;
            renderHeatmap();
            renderHeatmapDiag();
          }
        });
      });
    }

    function renderHeatmapDiag() {
      const el = document.getElementById("hi-hm-diag");
      const cell = (shMatrix.cells || []).find((c) => c.direction + "::" + c.method === state.selectedCellKey)
        || (shMatrix.top_holes || [])[0];
      if (!cell) { el.innerHTML = ""; return; }

      const papers = (cell.benchmark_papers && cell.benchmark_papers.length)
        ? cell.benchmark_papers
        : (cell.donor_papers || []);
      const listTitle = (cell.benchmark_papers && cell.benchmark_papers.length)
        ? "同方向已有真实基准文献（" + cell.benchmark_papers.length + " 篇）"
        : "目标方向为空白 · 邻近方向方法迁移先例（" + (cell.donor_papers || []).length + " 篇）";

      el.innerHTML =
        '<div>' +
          '<h4>' + esc(cell.direction) + ' × ' + esc(cell.method) +
            (cell.is_structural_hole ? ' <span class="hi-tag hi-tag--method">高潜力结构洞 · 评分 ' + cell.burt_hole_score + '</span>' : ' <span class="hi-tag">已渗透组合</span>') +
          '</h4>' +
          '<p>' + esc(cell.hole_reason || ("该组合在 63 刊语料中已有 " + cell.observed + " 篇文献（独立性期望 " + cell.expected + " 篇，Lift = " + cell.lift + "），属于成熟或稳步推进方向。")) + '</p>' +
          '<div class="hi-inspector__metrics">' +
            '<div class="hi-mini-stat"><span>观测 / 期望篇数</span><strong>' + cell.observed + ' / ' + cell.expected + '</strong></div>' +
            '<div class="hi-mini-stat"><span>Lift 渗透比 / 结构洞分</span><strong>' + cell.lift + ' / ' + cell.burt_hole_score + '</strong></div>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div style="font-size:12px;font-weight:700;color:var(--ink);margin-bottom:7px;">' + esc(listTitle) + '</div>' +
          '<ul class="hi-rep-list">' +
            papers.map((p) =>
              '<li class="hi-rep-item">' +
                '<a href="' + esc(safeUrl(p.url || (p.doi ? "https://doi.org/" + p.doi : ""))) + '" target="_blank" rel="noopener">' + esc(p.title) + '</a>' +
                '<div class="hi-rep-meta">' + esc(p.journal) + ' · ' + esc(p.year) + (p.role ? " · " + esc(p.role) : "") + '</div>' +
              '</li>'
            ).join("") +
          '</ul>' +
        '</div>';
    }

    /* ---------------- Render Burst Frontiers ---------------- */
    function renderBurst() {
      const gEl = document.getElementById("hi-burst-global");
      const mEl = document.getElementById("hi-burst-methods");

      gEl.innerHTML = (burst.global_themes || []).map((t) =>
        '<div class="hi-burst-row">' +
          '<div class="hi-burst-name"><span>' + esc(t.short) + '</span><small>' + fmtNum(t.total_2019_2026) + ' 篇 · 2024–26占 ' + t.novelty_share_pct + '%</small></div>' +
          '<div>' + renderSparklineSvg(t.annual_series, t.color) + '</div>' +
          '<div><span class="hi-zbadge' + (t.burst_z_score >= 5 ? " hi-zbadge--hot" : "") + '">Z=' + t.burst_z_score + '</span></div>' +
          '<div class="hi-hide-sm" style="text-align:right;font-weight:700;color:' + (t.growth_2yr_pct >= 60 ? "var(--accent-red)" : "var(--accent-teal)") + '">+' + t.growth_2yr_pct + '%</div>' +
        '</div>'
      ).join("");

      mEl.innerHTML = (burst.corpus_methods || []).map((m) => {
        const dots = [1, 2, 3, 4, 5].map((i) => i <= m.directions_covered ? "●" : "○").join(" ");
        return (
          '<div class="hi-meth-row">' +
            '<div class="hi-meth-top"><strong>' + esc(m.short) + '</strong><span>动量 <b>' + m.momentum_score + '</b> · ' + m.count + ' 篇</span></div>' +
            '<div class="hi-meth-bar-track"><div class="hi-meth-bar-fill" style="width:' + Math.min(100, m.momentum_score) + '%"></div></div>' +
            '<div class="hi-meth-foot"><span>2026新颖度 ' + m.novelty_2026_pct + '% · Burst ×' + m.burst_ratio + '</span><span>5方向渗透 ' + dots + ' (' + m.directions_covered + '/5)</span></div>' +
          '</div>'
        );
      }).join("");
    }

    /* ---------------- Render Research Gap Workbench ---------------- */
    function renderGaps() {
      const listEl = document.getElementById("hi-gap-list");
      const cntEl = document.getElementById("hi-gap-count");

      let filtered = gaps.slice();
      if (state.direction !== "ALL") filtered = filtered.filter((g) => g.direction === state.direction);
      if (state.gapType !== "ALL") filtered = filtered.filter((g) => g.gap_type === state.gapType);
      if (state.gapMethod !== "ALL") filtered = filtered.filter((g) => g.inference_method === state.gapMethod);

      if (state.gapSort === "direction") {
        filtered.sort((a, b) => a.direction.localeCompare(b.direction, "zh-CN") || b.opportunity_score - a.opportunity_score);
      } else {
        filtered.sort((a, b) => b.opportunity_score - a.opportunity_score);
      }

      cntEl.textContent = "当前展示 " + filtered.length + " / " + gaps.length + " 项研究空白选题";

      if (!filtered.length) {
        listEl.innerHTML = '<p class="note">当前筛选条件下暂无匹配的研究空白，请放宽空白类型或推断方法筛选。</p>';
        return;
      }

      listEl.innerHTML = filtered.map((g) => {
        const saved = isGapSaved(g.id);
        const abcHtml = g.swanson_abc
          ? '<div class="hi-abc-flow">' +
              '<span style="font-weight:700;color:var(--accent-gold);">Swanson ABC</span>' +
              '<span class="hi-abc-node">A: ' + esc(g.swanson_abc.A) + '</span>' +
              '<span class="hi-abc-arrow">→</span>' +
              '<span class="hi-abc-node">B: ' + esc(g.swanson_abc.B) + '</span>' +
              '<span class="hi-abc-arrow">→</span>' +
              '<span class="hi-abc-node">C: ' + esc(g.swanson_abc.C) + '</span>' +
              '<span style="color:var(--muted);">(A∩C = ' + g.swanson_abc.direct_ac_count + ' 篇)</span>' +
            '</div>'
          : "";

        return (
          '<article class="hi-gap-card" data-gid="' + esc(g.id) + '">' +
            '<div class="hi-gap-head">' +
              '<div class="hi-gap-badges">' +
                '<span class="hi-tag hi-tag--dir">' + esc(g.direction) + '</span>' +
                '<span class="hi-tag hi-tag--type">' + esc(g.gap_type) + '</span>' +
                '<span class="hi-tag hi-tag--method">' + esc(g.inference_method) + '</span>' +
              '</div>' +
              '<div class="hi-score-pill" title="综合机会评分 = 0.38×突现动量 + 0.37×稀缺度 + 0.25×迁移先例">' +
                '<strong>' + g.opportunity_score + '</strong><span>机会评分</span>' +
              '</div>' +
            '</div>' +
            '<h3 class="hi-gap-title">' + esc(g.title) + '</h3>' +
            '<div class="hi-gap-evidence"><strong>量化证据：</strong>' + esc(g.quantitative_evidence) + '</div>' +
            abcHtml +
            '<div class="hi-gap-block"><strong>主流假设与问题化反设：</strong>' + esc(g.dominant_assumption) + ' <span style="color:var(--accent-red);font-weight:700;">↳ 局限：</span>' + esc(g.problematization_critique) + '</div>' +
            '<div class="hi-gap-question"><strong>可检验科学问题：</strong>' + esc(g.scientific_question) + '</div>' +
            '<div class="hi-gap-block"><strong>建议方法路径：</strong>' + esc(g.methodology_path) + '</div>' +
            '<div class="hi-journals-row"><span>潜在适配顶刊：</span>' +
              (g.target_journals || []).map((j) => '<span class="hi-j-pill">' + esc(j) + '</span>').join("") +
            '</div>' +
            '<details class="hi-refs-details">' +
              '<summary>展开实证参考文献（' + (g.evidence_papers || []).length + ' 篇 100% 真实 DOI）&#9662;</summary>' +
              '<ul>' +
                (g.evidence_papers || []).map((p) =>
                  '<li class="hi-rep-item">' +
                    '<a href="' + esc(safeUrl(p.url || (p.doi ? "https://doi.org/" + p.doi : ""))) + '" target="_blank" rel="noopener">' + esc(p.title) + '</a>' +
                    '<div class="hi-rep-meta">' + (p.role ? "[" + esc(p.role) + "] " : "") + esc(p.journal) + ' · ' + esc(p.year) + (p.doi ? " · DOI: " + esc(p.doi) : "") + '</div>' +
                  '</li>'
                ).join("") +
              '</ul>' +
            '</details>' +
            '<div class="hi-gap-actions">' +
              '<button type="button" class="hi-act-btn hi-act-btn--primary" data-act="md">复制研究选题简报 (MD)</button>' +
              '<button type="button" class="hi-act-btn' + (saved ? " is-saved" : "") + '" data-act="save">' + (saved ? "已收藏到资源库 ✓" : "收藏到我的资源库") + '</button>' +
              '<button type="button" class="hi-act-btn" data-act="prompt">复制 AI 深度推演提示词</button>' +
            '</div>' +
          '</article>'
        );
      }).join("");

      const gapById = new Map(gaps.map((g) => [g.id, g]));
      listEl.querySelectorAll(".hi-gap-card").forEach((card) => {
        const g = gapById.get(card.getAttribute("data-gid"));
        if (!g) return;
        card.querySelector('[data-act="md"]').addEventListener("click", () => {
          copyText(buildGapMarkdown(g), "已复制 Markdown 研究选题简报（含真实 DOI）");
        });
        card.querySelector('[data-act="prompt"]').addEventListener("click", () => {
          copyText(buildAiPrompt(g), "已复制 AI 深度推演提示词");
        });
        const saveBtn = card.querySelector('[data-act="save"]');
        saveBtn.addEventListener("click", () => {
          if (saveGapToLib(g)) {
            saveBtn.classList.add("is-saved");
            saveBtn.textContent = "已收藏到资源库 ✓";
            showToast("已收藏至「我的资源库」（将随私有同步自动备份）");
          } else {
            showToast("该研究空白选题已在「我的资源库」中");
          }
        });
      });
    }

    function renderAll() {
      renderDirBar();
      renderCallon();
      renderCallonInspector();
      renderHeatmap();
      renderHeatmapDiag();
      renderBurst();
      renderGaps();
    }

    // Bind static controls
    document.getElementById("hi-callon-color-mode").querySelectorAll(".hi-seg").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.callonColorMode = btn.getAttribute("data-mode") || "direction";
        document.getElementById("hi-callon-color-mode").querySelectorAll(".hi-seg").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        renderCallon();
      });
    });

    document.getElementById("hi-gap-type").addEventListener("change", (e) => {
      state.gapType = e.target.value;
      renderGaps();
    });
    document.getElementById("hi-gap-method").addEventListener("change", (e) => {
      state.gapMethod = e.target.value;
      renderGaps();
    });
    document.getElementById("hi-gap-sort").addEventListener("change", (e) => {
      state.gapSort = e.target.value;
      renderGaps();
    });

    renderAll();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
