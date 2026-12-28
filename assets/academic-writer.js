/* 学术中英文翻译与写作窗口 · Academic Translation & Writing Studio
 * 100% 客户端运行：本地体检、提示词生成不依赖任何 API；
 * 可选 BYOK：API Key 仅保存在本机浏览器 localStorage。
 */
(function () {
  "use strict";

  var root = document.getElementById("aw-studio");
  if (!root) return;

  var LS_API = "pfz_aw_api_v1";
  var LS_TERMS = "pfz_aw_custom_terms_v1";
  var LS_PREFS = "pfz_aw_prefs_v1";

  var MODES = {
    zh2en: { label: "中译英（学术重构）", outLang: "en" },
    en2zh: { label: "英译中（专业术语）", outLang: "zh" },
    polish: { label: "英文润色（去 AI 味）", outLang: "en" },
    draft: { label: "按目标刊起草段落", outLang: "auto" }
  };

  var SECTIONS = {
    abstract: { label: "摘要 Abstract", guide: "按目标刊的摘要句序组织：背景 → 缺口 → 数据与方法 → 带方向与量级的结果 → 含义；不引用图表编号，不堆砌空泛意义。" },
    introduction: { label: "引言 Introduction", guide: "开篇方式对标目标刊（政策现场 / 机制缺口 / 工程挑战 / 全球命题），随后指出具体缺口，再给出本文贡献；避免教材式综述。" },
    literature: { label: "文献综述 Literature Review", guide: "按主题、方法或政策谱系组织，比较不同研究的结论与局限，结尾用桥接句过渡到本文方法；不得编造文献或引用。" },
    methods: { label: "方法 Methods", guide: "先用自然语言说明研究设计、比较对象与控制因素，再给出模型、公式或估计；交代数据来源与关键设定，保证可复现。" },
    results: { label: "结果 Results", guide: "围绕研究问题报告方向、量级与不确定性，解释结果而非逐表复述系数；数字必须来自输入，缺失处用占位符。" },
    discussion: { label: "讨论与政策启示 Discussion & Policy", guide: "解释机制、与已有研究对话、说明局限与外推边界；政策或管理含义按目标刊的政策语域写成有条件的表述。" },
    response: { label: "审稿回复 Response Letter", guide: "逐条回应：感谢 → 复述意见 → 说明修改 → 指出修改位置；语气礼貌克制，不同意时给出依据，不夸大修改效果。" }
  };

  var SAMPLES = {
    zh2en: "随着城市机动车保有量的快速增长，中心城区停车供需矛盾日益凸显。驾驶员在寻找泊位过程中产生的巡游交通，不仅延长了出行时间，而且加剧了道路拥堵与尾气排放。值得注意的是，现有研究大多假设驾驶员完全理性，忽视了停车信息不确定条件下的有限理性决策。本文构建了一个考虑占用率目标的路内停车收费模型，结果表明，动态定价能够显著降低巡游时间，证明了该策略的有效性。",
    en2zh: "Cruising for parking accounts for a non-negligible share of downtown traffic. It is worth noting that drivers' parking choices are shaped by uncertain information and bounded rationality. This paper develops a dynamic pricing scheme that adjusts the on-street parking fee toward an occupancy target. The results suggest that the scheme reduces cruising time and improves the utilization of off-street facilities, although the magnitude depends on demand levels.",
    polish: "In today's rapidly evolving urban mobility landscape, parking plays a crucial role in traffic management. It is worth noting that cruising for parking is a pervasive problem. This paper delves into a dynamic pricing strategy that leverages real-time occupancy data. The results prove that the proposed strategy completely solves the cruising problem and is universally applicable to all cities. Furthermore, the findings underscore the importance of occupancy targets. Moreover, the strategy paves the way for smarter parking management.",
    draft: "研究问题：中心城区路内停车动态定价能否减少巡游？\n数据：某市路内泊位占用率与巡游调查（具体数字待补）\n方法：考虑占用率目标的动态定价模型 + 仿真\n主要发现：动态定价降低巡游时间，效果随需求水平变化（幅度待补）\n政策含义：在高占用时段、配合路外停车引导时更有效"
  };

  var state = {
    data: null,
    mode: "zh2en",
    journalId: "tra_part_a",
    section: "abstract",
    showTable: true,
    customTerms: [],
    lastPrompt: "",
    auditTimer: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function lsGet(k, fallback) {
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch (_) { return fallback; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; }
  }
  function toast(msg) {
    var t = $("aw-toast");
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._h);
    toast._h = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (_) {}
    document.body.removeChild(ta);
  }

  function journal() {
    var list = (state.data && state.data.journals) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === state.journalId) return list[i];
    return list[0] || null;
  }
  function fmtNum(v, suffix) {
    if (v === null || v === undefined) return "—";
    return String(v) + (suffix || "");
  }

  /* ---------------- 期刊对标条 ---------------- */
  function renderBenchmark() {
    var j = journal();
    var box = $("aw-benchmark");
    if (!j || !box) return;
    var fp = j.firstPersonPerPaper;
    var fpLevel = j.language === "zh" ? "极低（用“本文”）" : fp >= 75 ? "高" : fp >= 35 ? "中" : "低";
    var pw = j.policyWordsPerPaper;
    var pwLevel = pw >= 35 ? "高" : pw >= 15 ? "中" : "低";
    var html = "";
    html += '<div class="aw-bench__head"><span class="aw-bench__kicker">期刊对标 · JOURNAL BENCHMARK</span><strong>' + esc(j.name) + '</strong>' +
      '<span class="aw-bench__meta">' + (j.language === "zh" ? "中文刊" : "英文刊") + ' · 核验样本 ' + j.sampleCount + ' 篇 · ' + esc(j.yearSpan) + '</span></div>';
    if (j.positioning) html += '<p class="aw-bench__pos">' + esc(j.positioning) + '</p>';
    html += '<div class="aw-bench__metrics">' +
      metric("结构骨架", esc(j.skeleton), true) +
      metric("图表预算（中位）", "图 " + fmtNum(j.figuresMedian) + " 幅 · 表 " + fmtNum(j.tablesMedian) + " 张 · 多面板 " + fmtNum(j.multiPanelRate, "%")) +
      metric("人称风格", esc(j.pronounStyle) + '<br><small>第一人称 ' + fmtNum(fp) + ' 次/篇（' + fpLevel + '）</small>') +
      metric("政策语域", esc(j.policyRegister) + '<br><small>政策/管理词 ' + fmtNum(pw) + ' 次/篇（' + pwLevel + '）</small>') +
      '</div>';
    if (j.metricsNote) html += '<p class="aw-bench__note">※ ' + esc(j.metricsNote) + '</p>';
    html += '<div class="aw-bench__cols"><div><h4>写作要点</h4><ul>' +
      j.writingRules.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") +
      '</ul></div><div><h4>需要避免</h4><ul class="aw-pitfalls">' +
      j.pitfalls.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") +
      '</ul></div></div>';
    box.innerHTML = html;
  }
  function metric(label, value, wide) {
    return '<div class="aw-metric' + (wide ? " aw-metric--wide" : "") + '"><span class="aw-metric__label">' + label + '</span><span class="aw-metric__value">' + value + '</span></div>';
  }

  /* ---------------- 本地体检 ---------------- */
  function countMatches(text, re) {
    var m = text.match(re);
    return m ? m.length : 0;
  }
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function findPattern(text, pattern) {
    var core = pattern.replace(/（[^）]*）|\([^)]*\)/g, "").trim();
    if (!core) return 0;
    var parts = core.split(/\s*\/\s*/).map(function (p) { return p.trim(); }).filter(Boolean);
    var total = 0;
    parts.forEach(function (p) {
      if (/[\u4e00-\u9fff]/.test(p)) {
        var segs = p.split(/……|…/).filter(Boolean);
        if (segs.length > 1) {
          total += countMatches(text, new RegExp(segs.map(escapeRe).join("[\\s\\S]{0,20}"), "g"));
        } else if (segs.length === 1) {
          total += countMatches(text, new RegExp(escapeRe(segs[0]), "g"));
        }
      } else {
        var words = p.replace(/\(\w+\)/g, "").trim();
        if (!words || /连续堆叠/.test(words)) return;
        total += countMatches(text, new RegExp("\\b" + escapeRe(words).replace(/\\ /g, "\\s+") + "(?:s|es|d|ed|ing)?\\b", "gi"));
      }
    });
    return total;
  }

  function audit(text) {
    var d = state.data;
    var j = journal();
    var res = { cliches: [], overclaims: [], stats: {}, notes: [] };
    if (!text || !text.trim()) return res;
    (d.aiClicheList || []).forEach(function (c) {
      var n = findPattern(text, c.pattern);
      if (n > 0) res.cliches.push({ pattern: c.pattern.replace(/（[^）]*）|\([^)]*\)/g, "").trim(), n: n, suggestion: c.suggestion });
    });
    var conn = countMatches(text, /\b(furthermore|moreover|additionally|in addition)\b/gi) + countMatches(text, /此外|另外/g);
    var sentences = Math.max(1, countMatches(text, /[.!?。！？]+/g));
    if (conn >= 3 && conn / sentences > 0.25) {
      res.cliches.push({ pattern: "连接词堆叠（Furthermore / Moreover / 此外）", n: conn, suggestion: "减少机械连接词，用逻辑关系或直接衔接" });
    }
    (d.overclaimList || []).forEach(function (c) {
      var n = findPattern(text, c.pattern);
      if (n > 0) res.overclaims.push({ pattern: c.pattern.replace(/（[^）]*）|\([^)]*\)/g, "").trim(), n: n, suggestion: c.suggestion });
    });

    var zhChars = countMatches(text, /[\u4e00-\u9fff]/g);
    var enWords = countMatches(text, /[A-Za-z][A-Za-z\-']*/g);
    var isZh = zhChars > enWords;
    var fpEn = countMatches(text, /\b(we|our|ours|us)\b/gi);
    var fpZh = countMatches(text, /我们|笔者/g);
    var selfEn = countMatches(text, /\b(this|the present) (paper|study|article|research)\b/gi);
    var selfZh = countMatches(text, /本文|本研究|本论文/g);
    var hedges = countMatches(text, /\b(may|might|could|suggest|suggests|indicate|indicates|likely|appear|appears|tend|tends)\b/gi) + countMatches(text, /可能|表明|或许|倾向于|一定程度/g);
    var policy = countMatches(text, /\b(polic(y|ies)|planning|planners?|regulat\w*|subsid\w*|pricing|governance|managerial|management)\b/gi) + countMatches(text, /政策|规划|监管|补贴|定价|治理|管理/g);
    res.stats = {
      lang: isZh ? "zh" : "en",
      zhChars: zhChars, enWords: enWords, sentences: sentences,
      firstPerson: isZh ? fpZh : fpEn,
      selfRef: isZh ? selfZh : selfEn,
      hedges: hedges, policy: policy
    };

    if (j) {
      if (isZh) {
        if (fpZh > 0 && j.language === "zh") res.notes.push({ level: "warn", text: "检测到 " + fpZh + " 处“我们/笔者”；中文期刊几乎不用“我们”（" + j.shortName + " 约 " + j.firstPersonPerPaper + " 次/篇），建议改为“本文”。" });
        else if (fpZh > 0) res.notes.push({ level: "info", text: "中文文本中出现 " + fpZh + " 处“我们/笔者”；译为英文时可按 " + j.shortName + " 的 we/our 密度（约 " + j.firstPersonPerPaper + " 次/篇）决定是否保留第一人称。" });
      } else {
        if (j.language === "zh") {
          if (fpEn > 0) res.notes.push({ level: "warn", text: "目标刊为中文刊（" + j.shortName + "），第一人称极少（约 " + j.firstPersonPerPaper + " 次/篇）；译成中文时建议把 we/our 转为“本文”。" });
        } else if (j.firstPersonPerPaper < 30 && fpEn >= 3) {
          res.notes.push({ level: "warn", text: j.shortName + " 第一人称使用偏低（约 " + j.firstPersonPerPaper + " 次/篇），当前文本 we/our/us 出现 " + fpEn + " 次，可考虑部分改为 this paper / the results 等客观表述。" });
        } else if (j.firstPersonPerPaper >= 75 && fpEn === 0 && enWords > 80) {
          res.notes.push({ level: "info", text: j.shortName + " 习惯高频使用 we/our（约 " + j.firstPersonPerPaper + " 次/篇），当前文本未出现第一人称，可适当用 we 主动推进论证。" });
        }
      }
      if (j.policyWordsPerPaper < 12 && policy >= 4) {
        res.notes.push({ level: "info", text: j.shortName + " 政策/管理词密度较低（约 " + j.policyWordsPerPaper + " 次/篇），当前文本政策类词汇 " + policy + " 处，注意不要偏离该刊的机理或工程叙事。" });
      }
      if (j.policyWordsPerPaper >= 35 && policy === 0 && sentences >= 4 && (state.section === "discussion" || state.section === "abstract")) {
        res.notes.push({ level: "info", text: j.shortName + " 政策语域较强（约 " + j.policyWordsPerPaper + " 次/篇），摘要或讨论中可考虑补充有条件的政策/管理含义。" });
      }
      if (hedges === 0 && sentences >= 3) {
        res.notes.push({ level: "info", text: "未检测到缓和限定词（may / suggest / 可能 / 表明），结论性表述可适当增加克制度。" });
      }
    }
    return res;
  }

  function renderAudit(target) {
    var box = $("aw-audit");
    if (!box) return;
    var input = $("aw-input").value;
    var output = $("aw-output").value;
    var text, src;
    if (target === "input") { text = input; src = "输入"; }
    else if (output.trim()) { text = output; src = "输出"; }
    else { text = input; src = "输入"; }
    if (!text.trim()) {
      box.innerHTML = '<p class="aw-empty">输入或生成文本后，这里会显示 AI 套话、过度断言与人称风格的本地体检结果（无需 API Key）。</p>';
      return;
    }
    var r = audit(text);
    var s = r.stats;
    var score = Math.max(0, 100 - r.cliches.reduce(function (a, c) { return a + 8 * c.n; }, 0) - r.overclaims.reduce(function (a, c) { return a + 10 * c.n; }, 0) - r.notes.filter(function (n) { return n.level === "warn"; }).length * 6);
    var grade = score >= 90 ? "良好" : score >= 70 ? "需微调" : "需重点修改";
    var html = '<div class="aw-audit__head"><strong>本地体检 · ' + src + '文本</strong>' +
      '<span class="aw-score aw-score--' + (score >= 90 ? "good" : score >= 70 ? "mid" : "bad") + '">' + score + ' 分 · ' + grade + '</span></div>';
    html += '<div class="aw-audit__stats">' +
      '<span>' + (s.lang === "zh" ? "中文 " + s.zhChars + " 字" : "英文 " + s.enWords + " 词") + '</span>' +
      '<span>约 ' + s.sentences + ' 句</span>' +
      '<span>第一人称 ' + s.firstPerson + '</span>' +
      '<span>论文自指 ' + s.selfRef + '</span>' +
      '<span>缓和词 ' + s.hedges + '</span>' +
      '<span>政策/管理词 ' + s.policy + '</span></div>';
    html += auditList("AI 套话 / 模板化表达", r.cliches, "未发现常见 AI 套话。");
    html += auditList("过度断言", r.overclaims, "未发现明显的过度断言。");
    if (r.notes.length) {
      html += '<div class="aw-audit__group"><h5>语域与目标刊匹配</h5><ul>' + r.notes.map(function (n) {
        return '<li class="aw-note aw-note--' + n.level + '">' + esc(n.text) + '</li>';
      }).join("") + '</ul></div>';
    } else {
      html += '<div class="aw-audit__group"><h5>语域与目标刊匹配</h5><p class="aw-ok">人称与政策语域未发现与目标刊明显不符之处。</p></div>';
    }
    box.innerHTML = html;
  }
  function auditList(title, items, okText) {
    var html = '<div class="aw-audit__group"><h5>' + title + (items.length ? ' <span class="aw-count">' + items.length + '</span>' : "") + '</h5>';
    if (!items.length) return html + '<p class="aw-ok">' + okText + '</p></div>';
    html += '<ul class="aw-findings">' + items.map(function (c) {
      return '<li><mark>' + esc(c.pattern) + '</mark>' + (c.n > 1 ? ' <span class="aw-n">×' + c.n + '</span>' : "") + ' <span class="aw-arrow">→</span> <span class="aw-sugg">' + esc(c.suggestion) + '</span></li>';
    }).join("") + '</ul></div>';
    return html;
  }

  /* ---------------- 提示词 ---------------- */
  function outputLang() {
    var m = MODES[state.mode];
    if (m.outLang !== "auto") return m.outLang;
    var j = journal();
    return j ? j.language : "en";
  }
  function buildPrompt() {
    var d = state.data;
    var j = journal();
    var sec = SECTIONS[state.section];
    var text = $("aw-input").value.trim();
    var outLang = outputLang();
    var L = [];
    L.push("你是一名熟悉交通工程领域期刊写作规范的学术编辑与翻译专家。请严格按以下要求完成任务。");
    L.push("");
    L.push("【任务】" + MODES[state.mode].label);
    switch (state.mode) {
      case "zh2en": L.push("将下面的中文学术文本翻译并重构为地道的英文学术写作：不逐字直译，按英文期刊的句法与论证习惯重组句子，保持原意、逻辑与全部数字不变。"); break;
      case "en2zh": L.push("将下面的英文学术文本翻译为规范、专业的中文学术写作：术语准确统一，符合中文期刊表达习惯，保持原意、逻辑与全部数字不变。"); break;
      case "polish": L.push("对下面的英文学术文本进行润色：去除 AI 腔与模板化表达，改善句法节奏与衔接，保持原意、学术立场与全部数字不变，不做无谓扩写。"); break;
      case "draft": L.push("根据下面提供的要点或素材，按目标期刊与指定章节的规范起草学术段落。只使用素材中给出的信息。"); break;
    }
    L.push("【目标期刊】" + j.name + "（" + (j.language === "zh" ? "中文" : "英文") + "，输出语言：" + (outLang === "zh" ? "中文" : "英文") + "）");
    L.push("【稿件章节】" + sec.label + "。" + sec.guide);
    L.push("");
    L.push("【目标期刊对标（基于 " + j.sampleCount + " 篇核验样本，" + j.yearSpan + "）】");
    if (j.positioning) L.push("- 期刊定位：" + j.positioning);
    L.push("- 结构骨架：" + j.skeleton);
    L.push("- 人称风格：" + j.pronounStyle + "（第一人称约 " + j.firstPersonPerPaper + " 次/篇）");
    L.push("- 政策语域：" + j.policyRegister + "（政策/管理词约 " + j.policyWordsPerPaper + " 次/篇）");
    L.push("- 图表预算：图中位 " + fmtNum(j.figuresMedian) + " 幅，表中位 " + fmtNum(j.tablesMedian) + " 张，多面板图比例 " + fmtNum(j.multiPanelRate, "%"));
    L.push("- 写作要点：");
    j.writingRules.forEach(function (r, i) { L.push("  " + (i + 1) + ") " + r); });
    L.push("- 需要避免：");
    j.pitfalls.forEach(function (r, i) { L.push("  " + (i + 1) + ") " + r); });
    L.push("");
    L.push("【四项质量约束】");
    d.fourConstraints.forEach(function (c, i) { L.push((i + 1) + ". " + c.title + "：" + c.rule); });
    L.push("");
    L.push("【去 AI 味要求】避免以下套话，必要时替换为更朴实的学术表达：");
    d.aiClicheList.filter(function (c) { return outLang === "zh" ? c.lang === "zh" : c.lang === "en"; }).forEach(function (c) {
      L.push("- " + c.pattern + " → " + c.suggestion);
    });
    L.push("【论断克制】避免以下过度断言：");
    d.overclaimList.filter(function (c) { return outLang === "zh" ? c.lang === "zh" : c.lang === "en"; }).forEach(function (c) {
      L.push("- " + c.pattern + " → " + c.suggestion);
    });
    var terms = allTerms();
    var lower = text.toLowerCase();
    var rel = terms.filter(function (t) {
      var enCore = (t.en || "").toLowerCase().replace(/\s*\([^)]*\)\s*/g, "").trim();
      return (t.zh && text.indexOf(t.zh.split("/")[0]) >= 0) || (enCore && lower.indexOf(enCore) >= 0);
    });
    var termList = rel.length ? rel : terms.slice(0, 25);
    L.push("");
    L.push("【术语对照（" + (rel.length ? "与输入相关" : "常用") + "）】");
    termList.forEach(function (t) { L.push("- " + t.zh + " = " + t.en); });
    L.push("");
    L.push("【输出格式】");
    L.push("第一部分：直接给出最终" + (state.mode === "draft" ? "起草" : state.mode === "polish" ? "润色" : "译文") + "文本，不要添加前言。");
    if (state.showTable) {
      L.push("第二部分：给出“逐句修改对照说明表”，使用 Markdown 表格，列为：序号 | 原文 | 修改后 | 修改理由（对应的期刊规范、术语或去 AI 味规则）。");
    } else {
      L.push("不需要输出修改说明。");
    }
    L.push("若素材缺少必要数据，请在相应位置保留 [待补数据: …]，不要自行补数。");
    L.push("");
    L.push("【待处理文本】");
    L.push(text || "（此处粘贴需要处理的文本）");
    state.lastPrompt = L.join("\n");
    return state.lastPrompt;
  }

  /* ---------------- API (BYOK) ---------------- */
  function apiCfg() { return lsGet(LS_API, { baseUrl: "", model: "", apiKey: "" }) || {}; }
  function loadApiForm() {
    var c = apiCfg();
    $("aw-api-base").value = c.baseUrl || "";
    $("aw-api-model").value = c.model || "";
    $("aw-api-key").value = c.apiKey || "";
    updateApiStatus();
  }
  function updateApiStatus() {
    var c = apiCfg();
    var el = $("aw-api-status");
    if (!el) return;
    el.textContent = c.apiKey && c.baseUrl ? "已配置：" + (c.model || "默认模型") + " @ " + c.baseUrl : "未配置 API Key：可使用“复制期刊对标专家提示词”，在任意大模型中运行";
  }
  function saveApi() {
    var c = {
      baseUrl: $("aw-api-base").value.trim().replace(/\/+$/, ""),
      model: $("aw-api-model").value.trim(),
      apiKey: $("aw-api-key").value.trim()
    };
    lsSet(LS_API, c);
    updateApiStatus();
    toast("API 设置已保存到本机浏览器");
  }
  function clearApi() {
    try { localStorage.removeItem(LS_API); } catch (_) {}
    $("aw-api-base").value = "";
    $("aw-api-model").value = "";
    $("aw-api-key").value = "";
    updateApiStatus();
    toast("已清除本机保存的 API 设置");
  }
  function endpoint(base) {
    if (/\/chat\/completions\/?$/.test(base)) return base;
    return base.replace(/\/+$/, "") + "/chat/completions";
  }
  function setBusy(b) {
    var btn = $("aw-run");
    btn.disabled = b;
    btn.textContent = b ? "正在请求模型…" : "运行学术翻译 / 写作";
  }
  function setOutputStatus(s) { var el = $("aw-output-status"); if (el) el.textContent = s; }

  function runModel() {
    var input = $("aw-input").value.trim();
    if (!input) { toast("请先输入需要处理的文本"); $("aw-input").focus(); return; }
    var c = apiCfg();
    if (!c.apiKey || !c.baseUrl) {
      var p = $("aw-api-panel");
      p.open = true;
      $("aw-nokey").hidden = false;
      p.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    $("aw-nokey").hidden = true;
    var prompt = buildPrompt();
    var body = {
      messages: [
        { role: "system", content: "You are a professional academic translator and editor for transportation research journals. Follow the user's instructions exactly and never fabricate data or references." },
        { role: "user", content: prompt }
      ],
      temperature: 0.3
    };
    if (c.model) body.model = c.model;
    setBusy(true);
    setOutputStatus("正在调用 " + (c.model || "模型") + " …");
    fetch(endpoint(c.baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + c.apiKey },
      body: JSON.stringify(body)
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error("HTTP " + r.status + (t ? "：" + t.slice(0, 200) : "")); });
      return r.json();
    }).then(function (data) {
      var content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      if (!content) throw new Error("返回结果中没有文本内容");
      $("aw-output").value = content;
      setOutputStatus("已完成 · " + (c.model || "模型"));
      updateCounts();
      renderAudit("output");
    }).catch(function (err) {
      setOutputStatus("请求失败：" + err.message + "。若为跨域（CORS）或网络问题，可改用“复制期刊对标专家提示词”。");
    }).then(function () { setBusy(false); });
  }

  /* ---------------- 术语 ---------------- */
  function allTerms() {
    return ((state.data && state.data.domainTerms) || []).concat(state.customTerms);
  }
  function renderTerms() {
    var q = ($("aw-term-search").value || "").trim().toLowerCase();
    var list = allTerms().filter(function (t) {
      if (!q) return true;
      return (t.zh || "").toLowerCase().indexOf(q) >= 0 || (t.en || "").toLowerCase().indexOf(q) >= 0 || (t.field || "").toLowerCase().indexOf(q) >= 0;
    });
    $("aw-term-count").textContent = list.length + " / " + allTerms().length + " 条";
    var box = $("aw-term-list");
    if (!list.length) { box.innerHTML = '<p class="aw-empty">没有匹配的术语，可在下方添加自定义术语。</p>'; return; }
    box.innerHTML = list.map(function (t) {
      var custom = !!t.custom;
      return '<span class="aw-term' + (custom ? " aw-term--custom" : "") + '" data-zh="' + esc(t.zh) + '" data-en="' + esc(t.en) + '">' +
        '<button type="button" class="aw-term__zh" data-insert="zh" title="插入中文">' + esc(t.zh) + '</button>' +
        '<button type="button" class="aw-term__en" data-insert="en" title="插入英文">' + esc(t.en) + '</button>' +
        (t.field ? '<small>' + esc(t.field) + '</small>' : "") +
        (custom ? '<button type="button" class="aw-term__del" data-del-term="' + esc(t.zh + "||" + t.en) + '" title="删除自定义术语">×</button>' : "") +
        '</span>';
    }).join("");
  }
  function insertAtCursor(text) {
    var ta = $("aw-input");
    var start = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
    var end = ta.selectionEnd == null ? ta.value.length : ta.selectionEnd;
    var before = ta.value.slice(0, start);
    var after = ta.value.slice(end);
    var needSpaceBefore = before && !/\s$/.test(before) && /^[A-Za-z]/.test(text) && /[A-Za-z0-9,.;]$/.test(before);
    var ins = (needSpaceBefore ? " " : "") + text;
    if (after && /^[A-Za-z]/.test(after) && /[A-Za-z]$/.test(ins)) ins += " ";
    ta.value = before + ins + after;
    var pos = (before + ins).length;
    ta.focus();
    try { ta.setSelectionRange(pos, pos); } catch (_) {}
    updateCounts();
    scheduleAudit();
  }

  /* ---------------- 计数与偏好 ---------------- */
  function updateCounts() {
    var v = $("aw-input").value;
    $("aw-input-count").textContent = "中文 " + countMatches(v, /[\u4e00-\u9fff]/g) + " 字 · 英文 " + countMatches(v, /[A-Za-z][A-Za-z\-']*/g) + " 词 · 共 " + v.length + " 字符";
    var o = $("aw-output").value;
    $("aw-output-count").textContent = o ? ("中文 " + countMatches(o, /[\u4e00-\u9fff]/g) + " 字 · 英文 " + countMatches(o, /[A-Za-z][A-Za-z\-']*/g) + " 词") : "";
  }
  function scheduleAudit() {
    clearTimeout(state.auditTimer);
    state.auditTimer = setTimeout(function () { renderAudit(); }, 350);
  }
  function savePrefs() {
    lsSet(LS_PREFS, { mode: state.mode, journalId: state.journalId, section: state.section, showTable: state.showTable });
  }
  function updateSampleBtn() {
    $("aw-sample").textContent = state.mode === "en2zh" || state.mode === "polish" ? "填入示例英文段落" : state.mode === "draft" ? "填入示例要点" : "填入示例中文段落";
    $("aw-input").placeholder = state.mode === "draft" ? "粘贴研究要点、结果素材或段落提纲…" : "在此粘贴需要翻译、润色或起草的文本…";
  }

  /* ---------------- 工作区切换 ---------------- */
  function initWorkspaceSwitch() {
    var tabs = document.querySelectorAll("[data-ws-view]");
    if (!tabs.length) return;
    var writing = document.getElementById("ws-writing");
    var tools = document.getElementById("ws-tools");
    function apply(view, push) {
      if (["writing", "tools", "both"].indexOf(view) < 0) view = "writing";
      if (writing) writing.hidden = !(view === "writing" || view === "both");
      if (tools) tools.hidden = !(view === "tools" || view === "both");
      tabs.forEach(function (t) {
        var on = t.getAttribute("data-ws-view") === view;
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-selected", on ? "true" : "false");
      });
      try { localStorage.setItem("pfz_tools_ws_view", view); } catch (_) {}
      if (push && history.replaceState) history.replaceState(null, "", "#" + view);
      if (view === "tools" || view === "both") window.dispatchEvent(new Event("resize"));
    }
    tabs.forEach(function (t) {
      t.addEventListener("click", function () { apply(t.getAttribute("data-ws-view"), true); });
    });
    var h = (location.hash || "").replace("#", "");
    var saved = null;
    try { saved = localStorage.getItem("pfz_tools_ws_view"); } catch (_) {}
    apply(h === "writing" || h === "tools" || h === "both" ? h : (saved || "writing"), false);
    window.addEventListener("hashchange", function () {
      var hh = (location.hash || "").replace("#", "");
      if (hh) apply(hh, false);
    });
  }

  /* ---------------- 初始化 ---------------- */
  function bind() {
    root.querySelectorAll("[data-aw-mode]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.mode = b.getAttribute("data-aw-mode");
        root.querySelectorAll("[data-aw-mode]").forEach(function (x) {
          var on = x === b;
          x.classList.toggle("is-active", on);
          x.setAttribute("aria-pressed", on ? "true" : "false");
        });
        updateSampleBtn();
        savePrefs();
      });
    });
    $("aw-journal").addEventListener("change", function () { state.journalId = this.value; renderBenchmark(); renderAudit(); savePrefs(); });
    $("aw-section").addEventListener("change", function () { state.section = this.value; renderAudit(); savePrefs(); });
    $("aw-show-table").addEventListener("change", function () { state.showTable = this.checked; savePrefs(); });
    $("aw-input").addEventListener("input", function () { updateCounts(); scheduleAudit(); });
    $("aw-output").addEventListener("input", function () { updateCounts(); scheduleAudit(); });
    $("aw-sample").addEventListener("click", function () {
      $("aw-input").value = SAMPLES[state.mode] || SAMPLES.zh2en;
      updateCounts();
      renderAudit("input");
    });
    $("aw-run").addEventListener("click", runModel);
    function copyPrompt() {
      var p = buildPrompt();
      copyText(p).then(function () { toast("专家提示词已复制到剪贴板"); });
      return p;
    }
    $("aw-copy-prompt").addEventListener("click", function () {
      var p = copyPrompt();
      $("aw-prompt-preview").textContent = p;
      $("aw-prompt-details").open = true;
    });
    $("aw-nokey-copy").addEventListener("click", function () {
      var p = copyPrompt();
      $("aw-prompt-preview").textContent = p;
    });
    $("aw-audit-btn").addEventListener("click", function () {
      renderAudit();
      $("aw-audit").scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    $("aw-copy-output").addEventListener("click", function () {
      var o = $("aw-output").value;
      if (!o.trim()) { toast("输出为空"); return; }
      copyText(o).then(function () { toast("输出结果已复制"); });
    });
    $("aw-clear").addEventListener("click", function () {
      $("aw-input").value = "";
      $("aw-output").value = "";
      setOutputStatus("");
      $("aw-prompt-preview").textContent = "";
      updateCounts();
      renderAudit();
    });
    $("aw-api-save").addEventListener("click", saveApi);
    $("aw-api-clear").addEventListener("click", clearApi);
    root.querySelectorAll("[data-aw-preset]").forEach(function (b) {
      b.addEventListener("click", function () {
        var p = b.getAttribute("data-aw-preset");
        if (p === "deepseek") { $("aw-api-base").value = "https://api.deepseek.com/v1"; if (!$("aw-api-model").value) $("aw-api-model").value = "deepseek-chat"; }
        else if (p === "openai") { $("aw-api-base").value = "https://api.openai.com/v1"; if (!$("aw-api-model").value) $("aw-api-model").value = "gpt-4o"; }
        else { $("aw-api-base").value = ""; $("aw-api-base").focus(); }
      });
    });

    $("aw-term-search").addEventListener("input", renderTerms);
    $("aw-term-list").addEventListener("click", function (e) {
      var del = e.target.closest("[data-del-term]");
      if (del) {
        var key = del.getAttribute("data-del-term");
        state.customTerms = state.customTerms.filter(function (t) { return (t.zh + "||" + t.en) !== key; });
        lsSet(LS_TERMS, state.customTerms);
        renderTerms();
        return;
      }
      var ins = e.target.closest("[data-insert]");
      if (ins) {
        var chip = ins.closest(".aw-term");
        insertAtCursor(ins.getAttribute("data-insert") === "zh" ? chip.getAttribute("data-zh") : chip.getAttribute("data-en"));
      }
    });
    $("aw-term-add").addEventListener("submit", function (e) {
      e.preventDefault();
      var zh = $("aw-term-zh").value.trim();
      var en = $("aw-term-en").value.trim();
      if (!zh || !en) { toast("请同时填写中文与英文术语"); return; }
      state.customTerms.push({ zh: zh, en: en, field: "自定义", custom: true });
      lsSet(LS_TERMS, state.customTerms);
      $("aw-term-zh").value = "";
      $("aw-term-en").value = "";
      renderTerms();
      toast("已添加自定义术语");
    });
  }

  function populateSelects() {
    var sel = $("aw-journal");
    sel.innerHTML = state.data.journals.map(function (j) {
      return '<option value="' + esc(j.id) + '">' + esc(j.name) + (j.language === "zh" ? "（中文）" : "") + '</option>';
    }).join("");
    sel.value = state.journalId;
    if (!sel.value) { state.journalId = state.data.journals[0].id; sel.value = state.journalId; }
    var ss = $("aw-section");
    ss.innerHTML = Object.keys(SECTIONS).map(function (k) { return '<option value="' + k + '">' + esc(SECTIONS[k].label) + '</option>'; }).join("");
    ss.value = state.section;
  }

  function start(data) {
    state.data = data;
    var prefs = lsGet(LS_PREFS, {}) || {};
    if (prefs.mode && MODES[prefs.mode]) state.mode = prefs.mode;
    state.journalId = prefs.journalId || data.defaultJournal || "tra_part_a";
    if (prefs.section && SECTIONS[prefs.section]) state.section = prefs.section;
    if (typeof prefs.showTable === "boolean") state.showTable = prefs.showTable;
    state.customTerms = (lsGet(LS_TERMS, []) || []).filter(function (t) { return t && t.zh && t.en; }).map(function (t) { t.custom = true; return t; });

    populateSelects();
    root.querySelectorAll("[data-aw-mode]").forEach(function (x) {
      var on = x.getAttribute("data-aw-mode") === state.mode;
      x.classList.toggle("is-active", on);
      x.setAttribute("aria-pressed", on ? "true" : "false");
    });
    $("aw-show-table").checked = state.showTable;
    bind();
    loadApiForm();
    updateSampleBtn();
    renderBenchmark();
    renderTerms();
    updateCounts();
    renderAudit();
    var fc = $("aw-constraints");
    if (fc) fc.innerHTML = data.fourConstraints.map(function (c) { return "<li><strong>" + esc(c.title) + "</strong>：" + esc(c.rule) + "</li>"; }).join("");
  }

  initWorkspaceSwitch();
  fetch("data/writing-guides.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(start)
    .catch(function (err) {
      var b = $("aw-benchmark");
      if (b) b.innerHTML = '<p class="note">写作规范数据加载失败（' + esc(err.message) + '）。若直接以本地文件方式打开页面，请通过网站或本地服务器访问。</p>';
    });
})();
