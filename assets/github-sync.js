(function () {
  "use strict";

  if (window.PfzGitHubSync) return;

  const CONFIG_KEY = "pfz_gh_sync_config_v1";
  const DEVICE_KEY = "pfz_gh_sync_device_v1";
  const PDF_LINKS_KEY = "pfz_gh_pdf_links_v1";
  const STATE_PATH = "sync/state.json";
  const PDF_DIR = "pdfs";
  const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB
  const API_BASE = "https://api.github.com";

  // STRICTLY EXCLUDED keys (NEVER read, merged, or uploaded)
  const EXCLUDED_KEYS = new Set([
    "pfz_aw_api_store_v2",
    "pfz_aw_api_v1",
    "pfz_gh_sync_config_v1",
    "pfz_hotspot_trans_v1",
  ]);

  // Exact localStorage keys included in cross-device sync
  const SYNCED_LS_KEYS = new Set([
    "pfzhao_library_v1",
    "pfzhao_calls_saved_v1",
    "pfz_calls_deleted_v1",
    "pfz_ss_notes_v1",
    "pfz_ss_deleted_v1",
    "pfzhao_tracker_prefs_v1",
    "pfzhao_tools4science_v1",
    "pfzhao_tools4science_catalog_rev",
    "pfzhao_tools4science_view_v2",
    "pfz_aw_custom_terms_v1",
    "pfz_aw_prefs_v1",
    PDF_LINKS_KEY,
  ]);

  const DEFAULT_CONFIG = {
    owner: "pfzhao1991",
    repo: "pfzhao-private-sync",
    branch: "main",
    token: "",
    autoSync: true,
    verifiedPrivate: false,
    lastSyncAt: "",
  };

  let config = loadConfig();
  let syncing = false;
  let autoPushTimer = null;
  let suppressAutoHook = false;
  let currentTab = "state";
  let remotePdfs = [];
  let pendingBindTarget = null; // { key, label }
  let activeBlobUrl = null;
  let toastTimer = null;

  /* ---------------- Utilities ---------------- */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getDeviceId() {
    try {
      let id = localStorage.getItem(DEVICE_KEY);
      if (!id) {
        id = "dev_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now().toString(36);
        localStorage.setItem(DEVICE_KEY, id);
      }
      return id;
    } catch (_) {
      return "dev_ephemeral";
    }
  }

  function loadConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (!raw) return Object.assign({}, DEFAULT_CONFIG);
      const parsed = JSON.parse(raw);
      return Object.assign({}, DEFAULT_CONFIG, parsed && typeof parsed === "object" ? parsed : {});
    } catch (_) {
      return Object.assign({}, DEFAULT_CONFIG);
    }
  }

  function saveConfig(next) {
    config = Object.assign({}, DEFAULT_CONFIG, next);
    try {
      suppressAutoHook = true;
      localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    } catch (_) {
    } finally {
      suppressAutoHook = false;
    }
    updateTriggerUI();
  }

  function clearConfig() {
    config = Object.assign({}, DEFAULT_CONFIG);
    remotePdfs = [];
    pendingBindTarget = null;
    revokeActiveBlob();
    try {
      suppressAutoHook = true;
      localStorage.removeItem(CONFIG_KEY);
    } catch (_) {
    } finally {
      suppressAutoHook = false;
    }
    updateTriggerUI();
    injectContextualPdfButtons();
  }

  function isConnected() {
    return Boolean(config.token && config.owner && config.repo && config.verifiedPrivate === true);
  }

  function formatTime(iso) {
    if (!iso) return "尚未同步";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const pad = (n) => String(n).padStart(2, "0");
    return (
      d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds())
    );
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / (1024 * 1024)).toFixed(2) + " MB";
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    return uint8ToBase64(bytes);
  }

  function base64ToUtf8(b64) {
    const bytes = base64ToUint8(b64);
    return new TextDecoder("utf-8").decode(bytes);
  }

  function uint8ToBase64(bytes) {
    const chunk = 0x8000;
    const parts = [];
    for (let i = 0; i < bytes.length; i += chunk) {
      const sub = bytes.subarray(i, i + chunk);
      parts.push(String.fromCharCode.apply(null, sub));
    }
    return btoa(parts.join(""));
  }

  function base64ToUint8(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "");
    const bin = atob(clean);
    const len = bin.length;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function sanitizePdfFilename(name) {
    let base = String(name || "document.pdf").trim();
    base = base.replace(/[\\/:*?"<>|#%?]+/g, "_").replace(/\s+/g, "_").replace(/^_+|_+$/g, "");
    if (!base.toLowerCase().endsWith(".pdf")) base += ".pdf";
    if (base.length > 120) base = base.slice(0, 116) + ".pdf";
    return base || ("paper_" + Date.now() + ".pdf");
  }

  function encodeGitHubPath(path) {
    return String(path || "")
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
  }

  function paperKeyOf(p) {
    if (!p) return "";
    if (window.PfzApp && typeof window.PfzApp.paperKey === "function") {
      return window.PfzApp.paperKey(p);
    }
    if (p.doi) return "doi:" + String(p.doi).toLowerCase().replace(/^https?:\/\/doi\.org\//, "").trim();
    if (p.slug) return "slug:" + String(p.slug).toLowerCase().trim();
    const t = String(p.title || "").toLowerCase().replace(/[^a-z0-9一-鿿]+/g, "");
    return t ? "t:" + t.slice(0, 80) : "id:" + String(p.id || "");
  }

  function showToast(msg) {
    let el = document.getElementById("gh-sync-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "gh-sync-toast";
      el.className = "gh-sync-toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("is-show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-show"), 3200);
  }

  /* ---------------- Safe IndexedDB Helpers ---------------- */
  function idbOpen(dbName, storeName) {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("No IndexedDB"));
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; reject(new Error("IDB timeout")); }
      }, 900);
      try {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
        };
        req.onsuccess = () => {
          if (!settled) { settled = true; clearTimeout(timer); resolve(req.result); }
        };
        req.onerror = () => {
          if (!settled) { settled = true; clearTimeout(timer); reject(req.error); }
        };
        req.onblocked = () => {
          if (!settled) { settled = true; clearTimeout(timer); reject(new Error("IDB blocked")); }
        };
      } catch (err) {
        if (!settled) { settled = true; clearTimeout(timer); reject(err); }
      }
    });
  }

  async function idbGet(dbName, storeName, key) {
    try {
      const db = await idbOpen(dbName, storeName);
      return await new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, "readonly");
          const req = tx.objectStore(storeName).get(key);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch (_) {
          resolve(undefined);
        }
      });
    } catch (_) {
      return undefined;
    }
  }

  async function idbSet(dbName, storeName, key, val) {
    try {
      const db = await idbOpen(dbName, storeName);
      await new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, "readwrite");
          tx.objectStore(storeName).put(val, key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (_) {
          resolve(false);
        }
      });
    } catch (_) {}
  }

  function lsGetJson(key, fallback) {
    if (EXCLUDED_KEYS.has(key)) return fallback;
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function lsGetString(key, fallback) {
    if (EXCLUDED_KEYS.has(key)) return fallback;
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : v;
    } catch (_) {
      return fallback;
    }
  }

  function lsSetSilent(key, value, isRawString) {
    if (EXCLUDED_KEYS.has(key)) return;
    try {
      suppressAutoHook = true;
      if (value == null) localStorage.removeItem(key);
      else localStorage.setItem(key, isRawString ? String(value) : JSON.stringify(value));
    } catch (_) {
    } finally {
      suppressAutoHook = false;
    }
  }

  /* ---------------- Collect & Apply Local State ---------------- */
  async function collectLocalState() {
    const library = lsGetJson("pfzhao_library_v1", []);
    const callsSavedLs = lsGetJson("pfzhao_calls_saved_v1", null);
    const callsSavedIdb = await idbGet("pfzhao_calls_hub_db", "kv", "pfzhao_calls_saved_v1");
    const callsSaved = Array.isArray(callsSavedLs) ? callsSavedLs : (Array.isArray(callsSavedIdb) ? callsSavedIdb : []);

    const callsDelLs = lsGetJson("pfz_calls_deleted_v1", null);
    const callsDelIdb = await idbGet("pfzhao_calls_hub_db", "kv", "deleted_items");
    const callsDeleted = mergeCallsDeleted(callsDelLs, callsDelIdb);

    const ssNotesLs = lsGetJson("pfz_ss_notes_v1", null);
    const ssNotesIdb = await idbGet("pfzhao_social_science_db", "kv", "pfz_ss_notes_v1");
    const socialScienceNotes = mergeNotesArray(
      Array.isArray(ssNotesLs) ? ssNotesLs : [],
      Array.isArray(ssNotesIdb) ? ssNotesIdb : []
    );

    const ssDelLs = lsGetJson("pfz_ss_deleted_v1", null);
    const ssDelIdb = await idbGet("pfzhao_social_science_db", "kv", "pfz_ss_deleted_v1");
    const socialScienceDeleted = mergeStringUnion(
      Array.isArray(ssDelLs) ? ssDelLs : [],
      Array.isArray(ssDelIdb) ? ssDelIdb : []
    );

    const trackerLs = lsGetJson("pfzhao_tracker_prefs_v1", null);
    const trackerIdb = await idbGet("pfzhao_tracker_prefs_db", "kv", "prefs");
    const trackerPrefs = mergeTrackerPrefs(trackerLs, trackerIdb);

    const toolsTree = lsGetJson("pfzhao_tools4science_v1", null);
    const toolsCatalogRev = lsGetString("pfzhao_tools4science_catalog_rev", null);
    const toolsView = lsGetString("pfzhao_tools4science_view_v2", null);

    const academicTerms = lsGetJson("pfz_aw_custom_terms_v1", []);
    const academicPrefs = lsGetJson("pfz_aw_prefs_v1", null);

    const pdfBindings = lsGetJson(PDF_LINKS_KEY, {});

    return {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      deviceId: getDeviceId(),
      modules: {
        library: Array.isArray(library) ? library : [],
        callsSaved,
        callsDeleted,
        socialScienceNotes,
        socialScienceDeleted,
        trackerPrefs,
        toolsTree,
        toolsCatalogRev,
        toolsView,
        academicTerms: Array.isArray(academicTerms) ? academicTerms : [],
        academicPrefs,
        pdfBindings: pdfBindings && typeof pdfBindings === "object" ? pdfBindings : {},
        pdfIndex: remotePdfs.map((f) => ({
          path: f.path,
          name: f.name,
          size: f.size,
          sha: f.sha,
        })),
      },
    };
  }

  async function applyStateLocally(stateObj) {
    const m = (stateObj && stateObj.modules) || {};
    if (Array.isArray(m.library)) {
      lsSetSilent("pfzhao_library_v1", m.library, false);
    }
    if (Array.isArray(m.callsSaved)) {
      lsSetSilent("pfzhao_calls_saved_v1", m.callsSaved, false);
      await idbSet("pfzhao_calls_hub_db", "kv", "pfzhao_calls_saved_v1", m.callsSaved);
    }
    if (m.callsDeleted && typeof m.callsDeleted === "object") {
      lsSetSilent("pfz_calls_deleted_v1", m.callsDeleted, false);
      await idbSet("pfzhao_calls_hub_db", "kv", "deleted_items", m.callsDeleted);
    }
    if (Array.isArray(m.socialScienceNotes)) {
      lsSetSilent("pfz_ss_notes_v1", m.socialScienceNotes, false);
      await idbSet("pfzhao_social_science_db", "kv", "pfz_ss_notes_v1", m.socialScienceNotes);
    }
    if (Array.isArray(m.socialScienceDeleted)) {
      lsSetSilent("pfz_ss_deleted_v1", m.socialScienceDeleted, false);
      await idbSet("pfzhao_social_science_db", "kv", "pfz_ss_deleted_v1", m.socialScienceDeleted);
    }
    if (m.trackerPrefs && typeof m.trackerPrefs === "object") {
      lsSetSilent("pfzhao_tracker_prefs_v1", m.trackerPrefs, false);
      await idbSet("pfzhao_tracker_prefs_db", "kv", "prefs", m.trackerPrefs);
    }
    if (m.toolsTree && typeof m.toolsTree === "object") {
      lsSetSilent("pfzhao_tools4science_v1", m.toolsTree, false);
    }
    if (m.toolsCatalogRev != null) {
      lsSetSilent("pfzhao_tools4science_catalog_rev", m.toolsCatalogRev, true);
    }
    if (m.toolsView != null) {
      lsSetSilent("pfzhao_tools4science_view_v2", m.toolsView, true);
    }
    if (Array.isArray(m.academicTerms)) {
      lsSetSilent("pfz_aw_custom_terms_v1", m.academicTerms, false);
    }
    if (m.academicPrefs && typeof m.academicPrefs === "object") {
      lsSetSilent("pfz_aw_prefs_v1", m.academicPrefs, false);
    }
    if (m.pdfBindings && typeof m.pdfBindings === "object") {
      lsSetSilent(PDF_LINKS_KEY, m.pdfBindings, false);
    }

    // Notify live page UI
    if (window.PfzApp && typeof window.PfzApp.refreshLibraryUI === "function") {
      try { window.PfzApp.refreshLibraryUI(); } catch (_) {}
    }
    window.dispatchEvent(new CustomEvent("pfz:sync-applied", { detail: stateObj }));
    injectContextualPdfButtons();
  }

  /* ---------------- Safe Bidirectional Merge ---------------- */
  function tsOf(obj) {
    if (!obj) return 0;
    const raw = obj.updatedAt || obj.updated_at || obj.at || obj.addedAt || obj.createdAt || 0;
    if (typeof raw === "number") return raw;
    const t = Date.parse(String(raw));
    return isNaN(t) ? 0 : t;
  }

  function mergeStringUnion(a, b) {
    const out = [];
    const seen = new Set();
    const add = (x) => {
      if (x == null) return;
      const k = typeof x === "string" ? x : JSON.stringify(x);
      if (!k || seen.has(k)) return;
      seen.add(k);
      out.push(x);
    };
    (Array.isArray(a) ? a : []).forEach(add);
    (Array.isArray(b) ? b : []).forEach(add);
    return out;
  }

  function mergeLibrary(localArr, remoteArr) {
    const map = new Map();
    const put = (item) => {
      if (!item || typeof item !== "object") return;
      const k = paperKeyOf(item);
      if (!k) return;
      const prev = map.get(k);
      if (!prev) {
        map.set(k, Object.assign({}, item));
        return;
      }
      const newer = tsOf(item) >= tsOf(prev) ? item : prev;
      const older = newer === item ? prev : item;
      const tags = mergeStringUnion(older.tags || [], newer.tags || []);
      const note = (newer.note && String(newer.note).trim()) ? newer.note : (older.note || "");
      map.set(k, Object.assign({}, older, newer, { tags, note }));
    };
    (Array.isArray(remoteArr) ? remoteArr : []).forEach(put);
    (Array.isArray(localArr) ? localArr : []).forEach(put);
    return Array.from(map.values());
  }

  function mergeCallsDeleted(a, b) {
    const recA = (a && Array.isArray(a.records)) ? a.records : [];
    const recB = (b && Array.isArray(b.records)) ? b.records : [];
    const seen = new Set();
    const merged = [];
    const pushRec = (r) => {
      if (!r || !Array.isArray(r.keys) || !r.keys.length) return;
      const sig = r.keys.slice().sort().join("|");
      if (seen.has(sig)) return;
      seen.add(sig);
      merged.push({
        keys: r.keys.slice(),
        title: r.title || "",
        kind: r.kind || "item",
        at: r.at || Date.now(),
      });
    };
    recB.forEach(pushRec);
    recA.forEach(pushRec);
    return {
      v: 1,
      updatedAt: Math.max((a && a.updatedAt) || 0, (b && b.updatedAt) || 0, Date.now()),
      records: merged,
    };
  }

  function mergeNotesArray(localArr, remoteArr) {
    const map = new Map();
    const put = (n) => {
      if (!n || typeof n !== "object") return;
      const id = String(n.id || n.url || n.title || "");
      if (!id) return;
      const prev = map.get(id);
      if (!prev || tsOf(n) >= tsOf(prev)) {
        map.set(id, Object.assign({}, n));
      }
    };
    (Array.isArray(remoteArr) ? remoteArr : []).forEach(put);
    (Array.isArray(localArr) ? localArr : []).forEach(put);
    return Array.from(map.values()).sort((x, y) => tsOf(y) - tsOf(x));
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

  function mergeTrackerPrefs(a, b) {
    if (!a && !b) return null;
    const x = a && typeof a === "object" ? a : {};
    const y = b && typeof b === "object" ? b : {};
    const views = Object.assign({}, y.views || {});
    Object.keys(x.views || {}).forEach((k) => {
      const vx = x.views[k];
      const vy = views[k];
      if (!vy) { views[k] = vx; return; }
      if (typeof vx === "object" && typeof vy === "object") {
        views[k] = {
          count: Math.max(Number(vx.count || 0), Number(vy.count || 0)),
          lastSeen: Math.max(Number(vx.lastSeen || 0), Number(vy.lastSeen || 0)),
        };
      } else {
        views[k] = vx;
      }
    });
    const ratings = Object.assign({}, y.ratings || {});
    Object.keys(x.ratings || {}).forEach((k) => {
      const rx = x.ratings[k];
      const ry = ratings[k];
      if (!ry || tsOf(rx) >= tsOf(ry)) ratings[k] = rx;
    });
    const newer = tsOf(x) >= tsOf(y) ? x : y;
    const older = newer === x ? y : x;
    const merged = {
      version: 1,
      updatedAt: new Date(Math.max(tsOf(x), tsOf(y), Date.now())).toISOString(),
      views,
      ratings,
      topicWeights: Object.assign({}, older.topicWeights || {}, newer.topicWeights || {}),
      journalWeights: Object.assign({}, older.journalWeights || {}, newer.journalWeights || {}),
      ignoredTopics: mergeStringUnion(older.ignoredTopics || [], newer.ignoredTopics || []),
    };
    if (Array.isArray(x.dismissed) || Array.isArray(y.dismissed)) {
      merged.dismissed = mergeDismissals(x.dismissed, y.dismissed);
    }
    return merged;
  }

  function mergeAcademicTerms(localArr, remoteArr) {
    const map = new Map();
    const put = (t) => {
      if (!t || !t.zh || !t.en) return;
      map.set(t.zh + "||" + t.en, t);
    };
    (Array.isArray(remoteArr) ? remoteArr : []).forEach(put);
    (Array.isArray(localArr) ? localArr : []).forEach(put);
    return Array.from(map.values());
  }

  function mergePdfBindings(localMap, remoteMap) {
    const out = Object.assign({}, remoteMap && typeof remoteMap === "object" ? remoteMap : {});
    if (localMap && typeof localMap === "object") {
      Object.keys(localMap).forEach((k) => {
        const lv = localMap[k];
        const rv = out[k];
        if (!rv || tsOf(lv) >= tsOf(rv)) out[k] = lv;
      });
    }
    return out;
  }

  function mergeStates(localState, remoteState) {
    const lm = (localState && localState.modules) || {};
    const rm = (remoteState && remoteState.modules) || {};
    const localNewer = tsOf(localState) >= tsOf(remoteState);

    let toolsTree = null;
    if (lm.toolsTree && rm.toolsTree) {
      toolsTree = localNewer ? lm.toolsTree : rm.toolsTree;
    } else {
      toolsTree = lm.toolsTree || rm.toolsTree || null;
    }

    return {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      deviceId: getDeviceId(),
      modules: {
        library: mergeLibrary(lm.library, rm.library),
        callsSaved: mergeStringUnion(lm.callsSaved, rm.callsSaved),
        callsDeleted: mergeCallsDeleted(lm.callsDeleted, rm.callsDeleted),
        socialScienceNotes: mergeNotesArray(lm.socialScienceNotes, rm.socialScienceNotes),
        socialScienceDeleted: mergeStringUnion(lm.socialScienceDeleted, rm.socialScienceDeleted),
        trackerPrefs: mergeTrackerPrefs(lm.trackerPrefs, rm.trackerPrefs),
        toolsTree,
        toolsCatalogRev: localNewer ? (lm.toolsCatalogRev || rm.toolsCatalogRev || null) : (rm.toolsCatalogRev || lm.toolsCatalogRev || null),
        toolsView: localNewer ? (lm.toolsView || rm.toolsView || null) : (rm.toolsView || lm.toolsView || null),
        academicTerms: mergeAcademicTerms(lm.academicTerms, rm.academicTerms),
        academicPrefs: localNewer ? (lm.academicPrefs || rm.academicPrefs || null) : (rm.academicPrefs || lm.academicPrefs || null),
        pdfBindings: mergePdfBindings(lm.pdfBindings, rm.pdfBindings),
        pdfIndex: Array.isArray(lm.pdfIndex) && lm.pdfIndex.length ? lm.pdfIndex : (Array.isArray(rm.pdfIndex) ? rm.pdfIndex : []),
      },
    };
  }

  /* ---------------- GitHub REST API Client ---------------- */
  async function ghFetch(path, opts) {
    const o = opts || {};
    const token = o.token != null ? o.token : config.token;
    if (!token) throw new Error("未配置 GitHub 令牌");
    const headers = Object.assign(
      {
        Authorization: "Bearer " + token,
        Accept: o.accept || "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      o.headers || {}
    );
    const res = await fetch(API_BASE + path, {
      method: o.method || "GET",
      headers,
      body: o.body,
      cache: "no-store",
    });
    return res;
  }

  async function verifyPrivateRepo(owner, repo, token) {
    const res = await ghFetch("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo), { token });
    if (res.status === 401) throw new Error("令牌无效或已过期（HTTP 401）。请重新生成 Fine-grained PAT。");
    if (res.status === 403) throw new Error("令牌权限不足（HTTP 403）。请确认已授予该仓库 Contents: Read and write。");
    if (res.status === 404) throw new Error("未找到仓库 " + owner + "/" + repo + "，或令牌未勾选该仓库。");
    if (!res.ok) throw new Error("GitHub 验证失败（HTTP " + res.status + "）");
    const data = await res.json();
    if (data.private !== true) {
      const err = new Error("检测到目标仓库为公开仓库，已禁止同步以防隐私泄露！请仅使用私有仓库。");
      err.code = "PUBLIC_REPO_BLOCKED";
      throw err;
    }
    return data;
  }

  async function readRemoteStateFile() {
    const url =
      "/repos/" + encodeURIComponent(config.owner) + "/" + encodeURIComponent(config.repo) +
      "/contents/" + encodeGitHubPath(STATE_PATH) + "?ref=" + encodeURIComponent(config.branch || "main");
    const res = await ghFetch(url);
    if (res.status === 404) return { exists: false, sha: null, data: null };
    if (!res.ok) throw new Error("读取云端状态失败（HTTP " + res.status + "）");
    const json = await res.json();
    let text = "";
    if (json.content) {
      text = base64ToUtf8(json.content);
    } else if (json.sha) {
      const blobRes = await ghFetch(
        "/repos/" + encodeURIComponent(config.owner) + "/" + encodeURIComponent(config.repo) +
        "/git/blobs/" + encodeURIComponent(json.sha)
      );
      if (!blobRes.ok) throw new Error("读取云端 Blob 失败（HTTP " + blobRes.status + "）");
      const blobJson = await blobRes.json();
      text = base64ToUtf8(blobJson.content || "");
    }
    let parsed = null;
    try { parsed = JSON.parse(text); } catch (_) { parsed = null; }
    return { exists: true, sha: json.sha || null, data: parsed };
  }

  async function writeRemoteStateFile(stateObj, sha, commitMsg) {
    // Safety assertion: verify no excluded keys leaked into payload
    const serialized = JSON.stringify(stateObj, null, 2) + "\n";
    if (serialized.includes("pfz_aw_api_store_v2") || serialized.includes("github_pat_")) {
      throw new Error("安全拦截：检测到敏感凭证字段，已取消上传。");
    }
    const payload = {
      message: commitMsg || ("sync: update state " + new Date().toISOString()),
      content: utf8ToBase64(serialized),
      branch: config.branch || "main",
    };
    if (sha) payload.sha = sha;
    const url =
      "/repos/" + encodeURIComponent(config.owner) + "/" + encodeURIComponent(config.repo) +
      "/contents/" + encodeGitHubPath(STATE_PATH);
    const res = await ghFetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let detail = "";
      try { const j = await res.json(); detail = j.message ? "：" + j.message : ""; } catch (_) {}
      throw new Error("推送云端状态失败（HTTP " + res.status + detail + "）");
    }
    return await res.json();
  }

  async function ensureVerifiedPrivateBeforeWrite() {
    if (!config.token) throw new Error("请先配置并验证 GitHub 私有仓库令牌");
    await verifyPrivateRepo(config.owner, config.repo, config.token);
  }

  /* ---------------- Sync Operations ---------------- */
  async function runSync(mode, silent) {
    if (!isConnected()) {
      if (!silent) showModalAlert("danger", "请先输入并验证私有仓库访问令牌。");
      return false;
    }
    if (syncing) return false;
    syncing = true;
    updateTriggerUI("syncing");
    try {
      await ensureVerifiedPrivateBeforeWrite();
      const localState = await collectLocalState();
      const remote = await readRemoteStateFile();

      let finalState = localState;
      if (mode === "pull") {
        if (!remote.exists || !remote.data) {
          throw new Error("云端尚无同步记录（sync/state.json 为空）");
        }
        finalState = remote.data;
        await applyStateLocally(finalState);
      } else if (mode === "push") {
        await writeRemoteStateFile(localState, remote.sha, "sync: push local state");
      } else {
        // Bidirectional safe merge (default)
        finalState = remote.exists && remote.data ? mergeStates(localState, remote.data) : localState;
        // Preserve dismissals or undo actions made while the remote state was loading.
        const currentTracker = lsGetJson("pfzhao_tracker_prefs_v1", null);
        if (currentTracker && Array.isArray(currentTracker.dismissed) && finalState.modules) {
          if (finalState.modules.trackerPrefs) {
            finalState.modules.trackerPrefs.dismissed = mergeDismissals(
              finalState.modules.trackerPrefs.dismissed, currentTracker.dismissed
            );
          } else {
            finalState.modules.trackerPrefs = currentTracker;
          }
        }
        await applyStateLocally(finalState);
        await writeRemoteStateFile(finalState, remote.sha, "sync: bidirectional merge");
      }

      saveConfig(Object.assign({}, config, {
        verifiedPrivate: true,
        lastSyncAt: new Date().toISOString(),
      }));
      refreshModalStats();
      if (!silent) {
        const label = mode === "pull" ? "已从私有云拉取最新状态" : (mode === "push" ? "已推送本机状态至私有云" : "双向同步完成（本地与云端已合并）");
        showModalAlert("ok", label + " · " + formatTime(config.lastSyncAt));
        showToast(label);
      }
      return true;
    } catch (err) {
      updateTriggerUI("error");
      const msg = err && err.message ? err.message : String(err);
      if (!silent) showModalAlert("danger", msg);
      return false;
    } finally {
      syncing = false;
      updateTriggerUI();
    }
  }

  /* ---------------- Private PDF Operations ---------------- */
  async function listRemotePdfs() {
    if (!isConnected()) { remotePdfs = []; return []; }
    const url =
      "/repos/" + encodeURIComponent(config.owner) + "/" + encodeURIComponent(config.repo) +
      "/contents/" + encodeGitHubPath(PDF_DIR) + "?ref=" + encodeURIComponent(config.branch || "main");
    const res = await ghFetch(url);
    if (res.status === 404) {
      remotePdfs = [];
      return [];
    }
    if (!res.ok) throw new Error("获取私有 PDF 列表失败（HTTP " + res.status + "）");
    const data = await res.json();
    const list = Array.isArray(data)
      ? data.filter((f) => f && f.type === "file" && /\.pdf$/i.test(f.name || ""))
      : [];
    remotePdfs = list.map((f) => ({
      name: f.name,
      path: f.path,
      size: f.size || 0,
      sha: f.sha || "",
    }));
    return remotePdfs;
  }

  async function uploadPrivatePdf(file, bindTarget) {
    if (!isConnected()) throw new Error("请先连接私有仓库");
    if (!file) throw new Error("未选择文件");
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
      throw new Error("仅支持上传 .pdf 格式文件");
    }
    if (file.size > MAX_PDF_BYTES) {
      throw new Error("文件超过 25 MB 限制（当前 " + formatBytes(file.size) + "），建议仅将核心精读 PDF 存入私有云。");
    }
    await ensureVerifiedPrivateBeforeWrite();

    const safeName = sanitizePdfFilename(file.name);
    const path = PDF_DIR + "/" + safeName;

    // Check existing file sha if overwriting
    let existingSha = null;
    try {
      const checkRes = await ghFetch(
        "/repos/" + encodeURIComponent(config.owner) + "/" + encodeURIComponent(config.repo) +
        "/contents/" + encodeGitHubPath(path) + "?ref=" + encodeURIComponent(config.branch || "main")
      );
      if (checkRes.ok) {
        const j = await checkRes.json();
        existingSha = j.sha || null;
      }
    } catch (_) {}

    const buf = await file.arrayBuffer();
    const b64 = uint8ToBase64(new Uint8Array(buf));
    const body = {
      message: "pdf: upload " + safeName,
      content: b64,
      branch: config.branch || "main",
    };
    if (existingSha) body.sha = existingSha;

    const putRes = await ghFetch(
      "/repos/" + encodeURIComponent(config.owner) + "/" + encodeURIComponent(config.repo) +
      "/contents/" + encodeGitHubPath(path),
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    if (!putRes.ok) {
      let detail = "";
      try { const j = await putRes.json(); detail = j.message ? "：" + j.message : ""; } catch (_) {}
      throw new Error("上传 PDF 失败（HTTP " + putRes.status + detail + "）");
    }
    const putJson = await putRes.json();
    const newSha = (putJson && putJson.content && putJson.content.sha) || "";

    // Update binding if target specified
    if (bindTarget && bindTarget.key) {
      const links = lsGetJson(PDF_LINKS_KEY, {});
      links[bindTarget.key] = {
        path,
        name: safeName,
        size: file.size,
        sha: newSha,
        label: bindTarget.label || "",
        updatedAt: new Date().toISOString(),
      };
      lsSetSilent(PDF_LINKS_KEY, links, false);
    }

    await listRemotePdfs();
    await runSync("both", true);
    injectContextualPdfButtons();
    return { path, name: safeName, size: file.size, sha: newSha };
  }

  async function fetchPrivatePdfBlob(pdfItem) {
    if (!isConnected()) throw new Error("请先连接私有仓库");
    const path = pdfItem.path || (PDF_DIR + "/" + pdfItem.name);
    let sha = pdfItem.sha || "";

    // Strategy 1: If file size > 1 MB and sha is known, Git Blobs API is super reliable
    // Strategy 2: Contents API with raw media type works for 0-100 MB directly
    const rawUrl =
      "/repos/" + encodeURIComponent(config.owner) + "/" + encodeURIComponent(config.repo) +
      "/contents/" + encodeGitHubPath(path) + "?ref=" + encodeURIComponent(config.branch || "main");

    try {
      const rawRes = await ghFetch(rawUrl, { accept: "application/vnd.github.raw" });
      if (rawRes.ok) {
        const ct = (rawRes.headers.get("content-type") || "").toLowerCase();
        // If server/mock returned raw binary (not JSON metadata)
        if (!ct.includes("application/json")) {
          const buf = await rawRes.arrayBuffer();
          return new Blob([buf], { type: "application/pdf" });
        }
        // If JSON returned (e.g. small file or mock returning Contents JSON)
        const json = await rawRes.json();
        if (json && json.content) {
          return new Blob([base64ToUint8(json.content)], { type: "application/pdf" });
        }
        if (json && json.sha) sha = json.sha;
      }
    } catch (_) {}

    // Fallback: Git Blobs API (handles 1-25 MB PDFs cleanly even when Contents API omits content)
    if (!sha) {
      const metaRes = await ghFetch(rawUrl);
      if (metaRes.ok) {
        const meta = await metaRes.json();
        if (meta && meta.content) {
          return new Blob([base64ToUint8(meta.content)], { type: "application/pdf" });
        }
        sha = (meta && meta.sha) || "";
      }
    }
    if (!sha) throw new Error("无法获取 PDF 文件 SHA，文件可能已被删除。");

    const blobRes = await ghFetch(
      "/repos/" + encodeURIComponent(config.owner) + "/" + encodeURIComponent(config.repo) +
      "/git/blobs/" + encodeURIComponent(sha)
    );
    if (!blobRes.ok) throw new Error("拉取私有 PDF 内容失败（HTTP " + blobRes.status + "）");
    const blobJson = await blobRes.json();
    if (!blobJson || !blobJson.content) throw new Error("私有 PDF 内容为空");
    return new Blob([base64ToUint8(blobJson.content)], { type: "application/pdf" });
  }

  function revokeActiveBlob() {
    if (activeBlobUrl) {
      try { URL.revokeObjectURL(activeBlobUrl); } catch (_) {}
      activeBlobUrl = null;
    }
  }

  async function openPrivatePdfViewer(pdfItem) {
    showToast("正在从私有仓库解密拉取 PDF...");
    try {
      const blob = await fetchPrivatePdfBlob(pdfItem);
      revokeActiveBlob();
      activeBlobUrl = URL.createObjectURL(blob);
      ensureViewerDom();
      const backdrop = document.getElementById("gh-pdf-viewer-backdrop");
      const titleEl = document.getElementById("gh-pdf-viewer-title");
      const frame = document.getElementById("gh-pdf-viewer-frame");
      const openTabBtn = document.getElementById("gh-pdf-viewer-newtab");
      const dlBtn = document.getElementById("gh-pdf-viewer-dl");
      titleEl.textContent = pdfItem.name || pdfItem.path;
      frame.src = activeBlobUrl;
      openTabBtn.onclick = () => window.open(activeBlobUrl, "_blank", "noopener");
      dlBtn.onclick = () => {
        const a = document.createElement("a");
        a.href = activeBlobUrl;
        a.download = pdfItem.name || "document.pdf";
        a.click();
      };
      backdrop.hidden = false;
    } catch (err) {
      showToast("打开私有 PDF 失败：" + (err.message || err));
      showModalAlert("danger", "打开私有 PDF 失败：" + (err.message || err));
    }
  }

  async function downloadPrivatePdf(pdfItem) {
    showToast("正在下载私有 PDF...");
    try {
      const blob = await fetchPrivatePdfBlob(pdfItem);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = pdfItem.name || "document.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      showToast("下载失败：" + (err.message || err));
    }
  }

  async function deletePrivatePdf(pdfItem) {
    if (!isConnected()) return;
    if (!confirm("确定从私有仓库永久删除「" + pdfItem.name + "」？此操作不可撤销。")) return;
    try {
      await ensureVerifiedPrivateBeforeWrite();
      const delRes = await ghFetch(
        "/repos/" + encodeURIComponent(config.owner) + "/" + encodeURIComponent(config.repo) +
        "/contents/" + encodeGitHubPath(pdfItem.path),
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: "pdf: delete " + pdfItem.name,
            sha: pdfItem.sha,
            branch: config.branch || "main",
          }),
        }
      );
      if (!delRes.ok) throw new Error("删除失败（HTTP " + delRes.status + "）");

      // Clean any bindings referencing this path
      const links = lsGetJson(PDF_LINKS_KEY, {});
      let changed = false;
      Object.keys(links).forEach((k) => {
        if (links[k] && links[k].path === pdfItem.path) {
          delete links[k];
          changed = true;
        }
      });
      if (changed) lsSetSilent(PDF_LINKS_KEY, links, false);

      await listRemotePdfs();
      renderPdfList();
      await runSync("both", true);
      injectContextualPdfButtons();
      showToast("已删除私有 PDF：" + pdfItem.name);
    } catch (err) {
      showModalAlert("danger", err.message || String(err));
    }
  }

  /* ---------------- UI Injection: Header Trigger & Modal ---------------- */
  function injectHeaderTrigger() {
    if (document.getElementById("gh-sync-trigger")) return;
    const right = document.querySelector(".top-bar__right, .masthead-bar__right") || (document.getElementById("theme-toggle") && document.getElementById("theme-toggle").parentElement);
    if (!right) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "gh-sync-trigger";
    btn.className = "gh-sync-trigger";
    btn.title = "GitHub 私有云同步与私有 PDF";
    btn.setAttribute("aria-label", "GitHub 私有云同步");
    btn.innerHTML = '<span class="gh-sync-dot" aria-hidden="true"></span><span class="gh-sync-label">私有同步</span>';
    btn.addEventListener("click", () => openModal("state"));
    const themeBtn = document.getElementById("theme-toggle");
    if (themeBtn && themeBtn.parentNode === right) {
      right.insertBefore(btn, themeBtn.nextSibling);
    } else {
      right.insertBefore(btn, right.firstChild);
    }
    updateTriggerUI();
  }

  function updateTriggerUI(forceState) {
    const btn = document.getElementById("gh-sync-trigger");
    if (!btn) return;
    btn.classList.remove("is-connected", "is-syncing", "is-error");
    const lbl = btn.querySelector(".gh-sync-label");
    if (forceState === "syncing") {
      btn.classList.add("is-syncing");
      if (lbl) lbl.textContent = "同步中…";
    } else if (forceState === "error") {
      btn.classList.add("is-error");
      if (lbl) lbl.textContent = "同步异常";
    } else if (isConnected()) {
      btn.classList.add("is-connected");
      if (lbl) lbl.textContent = "私有云已连";
    } else {
      if (lbl) lbl.textContent = "私有同步";
    }
  }

  function ensureModalDom() {
    if (document.getElementById("gh-sync-backdrop")) return;
    const div = document.createElement("div");
    div.id = "gh-sync-backdrop";
    div.className = "gh-sync-backdrop";
    div.hidden = true;
    div.innerHTML =
      '<div class="gh-sync-modal" role="dialog" aria-modal="true" aria-labelledby="gh-sync-title">' +
        '<div class="gh-sync-modal__header">' +
          '<div class="gh-sync-modal__title-wrap">' +
            '<h2 class="gh-sync-modal__title" id="gh-sync-title">GitHub 私有云同步与私有 PDF</h2>' +
            '<p class="gh-sync-modal__sub">公私仓库严格分离 · 仅您本人持令牌可读写，公开访客零可见</p>' +
          '</div>' +
          '<button type="button" class="gh-sync-close" id="gh-sync-close" aria-label="关闭同步面板">&times;</button>' +
        '</div>' +
        '<div class="gh-sync-modal__body">' +
          '<div id="gh-sync-alert" class="gh-sync-alert gh-sync-alert--info" hidden></div>' +
          '<section class="gh-sync-conn">' +
            '<div class="gh-sync-conn__head">' +
              '<strong>私有仓库连接配置</strong>' +
              '<span class="gh-sync-badge" id="gh-sync-conn-badge">未连接（公开访客模式）</span>' +
            '</div>' +
            '<div class="gh-sync-grid">' +
              '<div class="gh-sync-field"><label for="gh-sync-owner">GitHub 用户名</label><input id="gh-sync-owner" type="text" autocomplete="off"></div>' +
              '<div class="gh-sync-field"><label for="gh-sync-repo">私有同步仓库名</label><input id="gh-sync-repo" type="text" autocomplete="off"></div>' +
              '<div class="gh-sync-field"><label for="gh-sync-branch">分支</label><input id="gh-sync-branch" type="text" autocomplete="off"></div>' +
            '</div>' +
            '<div class="gh-sync-field">' +
              '<label for="gh-sync-token">细粒度访问令牌（Fine-grained PAT，仅保存于本机浏览器，绝不上传）</label>' +
              '<input id="gh-sync-token" type="password" placeholder="github_pat_..." autocomplete="new-password">' +
            '</div>' +
            '<div class="gh-sync-conn__actions">' +
              '<button type="button" class="gh-sync-btn gh-sync-btn--primary" id="gh-sync-verify-btn">验证并保存令牌</button>' +
              '<button type="button" class="gh-sync-btn gh-sync-btn--danger" id="gh-sync-logout-btn">退出并清除本机令牌</button>' +
            '</div>' +
            '<details class="gh-sync-guide">' +
              '<summary>3 步生成最小权限细粒度令牌（仅限读写本私有仓库）</summary>' +
              '<ol>' +
                '<li>打开 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub Fine-grained PAT 创建页</a>，填写名称（如 <code>pfzhao-site-sync</code>）与有效期。</li>' +
                '<li>在 <strong>Repository access</strong> 选择 <code>Only select repositories</code>，仅勾选 <code>pfzhao1991/pfzhao-private-sync</code>（私有仓库）。</li>' +
                '<li>在 <strong>Permissions → Repository permissions</strong> 将 <code>Contents</code> 设为 <code>Read and write</code>，点击 Generate token 后粘贴到上方输入框即可。</li>' +
              '</ol>' +
            '</details>' +
          '</section>' +

          '<div class="gh-sync-tabs" role="tablist">' +
            '<button type="button" class="gh-sync-tab is-active" data-gh-tab="state" role="tab">状态同步</button>' +
            '<button type="button" class="gh-sync-tab" data-gh-tab="pdfs" role="tab">私有 PDF 云库</button>' +
          '</div>' +

          '<div id="gh-tab-state">' +
            '<div class="gh-sync-stats" id="gh-sync-stats"></div>' +
            '<div class="gh-sync-actions">' +
              '<button type="button" class="gh-sync-btn gh-sync-btn--primary" id="gh-sync-both-btn">立即双向同步</button>' +
              '<button type="button" class="gh-sync-btn" id="gh-sync-pull-btn">仅从云端拉取</button>' +
              '<button type="button" class="gh-sync-btn" id="gh-sync-push-btn">仅推送到云端</button>' +
            '</div>' +
            '<div class="gh-sync-toggle-row">' +
              '<label><input type="checkbox" id="gh-sync-auto-chk"> 打开页面时自动拉取 &amp; 改动自动同步</label>' +
              '<span class="gh-sync-meta-line" id="gh-sync-last-time">最近同步：尚未同步</span>' +
            '</div>' +
            '<div class="gh-sync-alert gh-sync-alert--info" style="margin-bottom:0;">' +
              '<strong>隐私与安全边界：</strong>出于安全考虑，AI API Key（<code>pfz_aw_api_store_v2</code>）与本机 GitHub 令牌仅保留在本机浏览器，不随同步文件上传；本机文件夹句柄亦仅留本机。' +
            '</div>' +
          '</div>' +

          '<div id="gh-tab-pdfs" hidden>' +
            '<div id="gh-pdf-bind-banner" class="gh-sync-alert gh-sync-alert--ok" hidden></div>' +
            '<div class="gh-pdf-drop" id="gh-pdf-drop">' +
              '<p class="gh-pdf-drop__title">点击选择或拖拽 PDF 文件上传至私有仓库 <code>pdfs/</code></p>' +
              '<p class="gh-pdf-drop__hint">单文件上限 25 MB · 仅存私有仓库，站内凭令牌临时解密预览，无公开直链</p>' +
              '<input type="file" id="gh-pdf-file-input" accept="application/pdf,.pdf" hidden>' +
            '</div>' +
            '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
              '<strong style="font-size:13.5px;">私有云 PDF 列表</strong>' +
              '<button type="button" class="gh-sync-btn gh-sync-btn--sm" id="gh-pdf-refresh-btn">刷新列表</button>' +
            '</div>' +
            '<div class="gh-pdf-list" id="gh-pdf-list"><p class="gh-sync-meta-line">连接私有仓库后可查看与管理私有 PDF。</p></div>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(div);

    // Events
    document.getElementById("gh-sync-close").addEventListener("click", closeModal);
    div.addEventListener("click", (e) => { if (e.target === div) closeModal(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const vb = document.getElementById("gh-pdf-viewer-backdrop");
        if (vb && !vb.hidden) closeViewer();
        else if (!div.hidden) closeModal();
      }
    });

    div.querySelectorAll("[data-gh-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-gh-tab")));
    });

    document.getElementById("gh-sync-verify-btn").addEventListener("click", handleVerifyAndSave);
    document.getElementById("gh-sync-logout-btn").addEventListener("click", handleLogout);
    document.getElementById("gh-sync-both-btn").addEventListener("click", () => runSync("both", false));
    document.getElementById("gh-sync-pull-btn").addEventListener("click", () => runSync("pull", false));
    document.getElementById("gh-sync-push-btn").addEventListener("click", () => runSync("push", false));
    document.getElementById("gh-sync-auto-chk").addEventListener("change", (e) => {
      saveConfig(Object.assign({}, config, { autoSync: Boolean(e.target.checked) }));
    });

    const drop = document.getElementById("gh-pdf-drop");
    const fileInput = document.getElementById("gh-pdf-file-input");
    drop.addEventListener("click", () => fileInput.click());
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("is-over");
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handlePdfFileSelected(f);
    });
    fileInput.addEventListener("change", () => {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (f) handlePdfFileSelected(f);
    });
    document.getElementById("gh-pdf-refresh-btn").addEventListener("click", async () => {
      if (!isConnected()) { showModalAlert("danger", "请先连接私有仓库。"); return; }
      try {
        await listRemotePdfs();
        renderPdfList();
        showToast("已刷新私有 PDF 列表");
      } catch (err) {
        showModalAlert("danger", err.message || String(err));
      }
    });
  }

  function ensureViewerDom() {
    if (document.getElementById("gh-pdf-viewer-backdrop")) return;
    const div = document.createElement("div");
    div.id = "gh-pdf-viewer-backdrop";
    div.className = "gh-pdf-viewer-backdrop";
    div.hidden = true;
    div.innerHTML =
      '<div class="gh-pdf-viewer" role="dialog" aria-modal="true">' +
        '<div class="gh-pdf-viewer__bar">' +
          '<span class="gh-pdf-viewer__title" id="gh-pdf-viewer-title">私有 PDF 预览</span>' +
          '<div style="display:flex;gap:8px;flex-shrink:0;">' +
            '<button type="button" class="gh-sync-btn gh-sync-btn--sm" id="gh-pdf-viewer-newtab">新标签页打开</button>' +
            '<button type="button" class="gh-sync-btn gh-sync-btn--sm" id="gh-pdf-viewer-dl">下载 PDF</button>' +
            '<button type="button" class="gh-sync-close" id="gh-pdf-viewer-close" aria-label="关闭预览">&times;</button>' +
          '</div>' +
        '</div>' +
        '<iframe class="gh-pdf-viewer__frame" id="gh-pdf-viewer-frame" title="私有 PDF 阅读器"></iframe>' +
      '</div>';
    document.body.appendChild(div);
    document.getElementById("gh-pdf-viewer-close").addEventListener("click", closeViewer);
    div.addEventListener("click", (e) => { if (e.target === div) closeViewer(); });
  }

  function closeViewer() {
    const div = document.getElementById("gh-pdf-viewer-backdrop");
    const frame = document.getElementById("gh-pdf-viewer-frame");
    if (frame) frame.src = "about:blank";
    if (div) div.hidden = true;
    revokeActiveBlob();
  }

  function showModalAlert(kind, msg) {
    const el = document.getElementById("gh-sync-alert");
    if (!el) return;
    if (!msg) { el.hidden = true; return; }
    el.className = "gh-sync-alert gh-sync-alert--" + (kind || "info");
    el.textContent = msg;
    el.hidden = false;
  }

  function populateModalForm() {
    const ownerEl = document.getElementById("gh-sync-owner");
    const repoEl = document.getElementById("gh-sync-repo");
    const branchEl = document.getElementById("gh-sync-branch");
    const tokenEl = document.getElementById("gh-sync-token");
    const badgeEl = document.getElementById("gh-sync-conn-badge");
    const autoEl = document.getElementById("gh-sync-auto-chk");
    const lastEl = document.getElementById("gh-sync-last-time");
    if (!ownerEl) return;

    ownerEl.value = config.owner || "pfzhao1991";
    repoEl.value = config.repo || "pfzhao-private-sync";
    branchEl.value = config.branch || "main";
    tokenEl.value = config.token || "";
    autoEl.checked = config.autoSync !== false;
    lastEl.textContent = "最近同步：" + formatTime(config.lastSyncAt);

    if (isConnected()) {
      badgeEl.textContent = "已连接私有仓库 · " + config.owner + "/" + config.repo;
      badgeEl.classList.add("is-ok");
    } else {
      badgeEl.textContent = "未连接（公开访客模式）";
      badgeEl.classList.remove("is-ok");
    }

    const bindBanner = document.getElementById("gh-pdf-bind-banner");
    if (bindBanner) {
      if (pendingBindTarget && pendingBindTarget.key) {
        bindBanner.hidden = false;
        bindBanner.innerHTML =
          '当前上传的 PDF 将自动关联至：<strong>' + esc(pendingBindTarget.label || pendingBindTarget.key) + '</strong> ' +
          '<button type="button" class="gh-sync-btn gh-sync-btn--sm" id="gh-clear-bind-btn" style="margin-left:8px;">取消关联</button>';
        const cb = document.getElementById("gh-clear-bind-btn");
        if (cb) cb.onclick = () => { pendingBindTarget = null; populateModalForm(); };
      } else {
        bindBanner.hidden = true;
      }
    }
  }

  async function refreshModalStats() {
    const box = document.getElementById("gh-sync-stats");
    if (!box) return;
    const st = await collectLocalState();
    const m = st.modules;
    const ratingsCount = m.trackerPrefs && m.trackerPrefs.ratings ? Object.keys(m.trackerPrefs.ratings).length : 0;
    const callsDelCount = m.callsDeleted && Array.isArray(m.callsDeleted.records) ? m.callsDeleted.records.length : 0;
    const pdfBindCount = m.pdfBindings ? Object.keys(m.pdfBindings).length : 0;
    const stats = [
      { n: m.library.length, l: "资源库收藏" },
      { n: m.socialScienceNotes.length, l: "社科摘录笔记" },
      { n: m.callsSaved.length + " / " + callsDelCount, l: "征稿收藏 / 删除" },
      { n: ratingsCount, l: "期刊评分偏好" },
      { n: m.toolsTree ? "已定制" : "默认", l: "科研工作台目录" },
      { n: pdfBindCount, l: "已绑定私有 PDF" },
    ];
    box.innerHTML = stats.map((s) =>
      '<div class="gh-sync-stat">' +
        '<div class="gh-sync-stat__num">' + esc(s.n) + '</div>' +
        '<div class="gh-sync-stat__lbl">' + esc(s.l) + '</div>' +
      '</div>'
    ).join("");
    const lastEl = document.getElementById("gh-sync-last-time");
    if (lastEl) lastEl.textContent = "最近同步：" + formatTime(config.lastSyncAt);
  }

  function renderPdfList() {
    const listEl = document.getElementById("gh-pdf-list");
    if (!listEl) return;
    if (!isConnected()) {
      listEl.innerHTML = '<p class="gh-sync-meta-line">连接私有仓库后可查看与管理私有 PDF。</p>';
      return;
    }
    if (!remotePdfs.length) {
      listEl.innerHTML = '<p class="gh-sync-meta-line">私有仓库 <code>pdfs/</code> 暂无 PDF 文档，可从上方拖拽或选择文件上传。</p>';
      return;
    }
    const links = lsGetJson(PDF_LINKS_KEY, {});
    const pathToLabel = {};
    Object.keys(links).forEach((k) => {
      const v = links[k];
      if (v && v.path) pathToLabel[v.path] = v.label || k;
    });

    listEl.innerHTML = remotePdfs.map((f, idx) => {
      const boundLabel = pathToLabel[f.path];
      return (
        '<div class="gh-pdf-item">' +
          '<div class="gh-pdf-item__info">' +
            '<div class="gh-pdf-item__name">' + esc(f.name) + '</div>' +
            '<div class="gh-pdf-item__meta">' +
              esc(formatBytes(f.size)) +
              (boundLabel ? ' · 已关联：' + esc(boundLabel) : '') +
            '</div>' +
          '</div>' +
          '<div class="gh-pdf-item__actions">' +
            '<button type="button" class="gh-sync-btn gh-sync-btn--sm gh-sync-btn--primary" data-pdf-open="' + idx + '">在线阅读</button>' +
            '<button type="button" class="gh-sync-btn gh-sync-btn--sm" data-pdf-dl="' + idx + '">下载</button>' +
            '<button type="button" class="gh-sync-btn gh-sync-btn--sm gh-sync-btn--danger" data-pdf-del="' + idx + '">删除</button>' +
          '</div>' +
        '</div>'
      );
    }).join("");

    listEl.querySelectorAll("[data-pdf-open]").forEach((b) => {
      b.addEventListener("click", () => openPrivatePdfViewer(remotePdfs[Number(b.getAttribute("data-pdf-open"))]));
    });
    listEl.querySelectorAll("[data-pdf-dl]").forEach((b) => {
      b.addEventListener("click", () => downloadPrivatePdf(remotePdfs[Number(b.getAttribute("data-pdf-dl"))]));
    });
    listEl.querySelectorAll("[data-pdf-del]").forEach((b) => {
      b.addEventListener("click", () => deletePrivatePdf(remotePdfs[Number(b.getAttribute("data-pdf-del"))]));
    });
  }

  function switchTab(tab) {
    currentTab = tab === "pdfs" ? "pdfs" : "state";
    const modal = document.getElementById("gh-sync-backdrop");
    if (!modal) return;
    modal.querySelectorAll("[data-gh-tab]").forEach((b) => {
      b.classList.toggle("is-active", b.getAttribute("data-gh-tab") === currentTab);
    });
    document.getElementById("gh-tab-state").hidden = currentTab !== "state";
    document.getElementById("gh-tab-pdfs").hidden = currentTab !== "pdfs";
    if (currentTab === "pdfs" && isConnected()) {
      listRemotePdfs().then(renderPdfList).catch((err) => showModalAlert("danger", err.message || String(err)));
    } else if (currentTab === "pdfs") {
      renderPdfList();
    }
  }

  function openModal(tab, bindTarget) {
    ensureModalDom();
    if (bindTarget !== undefined) pendingBindTarget = bindTarget;
    populateModalForm();
    refreshModalStats();
    showModalAlert("", "");
    document.getElementById("gh-sync-backdrop").hidden = false;
    switchTab(tab || "state");
  }

  function closeModal() {
    const el = document.getElementById("gh-sync-backdrop");
    if (el) el.hidden = true;
    pendingBindTarget = null;
  }

  async function handleVerifyAndSave() {
    const owner = (document.getElementById("gh-sync-owner").value || "").trim();
    const repo = (document.getElementById("gh-sync-repo").value || "").trim();
    const branch = (document.getElementById("gh-sync-branch").value || "main").trim() || "main";
    const token = (document.getElementById("gh-sync-token").value || "").trim();
    if (!owner || !repo || !token) {
      showModalAlert("danger", "请完整填写 GitHub 用户名、私有仓库名和细粒度访问令牌。");
      return;
    }
    const btn = document.getElementById("gh-sync-verify-btn");
    btn.disabled = true;
    showModalAlert("info", "正在验证令牌并校验仓库私有性...");
    try {
      await verifyPrivateRepo(owner, repo, token);
      saveConfig({
        owner,
        repo,
        branch,
        token,
        autoSync: document.getElementById("gh-sync-auto-chk").checked,
        verifiedPrivate: true,
        lastSyncAt: config.lastSyncAt || "",
      });
      populateModalForm();
      showModalAlert("ok", "验证通过！已确认 " + owner + "/" + repo + " 为私有仓库，令牌已仅保存至本机浏览器。");
      injectContextualPdfButtons();
      await runSync("both", false);
      if (currentTab === "pdfs") {
        await listRemotePdfs();
        renderPdfList();
      }
    } catch (err) {
      showModalAlert("danger", err && err.message ? err.message : String(err));
    } finally {
      btn.disabled = false;
    }
  }

  function handleLogout() {
    clearConfig();
    populateModalForm();
    renderPdfList();
    showModalAlert("info", "已退出并彻底清除本机浏览器中的 GitHub 令牌。");
    showToast("已清除本机令牌");
  }

  async function handlePdfFileSelected(file) {
    if (!isConnected()) {
      showModalAlert("danger", "请先验证并保存私有仓库令牌，再上传私有 PDF。");
      return;
    }
    showModalAlert("info", "正在上传「" + file.name + "」(" + formatBytes(file.size) + ") 至私有仓库...");
    try {
      const target = pendingBindTarget;
      const uploaded = await uploadPrivatePdf(file, target);
      pendingBindTarget = null;
      populateModalForm();
      renderPdfList();
      refreshModalStats();
      showModalAlert("ok", "上传成功：" + uploaded.path + "（仅私有仓库可见）");
      showToast("私有 PDF 上传成功");
    } catch (err) {
      showModalAlert("danger", err && err.message ? err.message : String(err));
    }
  }

  /* ---------------- Contextual Integration: library.html & papers/*.html ---------------- */
  function injectContextualPdfButtons() {
    const page = document.body ? document.body.dataset.page : "";
    const links = lsGetJson(PDF_LINKS_KEY, {});

    // 1. Paper detail pages (papers/*.html)
    if (page === "paper-detail") {
      const hero = document.querySelector(".paper-hero .wrap");
      if (hero) {
        const old = hero.querySelector(".gh-cloud-pdf-bar");
        if (old) old.remove();
        if (isConnected()) {
          const slug = (window.location.pathname.split("/").pop() || "").replace(/\.html$/i, "");
          const titleEl = hero.querySelector(".orig-title") || hero.querySelector("h1");
          const label = titleEl ? titleEl.textContent.trim() : slug;
          const bindKey = "slug:" + slug;
          const bound = links[bindKey];

          const bar = document.createElement("div");
          bar.className = "gh-cloud-pdf-bar";
          if (bound && bound.path) {
            const openBtn = document.createElement("button");
            openBtn.type = "button";
            openBtn.className = "btn sm gh-cloud-pdf-btn";
            openBtn.textContent = "从私有云打开 PDF";
            openBtn.addEventListener("click", () => openPrivatePdfViewer(bound));
            bar.appendChild(openBtn);

            const manageBtn = document.createElement("button");
            manageBtn.type = "button";
            manageBtn.className = "btn sm";
            manageBtn.textContent = "更换私有云 PDF";
            manageBtn.addEventListener("click", () => openModal("pdfs", { key: bindKey, label }));
            bar.appendChild(manageBtn);
          } else {
            const upBtn = document.createElement("button");
            upBtn.type = "button";
            upBtn.className = "btn sm gh-cloud-pdf-btn";
            upBtn.textContent = "上传 PDF 至私有云";
            upBtn.addEventListener("click", () => openModal("pdfs", { key: bindKey, label }));
            bar.appendChild(upBtn);
          }
          hero.appendChild(bar);
        }
      }
    }

    // 2. Library page (library.html)
    if (page === "library") {
      // Panel callout inside #local-pdf
      const localPanel = document.getElementById("local-pdf");
      if (localPanel && !document.getElementById("gh-lib-cloud-btn")) {
        const actions = localPanel.querySelector(".actions") || localPanel;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "gh-lib-cloud-btn";
        btn.className = "btn gh-cloud-pdf-btn";
        btn.textContent = "打开 GitHub 私有 PDF 云库（跨电脑同步）";
        btn.addEventListener("click", () => openModal("pdfs", null));
        actions.appendChild(btn);
      }

      // Per-card cloud PDF button on library list
      const listEl = document.getElementById("lib-list");
      if (listEl) {
        listEl.querySelectorAll(".gh-lib-card-pdf-btn").forEach((el) => el.remove());
        if (isConnected()) {
          const items = window.PfzApp && typeof window.PfzApp.getFilteredLibrary === "function"
            ? window.PfzApp.getFilteredLibrary()
            : lsGetJson("pfzhao_library_v1", []);
          const cards = listEl.querySelectorAll("article.paper");
          cards.forEach((card, idx) => {
            const item = items[idx];
            if (!item) return;
            const actions = card.querySelector(".paper-actions");
            if (!actions) return;
            const k = paperKeyOf(item);
            const bound = links[k];
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "btn sm gh-cloud-pdf-btn gh-lib-card-pdf-btn";
            if (bound && bound.path) {
              btn.textContent = "从私有云打开 PDF";
              btn.addEventListener("click", () => openPrivatePdfViewer(bound));
            } else {
              btn.textContent = "上传至私有云 PDF";
              btn.addEventListener("click", () => openModal("pdfs", { key: k, label: item.title || k }));
            }
            actions.insertBefore(btn, actions.firstChild);
          });
        }
      }
    }
  }

  /* ---------------- Auto-Sync Hook ---------------- */
  function scheduleAutoSync() {
    if (!isConnected() || config.autoSync === false || suppressAutoHook) return;
    if (autoPushTimer) clearTimeout(autoPushTimer);
    autoPushTimer = setTimeout(() => {
      if (isConnected() && config.autoSync !== false) {
        runSync("both", true);
      }
    }, 3500);
  }

  function installStorageHook() {
    try {
      const origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        origSetItem.apply(this, arguments);
        if (this === window.localStorage && !suppressAutoHook && SYNCED_LS_KEYS.has(String(key))) {
          scheduleAutoSync();
        }
      };
    } catch (_) {}
    window.addEventListener("pfz:state-changed", scheduleAutoSync);
    window.addEventListener("pfz:library-rendered", injectContextualPdfButtons);
  }

  /* ---------------- Boot ---------------- */
  function boot() {
    injectHeaderTrigger();
    installStorageHook();
    injectContextualPdfButtons();

    // ZERO requests to api.github.com when no token is configured (Public Visitor Mode)
    if (isConnected() && config.autoSync !== false) {
      setTimeout(() => {
        if (isConnected() && config.autoSync !== false) {
          runSync("both", true);
        }
      }, 600);
    }
  }

  window.PfzGitHubSync = {
    openModal,
    closeModal,
    runSync,
    isConnected,
    listRemotePdfs,
    uploadPrivatePdf,
    openPrivatePdfViewer,
    deletePrivatePdf,
    clearConfig,
    collectLocalState,
    mergeTrackerPrefs,
    EXCLUDED_KEYS: Array.from(EXCLUDED_KEYS),
    SYNCED_LS_KEYS: Array.from(SYNCED_LS_KEYS),
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
