(function () {
  "use strict";

  const LS_KEY = "pfzhao_tracker_prefs_v1";
  const IDB_NAME = "pfzhao_tracker_prefs_db";
  const IDB_STORE = "kv";
  const IDB_KEY = "prefs";

  const STOP_WORDS = new Set([
    "a", "an", "the", "of", "in", "on", "for", "to", "and", "or", "with", "by", "from", "at",
    "based", "using", "study", "analysis", "approach", "method", "model", "models", "modeling",
    "system", "systems", "network", "networks", "data", "case", "new", "novel", "review",
    "effect", "effects", "impact", "impacts", "under", "towards", "toward", "via", "into",
    "between", "during", "over", "multi", "dynamic", "optimal", "optimization", "evaluation",
    "assessment", "framework", "performance", "design", "control", "management", "research",
    "application", "applications", "empirical", "evidence", "urban", "city", "cities", "china",
    "chinese", "based", "driven", "learning", "deep", "machine", "algorithm", "algorithms",
    "基于", "研究", "分析", "方法", "模型", "系统", "优化", "设计", "应用", "影响", "评估"
  ]);

  function emptyState() {
    return {
      version: 1,
      updatedAt: "",
      views: {},
      ratings: {},
      topicWeights: {},
      journalWeights: {},
      ignoredTopics: [],
    };
  }

  let state = emptyState();
  let readyPromise = null;

  function normKey(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, " ").trim();
  }

  function paperKey(p) {
    if (!p) return "";
    if (p.doi) return "doi:" + String(p.doi).toLowerCase().replace(/^https?:\/\/doi\.org\//, "").trim();
    const nt = String(p.title || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
    if (nt) return "t:" + nt.slice(0, 80);
    return "id:" + String(p.id || "");
  }

  const EV_CHARGING_RE = /electric vehicle charg|\bevs? charg|charging station|charging infrastructure|charging facilit|charging demand|charging network|charging schedul|charging behaviou?r|charging point|charging pile|fast charg|ultra[- ]fast charg|wireless charg|battery swap|swapping station|vehicle[- ]to[- ]grid|\bv2g\b|smart charg|bidirectional charg|coordinated charg|charging pric|charging load|public charg|chargers?\b|电动汽车充电|充电桩|充电站|充电设施|充电需求|充电调度|充换电|换电|车网互动/i;

  function extractTopics(paper) {
    const out = [];
    const seen = new Set();
    const add = (raw) => {
      const label = String(raw || "").trim();
      const k = normKey(label);
      if (!k || k.length < 2 || STOP_WORDS.has(k) || seen.has(k)) return;
      seen.add(k);
      out.push({ key: k, label: label });
    };

    // 研究方向主题：命中电动汽车充电关键词时显式标注「电动汽车充电」，便于兴趣记忆与推荐
    const evBlob = [paper.title || "", paper.abstract || "", Array.isArray(paper.keywords) ? paper.keywords.join(" ") : "", paper.category || ""].join(" ");
    if (EV_CHARGING_RE.test(evBlob) || paper.category === "电动汽车充电") {
      add("电动汽车充电");
    }

    if (Array.isArray(paper.keywords)) {
      paper.keywords.forEach(add);
    }

    // Also mine concise academic phrases/terms from title when keywords are sparse
    if (out.length < 4 && paper.title) {
      const tokens = String(paper.title)
        .replace(/[^a-zA-Z0-9\u4e00-\u9fff\-\s]/g, " ")
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && !STOP_WORDS.has(t.toLowerCase()));
      for (let i = 0; i < tokens.length && out.length < 7; i++) {
        if (i + 1 < tokens.length && /^[a-zA-Z]/.test(tokens[i]) && /^[a-zA-Z]/.test(tokens[i + 1])) {
          add(tokens[i] + " " + tokens[i + 1]);
        } else {
          add(tokens[i]);
        }
      }
    }
    return out.slice(0, 8);
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") return reject(new Error("no-idb"));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet() {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      return null;
    }
  }

  async function idbSet(val) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(val, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  function lsGet() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function lsSet(val) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(val));
      return true;
    } catch (_) {
      return false;
    }
  }

  function sanitizeState(raw) {
    const base = emptyState();
    if (!raw || typeof raw !== "object") return base;
    base.updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : "";
    base.views = raw.views && typeof raw.views === "object" ? raw.views : {};
    base.ratings = raw.ratings && typeof raw.ratings === "object" ? raw.ratings : {};
    base.ignoredTopics = Array.isArray(raw.ignoredTopics) ? raw.ignoredTopics.filter((x) => typeof x === "string") : [];
    recomputeWeights(base);
    return base;
  }

  function starToDelta(stars) {
    if (stars === 5) return { topic: 3.0, journal: 2.0 };
    if (stars === 4) return { topic: 1.5, journal: 1.0 };
    if (stars === 2) return { topic: -1.2, journal: -0.6 };
    if (stars === 1) return { topic: -2.5, journal: -1.2 };
    return { topic: 0, journal: 0 };
  }

  function recomputeWeights(st) {
    const ignored = new Set(st.ignoredTopics || []);
    const tw = {};
    const jw = {};
    Object.values(st.ratings || {}).forEach((r) => {
      if (!r || !r.stars) return;
      const d = starToDelta(Number(r.stars));
      if (!d.topic && !d.journal) return;
      (r.topics || []).forEach((t) => {
        const k = typeof t === "string" ? normKey(t) : normKey(t.key || t.label);
        const label = typeof t === "string" ? t : (t.label || t.key);
        if (!k || ignored.has(k)) return;
        if (!tw[k]) tw[k] = { label: label, score: 0, count: 0 };
        tw[k].score = Number((tw[k].score + d.topic).toFixed(2));
        tw[k].count += 1;
      });
      if (r.journalKey) {
        if (!jw[r.journalKey]) jw[r.journalKey] = { label: r.journalLabel || r.journalKey, score: 0, count: 0 };
        jw[r.journalKey].score = Number((jw[r.journalKey].score + d.journal).toFixed(2));
        jw[r.journalKey].count += 1;
      }
    });
    st.topicWeights = tw;
    st.journalWeights = jw;
  }

  function persist() {
    state.updatedAt = new Date().toISOString();
    lsSet(state);
    idbSet(state);
  }

  async function ready() {
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      const fromLs = lsGet();
      const fromIdb = await idbGet();
      let chosen = null;
      if (fromLs && fromIdb) {
        chosen = String(fromIdb.updatedAt || "") > String(fromLs.updatedAt || "") ? fromIdb : fromLs;
      } else {
        chosen = fromLs || fromIdb || null;
      }
      state = sanitizeState(chosen);
      // Self-heal missing mirror
      if (chosen) {
        if (!fromLs) lsSet(state);
        if (!fromIdb) idbSet(state);
      }
      return state;
    })();
    return readyPromise;
  }

  function recordView(paper) {
    const k = paperKey(paper);
    if (!k) return 0;
    const prev = state.views[k] || { views: 0, impressions: 0, lastViewedAt: "", lastShownAt: "" };
    prev.views = (prev.views || 0) + 1;
    prev.lastViewedAt = new Date().toISOString();
    state.views[k] = prev;
    persist();
    return prev.views;
  }

  function recordImpressions(papers) {
    if (!Array.isArray(papers) || !papers.length) return;
    const now = new Date().toISOString();
    let changed = false;
    papers.forEach((p) => {
      const k = paperKey(p);
      if (!k) return;
      const prev = state.views[k] || { views: 0, impressions: 0, lastViewedAt: "", lastShownAt: "" };
      prev.impressions = (prev.impressions || 0) + 1;
      prev.lastShownAt = now;
      state.views[k] = prev;
      changed = true;
    });
    if (changed) persist();
  }

  function setRating(paper, stars) {
    const k = paperKey(paper);
    if (!k) return 0;
    const s = Number(stars) || 0;
    const current = state.ratings[k] ? Number(state.ratings[k].stars) : 0;
    if (s <= 0 || s === current) {
      delete state.ratings[k];
      recomputeWeights(state);
      persist();
      return 0;
    }
    const clamped = Math.max(1, Math.min(5, Math.round(s)));
    const topics = extractTopics(paper);
    // Un-ignore topics if user explicitly re-rates a paper positively/negatively? Keep ignoredTopics explicit.
    state.ratings[k] = {
      stars: clamped,
      ratedAt: new Date().toISOString(),
      title: String(paper.title || "").slice(0, 120),
      journalKey: paper.journal_id || normKey(paper.journal || paper.category),
      journalLabel: paper.journal_short || paper.journal || paper.category || "",
      topics: topics,
    };
    recomputeWeights(state);
    persist();
    return clamped;
  }

  function removeTopic(topicKey) {
    const k = normKey(topicKey);
    if (!k) return;
    if (!state.ignoredTopics.includes(k)) state.ignoredTopics.push(k);
    recomputeWeights(state);
    persist();
  }

  function getPaperMeta(paper) {
    const k = paperKey(paper);
    const v = state.views[k] || { views: 0, impressions: 0, lastViewedAt: "", lastShownAt: "" };
    const r = state.ratings[k] || null;
    return {
      key: k,
      views: v.views || 0,
      impressions: v.impressions || 0,
      lastViewedAt: v.lastViewedAt || "",
      stars: r ? Number(r.stars) : 0,
    };
  }

  function scorePaper(paper) {
    const meta = getPaperMeta(paper);

    // 1. Freshness score (0.65 - 1.65)
    let freshness = 1.0;
    const dateStr = paper.pub_date || paper.date || "";
    if (dateStr) {
      const ts = Date.parse(dateStr);
      if (!Number.isNaN(ts)) {
        const ageDays = Math.max(0, (Date.now() - ts) / 86400000);
        if (ageDays <= 365) {
          freshness = 1.65 - 0.65 * (ageDays / 365);
        } else {
          freshness = Math.max(0.65, 1.0 - 0.06 * ((ageDays - 365) / 365));
        }
      }
    }

    // 2. Topic & Journal affinity boost from learned ratings
    const topics = extractTopics(paper);
    let topicBoost = 0;
    const matchedPositive = [];
    let hasNegativeTopic = false;
    topics.forEach((t) => {
      const tw = state.topicWeights[t.key];
      if (!tw) return;
      topicBoost += tw.score * 0.45;
      if (tw.score > 0.5) matchedPositive.push({ label: tw.label, score: tw.score });
      if (tw.score < -0.5) hasNegativeTopic = true;
    });
    matchedPositive.sort((a, b) => b.score - a.score);
    topicBoost = Math.max(-1.2, Math.min(3.5, topicBoost));

    const jKey = paper.journal_id || normKey(paper.journal || paper.category);
    const jw = state.journalWeights[jKey];
    const journalBoost = jw ? Math.max(-0.5, Math.min(1.0, jw.score * 0.35)) : 0;

    // 3. View & impression frequency decay with gentle time recovery
    let daysSinceView = 0;
    if (meta.lastViewedAt) {
      const vts = Date.parse(meta.lastViewedAt);
      if (!Number.isNaN(vts)) daysSinceView = Math.max(0, (Date.now() - vts) / 86400000);
    }
    const recovery = 1 + Math.min(0.35, daysSinceView * 0.025);
    const rawDecay = 1 / (1 + 0.55 * meta.views + 0.15 * meta.impressions);
    const viewDecay = meta.views === 0 && meta.impressions === 0 ? 1.0 : Math.min(0.95, rawDecay * recovery);

    // 4. Explicit star rating frequency factor
    let ratingFactor = 1.0;
    if (meta.stars === 1) ratingFactor = 0.08;
    else if (meta.stars === 2) ratingFactor = 0.25;
    else if (meta.stars === 3) ratingFactor = 1.0;
    else if (meta.stars === 4) ratingFactor = 1.05;
    else if (meta.stars === 5) ratingFactor = 1.12;

    const base = Math.max(0.15, freshness + topicBoost + journalBoost);
    const finalScore = Number((base * viewDecay * ratingFactor).toFixed(4));

    return {
      score: finalScore,
      freshness: Number(freshness.toFixed(2)),
      topicBoost: Number((topicBoost + journalBoost).toFixed(2)),
      viewDecay: Number(viewDecay.toFixed(2)),
      ratingFactor: ratingFactor,
      views: meta.views,
      impressions: meta.impressions,
      stars: meta.stars,
      matchedTopics: matchedPositive.slice(0, 2).map((x) => x.label),
      hasNegativeTopic: hasNegativeTopic,
    };
  }

  function getSummary() {
    const posTopics = [];
    const negTopics = [];
    Object.entries(state.topicWeights || {}).forEach(([k, v]) => {
      if (v.score > 0.2) posTopics.push({ key: k, label: v.label, score: v.score, count: v.count });
      else if (v.score < -0.2) negTopics.push({ key: k, label: v.label, score: v.score, count: v.count });
    });
    posTopics.sort((a, b) => b.score - a.score);
    negTopics.sort((a, b) => a.score - b.score);

    const viewedCount = Object.values(state.views || {}).filter((v) => (v.views || 0) > 0).length;
    const ratedCount = Object.keys(state.ratings || {}).length;
    return {
      viewedCount,
      ratedCount,
      posTopics: posTopics.slice(0, 20),
      negTopics: negTopics.slice(0, 20),
      updatedAt: state.updatedAt,
    };
  }

  function exportJson() {
    return JSON.stringify(state, null, 2);
  }

  function importJson(jsonStr) {
    const parsed = JSON.parse(jsonStr);
    state = sanitizeState(parsed);
    persist();
    return getSummary();
  }

  function resetAll() {
    state = emptyState();
    persist();
    return getSummary();
  }

  window.TrackerRecommender = {
    ready,
    paperKey,
    extractTopics,
    recordView,
    recordImpressions,
    setRating,
    removeTopic,
    getPaperMeta,
    scorePaper,
    getSummary,
    exportJson,
    importJson,
    resetAll,
  };
})();
