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
  let initialized = false;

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

  function dismissalTime(r) {
    const t = Date.parse(String((r && (r.updatedAt || r.dismissedAt)) || ""));
    return isNaN(t) ? 0 : t;
  }

  function mergeDismissals(a, b) {
    const map = new Map();
    const add = (list) => {
      (Array.isArray(list) ? list : []).forEach((r) => {
        if (!r || typeof r !== "object" || typeof r.key !== "string" || !r.key) return;
        const item = Object.assign({}, r);
        const prev = map.get(item.key);
        if (!prev) { map.set(item.key, item); return; }
        const ti = dismissalTime(item), tp = dismissalTime(prev);
        if (ti > tp) map.set(item.key, item);
        else if (ti === tp) {
          // Deterministic tie-break, independent of merge order.
          const ai = item.active !== false, ap = prev.active !== false;
          if (ai && !ap) map.set(item.key, item);
          else if (ai === ap && JSON.stringify(item) > JSON.stringify(prev)) map.set(item.key, item);
        }
      });
    };
    add(a);
    add(b);
    return Array.from(map.values()).sort((x, y) => x.key < y.key ? -1 : x.key > y.key ? 1 : 0);
  }

  function dismissalSignature(p) {
    p = p || {};
    let doi = String(p.doi || "").trim();
    try { doi = decodeURIComponent(doi); } catch (_) {}
    doi = doi.toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "").trim();
    let title = String(p.title || "").replace(/<[^>]*>/g, "");
    try { title = title.normalize("NFKC"); } catch (_) {}
    title = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    const id = p.id == null ? "" : String(p.id).trim();
    return { id: id, doi: doi, title: title };
  }

  let dismissalIndex = null;
  function sameDismissal(a, b) {
    if (a.doi && b.doi && a.doi === b.doi) return true;
    if (a.id && b.id && a.id === b.id) return true;
    // Distinct issues can reuse a generic title; different DOIs remain distinct
    // unless their IDs or DOIs identify the same paper.
    if (a.title && b.title && a.title === b.title) {
      return !(a.doi && b.doi && a.doi !== b.doi);
    }
    return false;
  }

  function getDismissalIndex() {
    if (dismissalIndex) return dismissalIndex;
    const idx = { id: new Map(), doi: new Map(), title: new Map() };
    (state.dismissed || []).forEach((r) => {
      if (r.active === false) return;
      const sig = dismissalSignature(r);
      ["id", "doi", "title"].forEach((k) => {
        if (!sig[k]) return;
        if (!idx[k].has(sig[k])) idx[k].set(sig[k], []);
        idx[k].get(sig[k]).push(sig);
      });
    });
    dismissalIndex = idx;
    return idx;
  }

  function isDismissed(paper) {
    if (!paper || !state.dismissed || !state.dismissed.length) return false;
    const sig = dismissalSignature(paper);
    const idx = getDismissalIndex();
    for (const k of ["doi", "id", "title"]) {
      if (!sig[k]) continue;
      const candidates = idx[k].get(sig[k]);
      if (candidates && candidates.some((r) => sameDismissal(r, sig))) return true;
    }
    return false;
  }

  function dismissalStamp() {
    let t = Date.now();
    (state.dismissed || []).forEach((r) => { t = Math.max(t, dismissalTime(r) + 1); });
    return new Date(t).toISOString();
  }

  function syncStoredDismissals(stored) {
    if (!stored || !Array.isArray(stored.dismissed)) return false;
    const before = JSON.stringify(state.dismissed || []);
    const merged = mergeDismissals(state.dismissed || [], stored.dismissed);
    state.dismissed = merged;
    const changed = before !== JSON.stringify(merged);
    if (changed || !dismissalIndex) dismissalIndex = null;
    return changed;
  }

  function notifyDismissals() {
    dismissalIndex = null;
    persist();
    try {
      window.dispatchEvent(new CustomEvent("pfz:state-changed", { detail: { key: LS_KEY } }));
    } catch (_) {}
  }

  function getDismissed() {
    return (state.dismissed || []).filter((r) => r.active !== false)
      .slice().sort((a, b) => {
        const ta = Date.parse(a.dismissedAt || a.updatedAt || "") || 0;
        const tb = Date.parse(b.dismissedAt || b.updatedAt || "") || 0;
        return tb - ta || dismissalTime(b) - dismissalTime(a) || (a.key < b.key ? -1 : 1);
      });
  }

  function dismissPaper(paper) {
    if (!paper) return false;
    syncStoredDismissals(lsGet());
    const sig = dismissalSignature(paper);
    const key = sig.doi ? "doi:" + sig.doi : sig.id ? "id:" + sig.id : sig.title ? "title:" + sig.title : "";
    if (!key) return false;
    const at = dismissalStamp();
    const list = (state.dismissed || []).slice();
    const record = {
      key: key,
      id: sig.id,
      doi: sig.doi,
      title: sig.title,
      dismissedAt: at,
      updatedAt: at,
      active: true,
    };
    const existing = list.findIndex((r) => r.key === key);
    if (existing >= 0) list[existing] = record;
    else list.push(record);
    state.dismissed = list;
    notifyDismissals();
    return true;
  }

  function undoLastDismissed() {
    syncStoredDismissals(lsGet());
    const last = getDismissed()[0];
    if (!last) return false;
    const at = dismissalStamp();
    const sig = dismissalSignature(last);
    state.dismissed = (state.dismissed || []).map((r) => {
      if (r.active !== false && (r.key === last.key || sameDismissal(sig, dismissalSignature(r)))) {
        return Object.assign({}, r, { active: false, updatedAt: at });
      }
      return r;
    });
    notifyDismissals();
    return true;
  }

  function restoreAllDismissed() {
    syncStoredDismissals(lsGet());
    if (!getDismissed().length) return false;
    const at = dismissalStamp();
    state.dismissed = (state.dismissed || []).map((r) =>
      r.active !== false ? Object.assign({}, r, { active: false, updatedAt: at }) : r
    );
    notifyDismissals();
    return true;
  }

  function sanitizeState(raw) {
    const base = emptyState();
    if (!raw || typeof raw !== "object") return base;
    base.updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : "";
    base.views = raw.views && typeof raw.views === "object" ? raw.views : {};
    base.ratings = raw.ratings && typeof raw.ratings === "object" ? raw.ratings : {};
    base.ignoredTopics = Array.isArray(raw.ignoredTopics) ? raw.ignoredTopics.filter((x) => typeof x === "string") : [];
    if (Array.isArray(raw.dismissed)) base.dismissed = mergeDismissals(raw.dismissed, []);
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
    syncStoredDismissals(lsGet());
    dismissalIndex = null;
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
      dismissalIndex = null;
      const latestLs = lsGet();
      const sources = [fromLs, fromIdb, latestLs].filter(Boolean);
      if (sources.some((s) => Array.isArray(s.dismissed))) {
        state.dismissed = sources.reduce((acc, s) => mergeDismissals(acc, s.dismissed || []), []);
      }
      initialized = true;
      // Self-heal missing mirror
      if (chosen) {
        if (!fromLs) lsSet(state);
        if (!fromIdb) idbSet(state);
        if (state.dismissed) {
          if (JSON.stringify((fromLs && fromLs.dismissed) || []) !== JSON.stringify(state.dismissed)) lsSet(state);
          if (fromIdb && JSON.stringify(fromIdb.dismissed || []) !== JSON.stringify(state.dismissed)) idbSet(state);
        }
      } else if (state.dismissed) {
        lsSet(state);
        idbSet(state);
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
    const previous = state.dismissed || [];
    state = sanitizeState(parsed);
    if (previous.length || state.dismissed) {
      state.dismissed = mergeDismissals(previous, state.dismissed || []);
    }
    persist();
    return getSummary();
  }

  function resetAll() {
    // Resetting reading history and ratings must not restore permanently dismissed papers.
    syncStoredDismissals(lsGet());
    const previous = state.dismissed;
    state = emptyState();
    if (previous) state.dismissed = previous;
    persist();
    return getSummary();
  }

  function receiveExternalDismissals(event) {
    if (!initialized) return;
    let changed = syncStoredDismissals(lsGet());
    const detail = event && event.type === "pfz:sync-applied" && event.detail;
    const cloud = detail && detail.modules && detail.modules.trackerPrefs;
    if (syncStoredDismissals(cloud)) changed = true;
    if (changed) window.dispatchEvent(new CustomEvent("pfz:tracker-dismissals-changed"));
  }
  window.addEventListener("pfz:sync-applied", receiveExternalDismissals);
  window.addEventListener("storage", (event) => {
    if (event.key === LS_KEY) receiveExternalDismissals(event);
  });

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
    isDismissed,
    dismissPaper,
    getDismissed,
    undoLastDismissed,
    restoreAllDismissed,
    mergeDismissals,
  };
})();
