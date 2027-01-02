/* 赵鹏飞科研科普 · Broadsheet Interactive Engine */
(function () {
  "use strict";

  const THEME_KEY = "pfzhao_theme";
  const LIB_KEY = "pfzhao_library_v1";
  const IDB_NAME = "pfzhao-local-pdf-db";
  const IDB_STORE = "kv";
  const GITHUB_REPO = "pfzhao1991/pfzhao1991.github.io";

  const ROOT = document.body.dataset.root || "";
  const PAGE = document.body.dataset.page || "";

  let repoLibraryItems = [];
  let localPdfState = {
    bound: false,
    dirHandle: null,
    files: [],
    links: {},
    indexed: false,
  };

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normText(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, " ")
      .trim();
  }

  function paperKey(p) {
    return (p.doi || p.id || p.title || "").trim().toLowerCase();
  }

  function formatChineseDate(d) {
    const days = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
    return d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日 " + days[d.getDay()];
  }

  function formatShortDate(iso) {
    if (!iso) return "";
    return String(iso).slice(0, 10);
  }

  async function fetchJson(relPath) {
    const res = await fetch(ROOT + relPath, { cache: "no-cache" });
    if (!res.ok) throw new Error("HTTP " + res.status + " for " + relPath);
    return res.json();
  }

  function applyTheme(theme) {
    if (theme === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    try { localStorage.setItem(THEME_KEY, theme); } catch (_) {}
  }

  function initTheme() {
    let saved = "";
    try { saved = localStorage.getItem(THEME_KEY) || ""; } catch (_) {}
    if (!saved && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      saved = "dark";
    }
    if (saved === "dark") document.documentElement.setAttribute("data-theme", "dark");
    const btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.addEventListener("click", () => {
        const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        applyTheme(next);
      });
    }
  }

  function initNavigation() {
    const drawer = document.getElementById("nav-drawer");
    const backdrop = document.getElementById("drawer-backdrop");
    const menuBtn = document.getElementById("menu-toggle");
    const closeBtn = document.getElementById("drawer-close");
    const searchToggle = document.getElementById("search-toggle");
    const searchBar = document.getElementById("header-search-bar");
    const headerSearchForm = document.getElementById("header-search-form");
    const drawerSearchForm = document.getElementById("drawer-search-form");

    function openDrawer() {
      if (!drawer || !backdrop) return;
      drawer.classList.add("is-open");
      drawer.setAttribute("aria-hidden", "false");
      backdrop.hidden = false;
      if (menuBtn) menuBtn.setAttribute("aria-expanded", "true");
    }
    function closeDrawer() {
      if (!drawer || !backdrop) return;
      drawer.classList.remove("is-open");
      drawer.setAttribute("aria-hidden", "true");
      backdrop.hidden = true;
      if (menuBtn) menuBtn.setAttribute("aria-expanded", "false");
    }

    if (menuBtn) menuBtn.addEventListener("click", openDrawer);
    if (closeBtn) closeBtn.addEventListener("click", closeDrawer);
    if (backdrop) backdrop.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeDrawer();
    });

    if (searchToggle && searchBar) {
      searchToggle.addEventListener("click", () => {
        searchBar.hidden = !searchBar.hidden;
        if (!searchBar.hidden) {
          const inp = searchBar.querySelector("input");
          if (inp) inp.focus();
        }
      });
    }

    function handleGlobalSearch(query) {
      const q = (query || "").trim();
      if (!q) return;
      if (PAGE === "publications" || PAGE === "tracker-journals" || PAGE === "tracker-hotspots" || PAGE === "library" || PAGE === "tools") {
        const pageSearch = document.querySelector("[data-page-search]");
        if (pageSearch) {
          pageSearch.value = q;
          pageSearch.dispatchEvent(new Event("input", { bubbles: true }));
          closeDrawer();
          return;
        }
      }
      window.location.href = ROOT + "publications.html?q=" + encodeURIComponent(q);
    }

    if (headerSearchForm) {
      headerSearchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const inp = headerSearchForm.querySelector("input");
        handleGlobalSearch(inp ? inp.value : "");
      });
    }
    if (drawerSearchForm) {
      drawerSearchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const inp = drawerSearchForm.querySelector("input");
        handleGlobalSearch(inp ? inp.value : "");
      });
    }

    const dateEl = document.getElementById("dateline-date");
    if (dateEl) dateEl.textContent = formatChineseDate(new Date());
  }

  function readLocalLibrary() {
    try {
      const raw = localStorage.getItem(LIB_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function writeLocalLibrary(items) {
    try { localStorage.setItem(LIB_KEY, JSON.stringify(items)); } catch (_) {}
    updateLibraryBadge();
  }

  function getMergedLibrary() {
    const map = new Map();
    for (const it of repoLibraryItems) {
      const k = paperKey(it);
      if (k) map.set(k, Object.assign({ _origin: "repo", tags: [], note: "" }, it));
    }
    for (const it of readLocalLibrary()) {
      const k = paperKey(it);
      if (!k) continue;
      if (map.has(k)) {
        map.set(k, Object.assign({}, map.get(k), it, { _origin: "both" }));
      } else {
        map.set(k, Object.assign({ _origin: "local", tags: [], note: "" }, it));
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      String(b.saved_at || b.date || "").localeCompare(String(a.saved_at || a.date || ""))
    );
  }

  function isSavedInLibrary(paper) {
    const k = paperKey(paper);
    return getMergedLibrary().some((x) => paperKey(x) === k);
  }

  function toggleSavePaper(paper) {
    const local = readLocalLibrary();
    const k = paperKey(paper);
    const idx = local.findIndex((x) => paperKey(x) === k);
    if (idx >= 0) {
      local.splice(idx, 1);
      writeLocalLibrary(local);
      return false;
    }
    const entry = {
      id: paper.id || k,
      title: paper.title || "",
      authors: Array.isArray(paper.authors) ? paper.authors : (paper.authors ? [String(paper.authors)] : []),
      journal: paper.journal || "",
      date: paper.date || "",
      doi: paper.doi || "",
      url: paper.url || (paper.doi ? "https://doi.org/" + paper.doi : ""),
      category: paper.category || "",
      source_page: paper.source_page || PAGE,
      tags: Array.isArray(paper.tags) ? paper.tags : (paper.category ? [paper.category] : []),
      note: paper.note || "",
      saved_at: new Date().toISOString().slice(0, 19) + "Z",
    };
    local.unshift(entry);
    writeLocalLibrary(local);
    return true;
  }

  function updateLibraryBadge() {
    const count = getMergedLibrary().length;
    document.querySelectorAll("[data-lib-count]").forEach((el) => {
      el.textContent = String(count);
    });
  }

  async function loadRepoLibrary() {
    try {
      const data = await fetchJson("data/library.json");
      repoLibraryItems = Array.isArray(data.items) ? data.items : [];
    } catch (_) {
      repoLibraryItems = [];
    }
    updateLibraryBadge();
  }

  function openIdb() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("No IndexedDB"));
      const timer = setTimeout(() => reject(new Error("IDB timeout")), 800);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => { clearTimeout(timer); resolve(req.result); };
      req.onerror = () => { clearTimeout(timer); reject(req.error); };
      req.onblocked = () => { clearTimeout(timer); reject(new Error("IDB blocked")); };
    });
  }

  async function idbGet(key) {
    try {
      const db = await openIdb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      return undefined;
    }
  }

  async function idbSet(key, val) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const req = tx.objectStore(IDB_STORE).put(val, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function idbDel(key) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const req = tx.objectStore(IDB_STORE).delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function scanDirRecursive(dirHandle, prefix, depth, out) {
    if (depth > 3) return;
    for await (const [name, handle] of dirHandle.entries()) {
      const rel = prefix ? prefix + "/" + name : name;
      if (handle.kind === "file" && name.toLowerCase().endsWith(".pdf")) {
        out.push({ name, relPath: rel, handle, norm: normText(name.replace(/\.pdf$/i, "")) });
      } else if (handle.kind === "directory" && depth < 3) {
        await scanDirRecursive(handle, rel, depth + 1, out);
      }
    }
  }

  async function ensurePdfPermission(dirHandle, interactive) {
    if (!dirHandle || !dirHandle.queryPermission) return false;
    const opts = { mode: "read" };
    if ((await dirHandle.queryPermission(opts)) === "granted") return true;
    if (interactive && dirHandle.requestPermission) {
      return (await dirHandle.requestPermission(opts)) === "granted";
    }
    return false;
  }

  async function indexLocalPdfs(interactive) {
    if (!localPdfState.dirHandle) return false;
    const ok = await ensurePdfPermission(localPdfState.dirHandle, interactive);
    if (!ok) return false;
    const files = [];
    await scanDirRecursive(localPdfState.dirHandle, "", 0, files);
    localPdfState.files = files;
    localPdfState.indexed = true;
    return true;
  }

  async function initLocalPdfState() {
    const handle = await idbGet("pdfDirHandle");
    const links = (await idbGet("pdfPaperLinks")) || {};
    localPdfState.links = links;
    if (handle) {
      localPdfState.bound = true;
      localPdfState.dirHandle = handle;
      try { await indexLocalPdfs(false); } catch (_) {}
    }
  }

  function matchLocalPdf(paper) {
    const files = localPdfState.files;
    if (!files.length) return null;
    const pid = paperKey(paper);
    const linkedRel = localPdfState.links[pid];
    if (linkedRel) {
      const exact = files.find((f) => f.relPath === linkedRel);
      if (exact) return exact;
    }
    const doi = (paper.doi || "").toLowerCase();
    if (doi) {
      const doiNorm = normText(doi);
      const doiSuffix = doi.split("/").pop() || "";
      const byDoi = files.find((f) => f.norm.includes(doiNorm) || (doiSuffix.length >= 6 && f.name.toLowerCase().includes(doiSuffix)));
      if (byDoi) return byDoi;
    }
    if (paper.slug) {
      const sNorm = normText(paper.slug);
      const bySlug = files.find((f) => f.norm.includes(sNorm));
      if (bySlug) return bySlug;
    }
    const titleWords = normText(paper.title).split(" ").filter((w) => w.length >= 4);
    if (titleWords.length >= 2) {
      let best = null;
      let bestScore = 0;
      for (const f of files) {
        let hits = 0;
        for (const w of titleWords) {
          if (f.norm.includes(w)) hits++;
        }
        const ratio = hits / titleWords.length;
        if (hits >= 3 && ratio >= 0.45 && ratio > bestScore) {
          bestScore = ratio;
          best = f;
        }
      }
      if (best) return best;
    }
    return null;
  }

  async function openLocalPdfForPaper(paper) {
    if (!localPdfState.bound || !localPdfState.dirHandle) return;
    if (!localPdfState.indexed) {
      const ok = await indexLocalPdfs(true);
      if (!ok) {
        alert("未获得本机文件夹读取权限，请在“我的资源库”重新授权。");
        return;
      }
    }
    let matched = matchLocalPdf(paper);
    if (!matched) {
      if (window.showOpenFilePicker) {
        const go = confirm("未在已关联文件夹中自动匹配到该论文的 PDF。是否手动选择本机对应的 PDF 文件并记住关联？");
        if (!go) return;
        try {
          const [fh] = await window.showOpenFilePicker({
            types: [{ description: "PDF 文件", accept: { "application/pdf": [".pdf"] } }],
            multiple: false,
          });
          const file = await fh.getFile();
          const url = URL.createObjectURL(file);
          window.open(url, "_blank", "noopener");
          const found = localPdfState.files.find((f) => f.name === fh.name);
          if (found) {
            localPdfState.links[paperKey(paper)] = found.relPath;
            await idbSet("pdfPaperLinks", localPdfState.links);
          }
          return;
        } catch (_) {
          return;
        }
      } else {
        alert("未自动匹配到对应 PDF 文件。请确认文件名包含论文关键词或 DOI。");
        return;
      }
    }
    try {
      const file = await matched.handle.getFile();
      const url = URL.createObjectURL(file);
      window.open(url, "_blank", "noopener");
    } catch (err) {
      alert("打开本机 PDF 失败：" + err.message);
    }
  }

  function injectDetailPageLocalPdfButton() {
    if (!localPdfState.bound) return;
    const hero = document.querySelector(".paper-hero .wrap");
    if (!hero || hero.querySelector(".local-pdf-btn")) return;
    const titleEl = hero.querySelector(".orig-title") || hero.querySelector("h1");
    const doiLink = hero.querySelector('a[href*="doi.org/"]');
    const paper = {
      title: titleEl ? titleEl.textContent.trim() : document.title,
      doi: doiLink ? doiLink.href.replace(/^https?:\/\/doi\.org\//i, "") : "",
      slug: (window.location.pathname.split("/").pop() || "").replace(/\.html$/i, ""),
    };
    const wrap = document.createElement("p");
    wrap.style.marginTop = "12px";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn sm local-pdf-btn";
    btn.textContent = "打开本机 PDF";
    btn.addEventListener("click", () => openLocalPdfForPaper(paper));
    wrap.appendChild(btn);
    hero.appendChild(wrap);
  }

  async function initLiveTicker() {
    const headlineEl = document.getElementById("live-ticker-headline");
    const timeEl = document.getElementById("live-ticker-time");
    if (!headlineEl) return;
    try {
      const data = await fetchJson("data/journals.json");
      const first = (data.items || [])[0];
      if (first) {
        headlineEl.textContent = "[" + (first.journal || "期刊动态") + "] " + first.title;
        if (timeEl) timeEl.textContent = "更新 " + formatShortDate(data.updated_at);
      }
    } catch (_) {
      headlineEl.textContent = "点击查看 63 本交通与运筹核心期刊最新论文追踪";
    }
  }

  async function initHomeRail() {
    const jList = document.getElementById("rail-journals");
    const hThemes = document.getElementById("rail-hotspot-themes");
    const hList = document.getElementById("rail-hotspots");
    if (!jList && !hList) return;

    try {
      const jData = await fetchJson("data/journals.json");
      if (jList) {
        const top = (jData.items || []).slice(0, 6);
        jList.innerHTML = top.map((p, idx) => {
          const saved = isSavedInLibrary(p);
          return (
            '<li class="rail-item">' +
              '<div class="rail-item__meta"><span class="rail-item__journal">' + esc(p.journal) + '</span><span>' + esc(formatShortDate(p.date)) + '</span></div>' +
              '<a class="rail-item__title" href="' + esc(p.url || "#") + '" target="_blank" rel="noopener">' + esc(p.title) + '</a>' +
              '<div class="rail-item__actions">' +
                '<button type="button" class="btn sm ' + (saved ? "saved" : "") + '" data-rail-save="' + idx + '">' + (saved ? "已收录" : "+ 收录") + '</button>' +
              '</div>' +
            '</li>'
          );
        }).join("");
        jList.querySelectorAll("[data-rail-save]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const p = top[Number(btn.dataset.railSave)];
            const nowSaved = toggleSavePaper(Object.assign({}, p, { source_page: "tracker-journals" }));
            btn.classList.toggle("saved", nowSaved);
            btn.textContent = nowSaved ? "已收录" : "+ 收录";
          });
        });
      }
    } catch (_) {
      if (jList) jList.innerHTML = '<li class="rail-item">期刊数据加载中，请稍后刷新。</li>';
    }

    try {
      const hData = await fetchJson("data/hotspots.json");
      if (hThemes) {
        hThemes.innerHTML = (hData.themes || []).map((t) =>
          '<a class="theme-pill-sm" href="tracker-hotspots.html?theme=' + encodeURIComponent(t.key) + '">' +
            esc(t.label) + ' <b>' + esc(t.count) + '</b>' +
          '</a>'
        ).join("");
      }
      if (hList) {
        const topH = (hData.items || []).slice(0, 5);
        hList.innerHTML = topH.map((p) =>
          '<li class="rail-item">' +
            '<div class="rail-item__meta"><span class="rail-item__journal">' + esc(p.category) + '</span><span>' + esc(formatShortDate(p.date)) + '</span></div>' +
            '<a class="rail-item__title" href="' + esc(p.url || "#") + '" target="_blank" rel="noopener">' + esc(p.title) + '</a>' +
          '</li>'
        ).join("");
      }
    } catch (_) {
      if (hList) hList.innerHTML = '<li class="rail-item">热点数据加载中，请稍后刷新。</li>';
    }
  }

  async function initTrackerPage(mode) {
    const pillsEl = document.getElementById("tracker-pills");
    const listEl = document.getElementById("tracker-list");
    const countEl = document.getElementById("tracker-count");
    const updatedEl = document.getElementById("tracker-updated");
    const searchEl = document.getElementById("tracker-search");
    const sortEl = document.getElementById("tracker-sort");
    const journalEl = document.getElementById("tracker-journal");
    const yearEl = document.getElementById("tracker-year");
    const sourceEl = document.getElementById("tracker-source");
    const savedHiddenCntEl = document.getElementById("tracker-saved-hidden-cnt");
    const paginationEl = document.getElementById("tracker-pagination");
    const refreshBtn = document.getElementById("tracker-refresh-batch");
    const prefToggleBtn = document.getElementById("tracker-pref-toggle");
    const prefDrawer = document.getElementById("tracker-pref-drawer");
    const prefStatsEl = document.getElementById("pref-stats");
    const prefPosEl = document.getElementById("pref-pos-topics");
    const prefNegEl = document.getElementById("pref-neg-topics");
    const prefExportBtn = document.getElementById("pref-export-btn");
    const prefImportBtn = document.getElementById("pref-import-btn");
    const prefImportFile = document.getElementById("pref-import-file");
    const prefResetBtn = document.getElementById("pref-reset-btn");
    const toastEl = document.getElementById("tracker-toast");
    if (!pillsEl || !listEl) return;

    const rec = window.TrackerRecommender || null;
    if (rec && typeof rec.ready === "function") {
      try { await rec.ready(); } catch (_) {}
    }

    const dataFile = mode === "journals" ? "data/journals.json" : "data/hotspots.json";
    let data;
    let stateData = null;
    try {
      const reqs = [fetchJson(dataFile)];
      if (mode === "journals") {
        reqs.push(fetchJson("data/tracker-state.json").catch(() => null));
      }
      const res = await Promise.all(reqs);
      data = res[0];
      stateData = res[1] || null;
    } catch (err) {
      listEl.innerHTML = '<p class="note">数据加载失败：' + esc(err.message) + '</p>';
      return;
    }

    const allItems = Array.isArray(data.items) ? data.items : [];
    const tiers = mode === "journals" && Array.isArray(data.tiers) ? data.tiers : [];
    const journalsMeta = mode === "journals" && Array.isArray(data.journals) ? data.journals : [];
    const journalById = new Map(journalsMeta.map((j) => [j.id, j]));
    const themes = mode === "hotspots" && Array.isArray(data.themes) ? data.themes : [];

    if (updatedEl) {
      const runInfo = data.run_count ? " · 累计滚动运行 " + data.run_count + " 次" : "";
      const poolInfo = mode === "journals"
        ? " · 滚动池 " + allItems.length + " 篇 / " + journalsMeta.length + " 本期刊"
        : " · 共 " + allItems.length + " 篇热点论文";
      updatedEl.textContent = "最近自动更新：" + formatShortDate(data.updated_at) + "（数据源：" + (data.source || "OpenAlex") + poolInfo + runInfo + "）";
    }

    // 研究方向筛选（期刊追踪）：交通 · 物流 · 低空 · 停车 · 电动汽车充电
    const RESEARCH_DIRECTIONS = [
      { key: "交通", label: "交通", re: /transport|traffic|mobility|vehicle|transit|railway|\brail\b|highway|\broad\b|road network|aviation|pedestrian|signal control|congestion|driving|driver|\bbus\b|metro|travel|commuter|ridesharing|ride-hailing|\bcav\b|autonomous|connected|交通|公交|轨道|公路|出行|驾驶|信号控制|自动驾驶|智能网联/i },
      { key: "物流", label: "物流", re: /logistic|supply chain|freight|delivery|last[- ]mile|warehouse|maritime|shipping|intermodal|multimodal|\bcargo\b|parcel|vehicle routing|\bvrp\b|\bports?\b|container|truck|物流|供应链|货运|配送|多式联运|港口/i },
      { key: "低空", label: "低空", re: /low[- ]altitude|\buavs?\b|\buam\b|evtol|\bdrones?\b|unmanned aerial|air mobility|vertiport|air taxi|airspace|低空|无人机|垂直起降/i },
      { key: "停车", label: "停车", re: /parking|curbside|curb space|park[- ]and[- ]ride|停车|泊位|车位/i },
      { key: "电动汽车充电", label: "电动汽车充电", re: /electric vehicle charg|\bevs? charg|charging station|charging infrastructure|charging facilit|charging demand|charging network|charging schedul|charging behaviou?r|charging point|charging pile|fast charg|ultra[- ]fast charg|wireless charg|battery swap|swapping station|vehicle[- ]to[- ]grid|\bv2g\b|\bv2x charg|smart charg|bidirectional charg|coordinated charg|charging price|charging pricing|charging load|public charg|chargers?\b|电动汽车充电|充电桩|充电站|充电设施|充电需求|充电调度|充换电|换电|车网互动/i },
    ];
    const dirPillsEl = mode === "journals" ? document.getElementById("tracker-dir-pills") : null;
    function paperBlob(p) {
      return [p.title || "", p.abstract || "", (p.keywords || []).join(" "), p.journal || ""].join(" ");
    }
    function paperInDirection(p, key) {
      const d = RESEARCH_DIRECTIONS.find((x) => x.key === key);
      return d ? d.re.test(paperBlob(p)) : true;
    }

    const PAGE_SIZE = 24;
    const params = new URLSearchParams(window.location.search);
    let activeTier = "ALL";
    let activeJournal = "ALL";
    let activeTheme = "ALL";
    let activeDirection = "ALL";
    let activeYear = "ALL";
    let activeSource = "ALL";
    let currentPage = 1;
    let currentPageItems = [];
    let toastTimer = null;

    if (mode === "journals") {
      const qTier = params.get("tier");
      if (qTier && tiers.some((t) => t.id === qTier)) activeTier = qTier;
      const qJournal = params.get("journal");
      if (qJournal) {
        const matchJ = journalsMeta.find((j) => j.id === qJournal || j.name === qJournal || j.short === qJournal);
        if (matchJ) activeJournal = matchJ.id;
      }
    } else {
      let qTheme = params.get("theme");
      // 旧链接兼容：「交能融合与快充」已更名为「电动汽车充电」
      if (qTheme === "交能融合与快充") qTheme = "电动汽车充电";
      if (qTheme && themes.some((t) => t.key === qTheme)) activeTheme = qTheme;
    }
    if (searchEl && params.get("q")) searchEl.value = params.get("q");

    function showToast(htmlMsg) {
      if (!toastEl) return;
      toastEl.innerHTML = htmlMsg;
      toastEl.hidden = false;
      toastEl.classList.add("is-visible");
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toastEl.classList.remove("is-visible");
        setTimeout(() => { toastEl.hidden = true; }, 240);
      }, 4200);
    }

    function getVisiblePool() {
      const visible = [];
      let hiddenCount = 0;
      for (const p of allItems) {
        if (mode === "journals" && rec && rec.isDismissed && rec.isDismissed(p)) {
          continue;
        }
        if (isSavedInLibrary(p)) {
          hiddenCount += 1;
        } else {
          visible.push(p);
        }
      }
      return { visible, hiddenCount };
    }

    function populateYearOptions(visible) {
      if (!yearEl) return;
      const years = Array.from(new Set(visible.map((p) => Number(p.year) || Number(String(p.date || "").slice(0, 4)) || 0).filter((y) => y > 1900))).sort((a, b) => b - a);
      const prev = activeYear;
      yearEl.innerHTML = '<option value="ALL">全部年份 (' + years.length + ')</option>' +
        years.map((y) => '<option value="' + y + '">' + y + ' 年</option>').join("");
      if (prev !== "ALL" && years.includes(Number(prev))) yearEl.value = String(prev);
      else { yearEl.value = "ALL"; activeYear = "ALL"; }
    }

    function populateJournalOptions(visible) {
      if (!journalEl || mode !== "journals") return;
      const counts = new Map();
      visible.forEach((p) => {
        const jid = p.journal_id || "";
        counts.set(jid, (counts.get(jid) || 0) + 1);
      });
      const tierList = activeTier === "ALL" ? tiers : tiers.filter((t) => t.id === activeTier);
      let html = '<option value="ALL">全部期刊 (' + (activeTier === "ALL" ? journalsMeta.length : journalsMeta.filter((j) => j.tier === activeTier).length) + ')</option>';
      tierList.forEach((t) => {
        const js = journalsMeta.filter((j) => j.tier === t.id);
        if (!js.length) return;
        html += '<optgroup label="' + esc(t.full || t.label) + '">';
        js.forEach((j) => {
          const c = counts.get(j.id) || 0;
          const badge = j.badge ? " [" + j.badge + "]" : "";
          html += '<option value="' + esc(j.id) + '">' + esc(j.short) + badge + ' (' + c + ' 篇)</option>';
        });
        html += '</optgroup>';
      });
      journalEl.innerHTML = html;
      if (activeJournal !== "ALL") {
        const exists = Array.from(journalEl.options).some((o) => o.value === activeJournal);
        if (exists) journalEl.value = activeJournal;
        else { activeJournal = "ALL"; journalEl.value = "ALL"; }
      }
    }

    function renderDirectionPills(visible) {
      if (!dirPillsEl) return;
      const base = visible.filter((p) => {
        if (activeTier !== "ALL" && p.tier !== activeTier) return false;
        if (activeJournal !== "ALL" && p.journal_id !== activeJournal) return false;
        return true;
      });
      const allBtn = '<span class="tracker-dir-label">研究方向</span><button type="button" class="pill-btn ' + (activeDirection === "ALL" ? "is-active" : "") + '" data-dir-key="ALL">全部方向 <span class="cnt">' + base.length + '</span></button>';
      const rest = RESEARCH_DIRECTIONS.map((d) =>
        '<button type="button" class="pill-btn ' + (activeDirection === d.key ? "is-active" : "") + '" data-dir-key="' + esc(d.key) + '">' +
          esc(d.label) + ' <span class="cnt">' + base.filter((p) => d.re.test(paperBlob(p))).length + '</span>' +
        '</button>'
      ).join("");
      dirPillsEl.innerHTML = allBtn + rest;
      dirPillsEl.querySelectorAll(".pill-btn").forEach((b) => {
        b.addEventListener("click", () => {
          activeDirection = b.dataset.dirKey;
          currentPage = 1;
          renderAll();
        });
      });
    }

    function renderPills(visible) {
      renderDirectionPills(visible);
      if (mode === "journals") {
        const tierCounts = new Map();
        visible.forEach((p) => tierCounts.set(p.tier || "tier0", (tierCounts.get(p.tier || "tier0") || 0) + 1));
        const allBtn = '<button type="button" class="pill-btn ' + (activeTier === "ALL" ? "is-active" : "") + '" data-key="ALL">全部梯队 <span class="cnt">' + visible.length + '</span></button>';
        const rest = tiers.map((t) =>
          '<button type="button" class="pill-btn ' + (activeTier === t.id ? "is-active" : "") + '" data-key="' + esc(t.id) + '">' +
            esc(t.label) + ' <span class="cnt">' + (tierCounts.get(t.id) || 0) + '</span>' +
          '</button>'
        ).join("");
        pillsEl.innerHTML = allBtn + rest;
        pillsEl.querySelectorAll(".pill-btn").forEach((b) => {
          b.addEventListener("click", () => {
            activeTier = b.dataset.key;
            activeJournal = "ALL";
            currentPage = 1;
            renderAll();
          });
        });
      } else {
        const themeCounts = new Map();
        visible.forEach((p) => themeCounts.set(p.category || "", (themeCounts.get(p.category || "") || 0) + 1));
        const allBtn = '<button type="button" class="pill-btn ' + (activeTheme === "ALL" ? "is-active" : "") + '" data-key="ALL">全部热点 <span class="cnt">' + visible.length + '</span></button>';
        const rest = themes.map((t) =>
          '<button type="button" class="pill-btn ' + (activeTheme === t.key ? "is-active" : "") + '" data-key="' + esc(t.key) + '">' +
            esc(t.label) + ' <span class="cnt">' + (themeCounts.get(t.key) || 0) + '</span>' +
          '</button>'
        ).join("");
        pillsEl.innerHTML = allBtn + rest;
        pillsEl.querySelectorAll(".pill-btn").forEach((b) => {
          b.addEventListener("click", () => {
            activeTheme = b.dataset.key;
            currentPage = 1;
            renderAll();
          });
        });
      }
    }

    function renderPrefDrawer(hiddenCount) {
      if (!prefDrawer || !rec) return;
      const sum = rec.getSummary();
      let bfText = "按 2 天周期滚动";
      if (stateData && stateData.journals) {
        const bfYears = Object.values(stateData.journals).map((x) => x.backfill_year).filter((y) => typeof y === "number" && y >= 2018);
        if (bfYears.length) {
          bfText = "回溯至 " + Math.min.apply(null, bfYears) + "–" + Math.max.apply(null, bfYears) + " 年";
        }
      }
      if (prefStatsEl) {
        prefStatsEl.innerHTML =
          '<div class="pref-stat"><strong>' + allItems.length + '</strong><span>滚动池论文</span></div>' +
          (mode === "journals" ? '<div class="pref-stat"><strong>' + journalsMeta.length + '</strong><span>覆盖核心期刊</span></div>' : '') +
          '<div class="pref-stat"><strong>' + sum.viewedCount + '</strong><span>已阅降频</span></div>' +
          '<div class="pref-stat"><strong>' + sum.ratedCount + '</strong><span>已打分</span></div>' +
          '<div class="pref-stat"><strong>' + hiddenCount + '</strong><span>已收资源库(隐藏)</span></div>' +
          (mode === "journals" ? '<div class="pref-stat"><strong>' + esc(bfText) + '</strong><span>历史回溯进度</span></div>' : '');
      }
      if (prefPosEl) {
        prefPosEl.innerHTML = sum.posTopics.length
          ? sum.posTopics.map((t) =>
              '<span class="pref-chip pref-chip--pos">' + esc(t.label) + ' <em>+' + esc(t.score) + '</em>' +
              '<button type="button" class="pref-chip__del" data-rm-topic="' + esc(t.key) + '" aria-label="移除主题 ' + esc(t.label) + '">&times;</button></span>'
            ).join("")
          : '<span class="note">给感兴趣的论文打 4–5 星后自动记忆相关主题。</span>';
      }
      if (prefNegEl) {
        prefNegEl.innerHTML = sum.negTopics.length
          ? sum.negTopics.map((t) =>
              '<span class="pref-chip pref-chip--neg">' + esc(t.label) + ' <em>' + esc(t.score) + '</em>' +
              '<button type="button" class="pref-chip__del" data-rm-topic="' + esc(t.key) + '" aria-label="移除主题 ' + esc(t.label) + '">&times;</button></span>'
            ).join("")
          : '<span class="note">给不关注的论文打 1–2 星后自动降频相似主题。</span>';
      }
      prefDrawer.querySelectorAll("[data-rm-topic]").forEach((btn) => {
        btn.addEventListener("click", () => {
          rec.removeTopic(btn.dataset.rmTopic);
          renderAll();
          showToast("已从推荐记忆中移除该主题。");
        });
      });
    }

    function renderStarButtons(paperIdx, currentStars) {
      let out = '<div class="star-rating" role="group" aria-label="为该论文打 1 到 5 星">';
      for (let s = 1; s <= 5; s++) {
        const filled = s <= currentStars;
        const hint = s === 1 ? "1星（大幅降频）" : s === 2 ? "2星（低频展示）" : s === 3 ? "3星（中性）" : s === 4 ? "4星（偏好推荐）" : "5星（强烈推荐并记忆主题）";
        out += '<button type="button" class="star-btn ' + (filled ? "is-filled" : "") + '" data-rate-idx="' + paperIdx + '" data-rate-star="' + s + '" title="' + hint + '" aria-label="' + hint + '" aria-pressed="' + (currentStars === s ? "true" : "false") + '">&#9733;</button>';
      }
      if (currentStars > 0) {
        out += '<span class="star-label">' + currentStars + '★</span>';
      }
      out += '</div>';
      return out;
    }

    function renderDismissedPill() {
      if (mode !== "journals" || !rec || !rec.getDismissed) return;
      let pill = document.getElementById("tracker-dismissed-pill");
      const dismissed = rec.getDismissed();
      if (!pill) {
        if (!dismissed.length) return;
        const host = document.querySelector(".tracker-toolbar__left");
        if (!host) return;
        pill = document.createElement("span");
        pill.id = "tracker-dismissed-pill";
        pill.className = "tracker-hidden-pill tracker-dismissed-pill";
        pill.innerHTML =
          '<span>已屏蔽不再推荐 <strong id="tracker-dismissed-cnt">0</strong> 篇</span>' +
          '<span aria-hidden="true">·</span>' +
          '<button type="button" data-dismiss-undo>撤销上一篇</button>' +
          '<span aria-hidden="true" data-dismiss-multi>·</span>' +
          '<button type="button" data-dismiss-all data-dismiss-multi>恢复全部</button>';
        host.appendChild(pill);
        pill.querySelector("[data-dismiss-undo]").addEventListener("click", () => {
          if (rec.undoLastDismissed()) {
            renderAll();
            showToast("已恢复上一篇论文的推荐。");
          }
        });
        pill.querySelector("[data-dismiss-all]").addEventListener("click", () => {
          if (!window.confirm("确认恢复全部已屏蔽的论文，使其重新出现在推荐列表中？")) return;
          rec.restoreAllDismissed();
          renderAll();
          showToast("已恢复全部论文的推荐。");
        });
      }
      pill.hidden = dismissed.length === 0;
      if (!dismissed.length) return;
      pill.querySelector("#tracker-dismissed-cnt").textContent = String(dismissed.length);
      pill.querySelectorAll("[data-dismiss-multi]").forEach((el) => { el.hidden = dismissed.length < 2; });
    }

    function renderAll() {
      const { visible, hiddenCount } = getVisiblePool();
      renderDismissedPill();
      if (savedHiddenCntEl) savedHiddenCntEl.textContent = String(hiddenCount);
      renderPills(visible);
      populateJournalOptions(visible);
      populateYearOptions(visible);
      renderPrefDrawer(hiddenCount);

      const q = (searchEl ? searchEl.value : "").trim().toLowerCase();
      const sortBy = sortEl ? sortEl.value : "smart";

      let filtered = visible.filter((p) => {
        if (mode === "journals") {
          if (activeTier !== "ALL" && p.tier !== activeTier) return false;
          if (activeJournal !== "ALL" && p.journal_id !== activeJournal) return false;
          if (activeSource !== "ALL" && (p.source_mode || "latest") !== activeSource) return false;
          if (activeDirection !== "ALL" && !paperInDirection(p, activeDirection)) return false;
        } else {
          if (activeTheme !== "ALL" && p.category !== activeTheme) return false;
        }
        if (activeYear !== "ALL") {
          const py = Number(p.year) || Number(String(p.date || "").slice(0, 4)) || 0;
          if (String(py) !== String(activeYear)) return false;
        }
        if (q) {
          const hay = (
            (p.title || "") + " " +
            (p.authors || []).join(" ") + " " +
            (p.journal || "") + " " +
            (p.journal_short || "") + " " +
            (p.keywords || []).join(" ") + " " +
            (p.abstract || "") + " " +
            (p.category || "")
          ).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const scored = filtered.map((p) => ({
        paper: p,
        info: rec ? rec.scorePaper(p) : { score: 1, views: 0, impressions: 0, stars: 0, matchedTopics: [], hasNegativeTopic: false },
      }));

      scored.sort((a, b) => {
        if (sortBy === "smart") {
          if (b.info.score !== a.info.score) return b.info.score - a.info.score;
          return String(b.paper.date || "").localeCompare(String(a.paper.date || ""));
        }
        if (sortBy === "date-desc") return String(b.paper.date || "").localeCompare(String(a.paper.date || ""));
        if (sortBy === "year-desc") {
          const dy = (Number(b.paper.year) || 0) - (Number(a.paper.year) || 0);
          return dy !== 0 ? dy : String(b.paper.date || "").localeCompare(String(a.paper.date || ""));
        }
        if (sortBy === "rating-desc") {
          if (b.info.stars !== a.info.stars) return b.info.stars - a.info.stars;
          return b.info.score - a.info.score;
        }
        if (sortBy === "backfill-first") {
          const ba = a.paper.source_mode === "backfill" ? 1 : 0;
          const bb = b.paper.source_mode === "backfill" ? 1 : 0;
          if (bb !== ba) return bb - ba;
          return String(b.paper.date || "").localeCompare(String(a.paper.date || ""));
        }
        if (sortBy === "cited-desc") return (b.paper.cited_by_count || 0) - (a.paper.cited_by_count || 0);
        return String(b.paper.date || "").localeCompare(String(a.paper.date || ""));
      });

      const totalPages = Math.max(1, Math.ceil(scored.length / PAGE_SIZE));
      if (currentPage > totalPages) currentPage = totalPages;
      const start = (currentPage - 1) * PAGE_SIZE;
      const pageEntries = scored.slice(start, start + PAGE_SIZE);
      currentPageItems = pageEntries.map((x) => x.paper);

      if (countEl) {
        countEl.textContent = "当前筛选 " + scored.length + " 篇（第 " + currentPage + "/" + totalPages + " 页 · 追踪池未收录 " + visible.length + " 篇）";
      }

      if (!pageEntries.length) {
        listEl.innerHTML = '<p class="note">当前筛选条件下暂无未收录论文。' + (hiddenCount > 0 ? ' 您已收入资源库的 ' + hiddenCount + ' 篇论文请在<a href="library.html">我的资源库</a>中查看。' : '') + '</p>';
        if (paginationEl) paginationEl.innerHTML = "";
        return;
      }

      listEl.innerHTML = pageEntries.map((entry, idx) => {
        const p = entry.paper;
        const info = entry.info;
        const jMeta = p.journal_id ? journalById.get(p.journal_id) : null;
        const authors = (p.authors || []).slice(0, 5).join(", ") + ((p.authors || []).length >= 5 ? " et al." : "");
        const hasAbs = Boolean(p.abstract && p.abstract.trim());
        const kws = Array.isArray(p.keywords) ? p.keywords.slice(0, 5) : [];
        const reasonChips = [];
        if (info.matchedTopics && info.matchedTopics.length) {
          reasonChips.push('<span class="reason-chip reason-chip--match">推荐匹配: ' + esc(info.matchedTopics.join(" / ")) + '</span>');
        }
        if (info.stars === 1 || info.stars === 2) {
          reasonChips.push('<span class="reason-chip reason-chip--low">★ ' + info.stars + ' · 低频展示</span>');
        }
        if (info.views > 0) {
          reasonChips.push('<span class="reason-chip reason-chip--viewed">已阅 ' + info.views + ' 次 · 已降频</span>');
        }
        if (p.source_mode === "backfill") {
          reasonChips.push('<span class="reason-chip reason-chip--bf">历史回溯 ' + esc(p.year || String(p.date || "").slice(0, 4)) + '</span>');
        }

        return (
          '<article class="paper tracker-card ' + (info.views > 0 ? "is-viewed" : "") + (info.stars > 0 && info.stars <= 2 ? " is-low-rated" : "") + '" data-idx="' + idx + '" data-paper-key="' + esc(rec ? rec.paperKey(p) : paperKey(p)) + '" data-score="' + esc(info.score) + '">' +
            '<div class="paper-badges">' +
              '<span class="tag year">' + esc(formatShortDate(p.date) || "日期未知") + '</span>' +
              (p.tier_label ? '<span class="tag tier-tag tier-' + esc(p.tier || "tier0") + '">' + esc(p.tier_label) + '</span>' : '') +
              '<span class="tag">' + esc(p.journal_short || p.category) + '</span>' +
              (jMeta && jMeta.badge ? '<span class="tag oa-tag">' + esc(jMeta.badge) + '</span>' : '') +
              (p.cited_by_count ? '<span class="tag unverified">被引 ' + esc(p.cited_by_count) + '</span>' : '') +
              reasonChips.join("") +
            '</div>' +
            '<h3><a href="' + esc(p.url || "#") + '" target="_blank" rel="noopener" data-view-link="' + idx + '">' + esc(p.title) + '</a></h3>' +
            '<p class="meta-line">' +
              '<span>' + esc(authors || "作者待补充") + '</span>' +
              (p.journal ? '<span>· ' + esc(p.journal) + '</span>' : '') +
              (p.doi ? '<span>· <a href="https://doi.org/' + esc(p.doi) + '" target="_blank" rel="noopener" data-view-link="' + idx + '">DOI: ' + esc(p.doi) + '</a></span>' : '') +
            '</p>' +
            (kws.length ? '<div class="paper-keywords">' + kws.map((kw) => '<button type="button" class="kw-chip" data-kw="' + esc(kw) + '">' + esc(kw) + '</button>').join("") + '</div>' : '') +
            '<div class="paper-actions tracker-card__actions">' +
              '<button type="button" class="btn sm save-lib-btn" data-save-btn="' + idx + '">+ 收入资源库</button>' +
              renderStarButtons(idx, info.stars) +
              (hasAbs ? '<button type="button" class="btn sm" data-abs-btn="' + idx + '">展开摘要</button>' : '') +
              '<button type="button" class="btn sm mark-read-btn" data-mark-read="' + idx + '">' + (info.views > 0 ? "已阅 (" + info.views + ")" : "标为已阅") + '</button>' +
              (mode === "journals" && rec && rec.dismissPaper ? '<label class="btn sm dismiss-paper-btn" title="勾选后永久不再推荐这篇论文"><input type="checkbox" data-dismiss="' + idx + '" aria-label="' + esc("不再推荐：" + (p.title || "")) + '"><span>不再推荐</span></label>' : '') +
              (localPdfState.bound ? '<button type="button" class="btn sm local-pdf-btn" data-pdf-btn="' + idx + '">打开本机 PDF</button>' : '') +
            '</div>' +
            (hasAbs ? '<div class="abstract-box" id="abs-' + idx + '" hidden>' + esc(p.abstract) + '</div>' : '') +
          '</article>'
        );
      }).join("");

      // Bind save-to-library (immediate hide!)
      listEl.querySelectorAll("[data-save-btn]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const p = currentPageItems[Number(btn.dataset.saveBtn)];
          if (!p) return;
          toggleSavePaper(Object.assign({}, p, { source_page: PAGE }));
          renderAll();
          showToast('已收入资源库并从追踪列表移出，可在「资源库」中查看 · <a href="library.html">前往资源库 &rarr;</a>');
        });
      });

      // Bind 1-5 star ratings
      listEl.querySelectorAll("[data-rate-star]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!rec) return;
          const idx = Number(btn.dataset.rateIdx);
          const star = Number(btn.dataset.rateStar);
          const p = currentPageItems[idx];
          if (!p) return;
          const newStar = rec.setRating(p, star);
          // Update card stars and preference drawer immediately without jarring jump
          const card = btn.closest("article");
          if (card) {
            const grp = card.querySelector(".star-rating");
            if (grp) grp.outerHTML = renderStarButtons(idx, newStar);
            card.classList.toggle("is-low-rated", newStar > 0 && newStar <= 2);
            const updatedScore = rec.scorePaper(p);
            card.dataset.score = String(updatedScore.score);
            // Re-bind stars on this card
            card.querySelectorAll("[data-rate-star]").forEach((nb) => {
              nb.addEventListener("click", () => {
                rec.setRating(p, Number(nb.dataset.rateStar));
                renderAll();
              });
            });
          }
          const { hiddenCount: hc } = getVisiblePool();
          renderPrefDrawer(hc);
          if (newStar === 0) showToast("已取消该论文评分，偏好权重已同步更新。");
          else if (newStar <= 2) showToast("已评 " + newStar + "★：该论文及相关主题将在后续推荐中大幅降频。");
          else if (newStar >= 4) showToast("已评 " + newStar + "★：已记忆该论文的主题与期刊偏好，相似新文将优先推荐。");
          else showToast("已评 3★（中性）。");
        });
      });

      // Bind abstract toggle -> records view
      listEl.querySelectorAll("[data-abs-btn]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.absBtn);
          const box = document.getElementById("abs-" + idx);
          if (!box) return;
          const opening = box.hidden;
          box.hidden = !box.hidden;
          btn.textContent = box.hidden ? "展开摘要" : "收起摘要";
          if (opening && rec && currentPageItems[idx]) {
            const v = rec.recordView(currentPageItems[idx]);
            const card = btn.closest("article");
            if (card) {
              card.classList.add("is-viewed");
              const mbtn = card.querySelector("[data-mark-read]");
              if (mbtn) mbtn.textContent = "已阅 (" + v + ")";
              card.dataset.score = String(rec.scorePaper(currentPageItems[idx]).score);
            }
            const { hiddenCount: hc } = getVisiblePool();
            renderPrefDrawer(hc);
          }
        });
      });

      // Bind title/DOI link clicks -> records view
      listEl.querySelectorAll("[data-view-link]").forEach((a) => {
        a.addEventListener("click", () => {
          const idx = Number(a.dataset.viewLink);
          if (rec && currentPageItems[idx]) {
            rec.recordView(currentPageItems[idx]);
          }
        });
      });

      // Bind explicit "标为已阅"
      listEl.querySelectorAll("[data-mark-read]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.markRead);
          if (!rec || !currentPageItems[idx]) return;
          const v = rec.recordView(currentPageItems[idx]);
          btn.textContent = "已阅 (" + v + ")";
          const card = btn.closest("article");
          if (card) {
            card.classList.add("is-viewed");
            card.dataset.score = String(rec.scorePaper(currentPageItems[idx]).score);
          }
          const { hiddenCount: hc } = getVisiblePool();
          renderPrefDrawer(hc);
          showToast("已记录阅读（累计 " + v + " 次），后续推荐频率已降低。");
        });
      });

      // Bind permanent dismissal
      listEl.querySelectorAll("[data-dismiss]").forEach((input) => {
        input.addEventListener("change", () => {
          if (!input.checked || !rec) return;
          const p = currentPageItems[Number(input.dataset.dismiss)];
          if (!p || !rec.dismissPaper(p)) {
            input.checked = false;
            return;
          }
          const y = window.scrollY;
          renderAll();
          window.scrollTo({ top: y, behavior: "instant" });
          showToast("已设为不再推荐，这篇论文不会再出现在推荐列表中。");
        });
      });

      // Bind keyword chips -> quick search
      listEl.querySelectorAll("[data-kw]").forEach((chip) => {
        chip.addEventListener("click", () => {
          if (searchEl) {
            searchEl.value = chip.dataset.kw;
            currentPage = 1;
            renderAll();
          }
        });
      });

      // Bind local PDF
      listEl.querySelectorAll("[data-pdf-btn]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const p = currentPageItems[Number(btn.dataset.pdfBtn)];
          if (p) openLocalPdfForPaper(p);
        });
      });

      // Render pagination
      if (paginationEl) {
        if (totalPages <= 1) {
          paginationEl.innerHTML = "";
        } else {
          let pHtml = '<button type="button" class="btn sm" data-page="' + Math.max(1, currentPage - 1) + '"' + (currentPage === 1 ? " disabled" : "") + '>&larr; 上一页</button>';
          pHtml += '<span class="pagination-info">第 ' + currentPage + ' / ' + totalPages + ' 页</span>';
          pHtml += '<button type="button" class="btn sm" data-page="' + Math.min(totalPages, currentPage + 1) + '"' + (currentPage === totalPages ? " disabled" : "") + '>下一页 &rarr;</button>';
          paginationEl.innerHTML = pHtml;
          paginationEl.querySelectorAll("[data-page]").forEach((pb) => {
            pb.addEventListener("click", () => {
              if (rec && currentPageItems.length) rec.recordImpressions(currentPageItems);
              currentPage = Number(pb.dataset.page);
              renderAll();
              window.scrollTo({ top: 0, behavior: "smooth" });
            });
          });
        }
      }
    }

    if (journalEl) {
      journalEl.addEventListener("change", () => {
        activeJournal = journalEl.value;
        currentPage = 1;
        renderAll();
      });
    }
    if (yearEl) {
      yearEl.addEventListener("change", () => {
        activeYear = yearEl.value;
        currentPage = 1;
        renderAll();
      });
    }
    if (sourceEl) {
      sourceEl.addEventListener("change", () => {
        activeSource = sourceEl.value;
        currentPage = 1;
        renderAll();
      });
    }
    if (searchEl) {
      searchEl.addEventListener("input", () => {
        currentPage = 1;
        renderAll();
      });
    }
    if (sortEl) {
      sortEl.addEventListener("change", () => {
        currentPage = 1;
        renderAll();
      });
    }
    if (refreshBtn) {
      refreshBtn.addEventListener("click", () => {
        if (rec && currentPageItems.length) rec.recordImpressions(currentPageItems);
        if (sortEl) sortEl.value = "smart";
        currentPage = 1;
        renderAll();
        showToast("已记录当前批次展示并换入新一轮推荐。");
      });
    }
    if (prefToggleBtn && prefDrawer) {
      prefToggleBtn.addEventListener("click", () => {
        const opening = prefDrawer.hidden;
        prefDrawer.hidden = !opening;
        prefToggleBtn.setAttribute("aria-expanded", opening ? "true" : "false");
        prefToggleBtn.classList.toggle("is-active", opening);
      });
    }
    if (prefExportBtn && rec) {
      prefExportBtn.addEventListener("click", () => {
        downloadFile("pfzhao-tracker-preferences.json", rec.exportJson(), "application/json;charset=utf-8");
        showToast("已导出本机推荐偏好与浏览记忆备份。");
      });
    }
    if (prefImportBtn && prefImportFile && rec) {
      prefImportBtn.addEventListener("click", () => prefImportFile.click());
      prefImportFile.addEventListener("change", async () => {
        const file = prefImportFile.files && prefImportFile.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          rec.importJson(text);
          renderAll();
          showToast("已成功导入推荐偏好与浏览记忆。");
        } catch (err) {
          showToast("导入失败：JSON 格式无效。");
        }
        prefImportFile.value = "";
      });
    }
    if (prefResetBtn && rec) {
      prefResetBtn.addEventListener("click", () => {
        if (!window.confirm("确认清空本机所有浏览次数、星级评分与主题偏好记忆？")) return;
        rec.resetAll();
        renderAll();
        showToast("已重置全部浏览与推荐记忆。");
      });
    }

    if (mode === "journals" && rec) {
      window.addEventListener("pfz:tracker-dismissals-changed", () => renderAll());
    }

    renderAll();
  }

  function initPublicationsPage() {
    const container = document.getElementById("pub-groups-root");
    if (!container) return;

    const dirPills = document.getElementById("pub-dir-pills");
    const yearSel = document.getElementById("pub-year");
    const sciSel = document.getElementById("pub-sci");
    const casSel = document.getElementById("pub-cas");
    const sortSel = document.getElementById("pub-sort");
    const searchEl = document.getElementById("pub-search");
    const countEl = document.getElementById("pub-count");
    const resetBtn = document.getElementById("pub-reset");

    const cards = Array.from(container.querySelectorAll("article.paper"));
    const years = new Set();

    cards.forEach((card, i) => {
      const y = card.dataset.year || "";
      if (y) years.add(y);
      const titleEl = card.querySelector("h3");
      const doiEl = card.querySelector('a[href*="doi.org/"]');
      const paper = {
        id: card.dataset.doi || ("pub-" + i),
        title: titleEl ? titleEl.textContent.trim() : "",
        authors: (card.dataset.authors || "").split(",").map((s) => s.trim()).filter(Boolean),
        journal: card.dataset.venue || "",
        date: y,
        doi: card.dataset.doi || (doiEl ? doiEl.href.replace(/^https?:\/\/doi\.org\//i, "") : ""),
        url: doiEl ? doiEl.href : "",
        category: card.dataset.dirLabel || "",
        source_page: "publications",
      };

      let act = card.querySelector(".paper-actions");
      if (!act) {
        act = document.createElement("div");
        act.className = "paper-actions";
        card.appendChild(act);
      }

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      const saved = isSavedInLibrary(paper);
      saveBtn.className = "btn sm " + (saved ? "saved" : "");
      saveBtn.textContent = saved ? "已收录到资源库" : "+ 收录到资源库";
      saveBtn.addEventListener("click", () => {
        const nowSaved = toggleSavePaper(paper);
        saveBtn.classList.toggle("saved", nowSaved);
        saveBtn.textContent = nowSaved ? "已收录到资源库" : "+ 收录到资源库";
      });
      act.appendChild(saveBtn);

      if (localPdfState.bound) {
        const pdfBtn = document.createElement("button");
        pdfBtn.type = "button";
        pdfBtn.className = "btn sm local-pdf-btn";
        pdfBtn.textContent = "打开本机 PDF";
        pdfBtn.addEventListener("click", () => openLocalPdfForPaper(paper));
        act.appendChild(pdfBtn);
      }
    });

    if (yearSel) {
      Array.from(years).sort((a, b) => b.localeCompare(a)).forEach((y) => {
        const opt = document.createElement("option");
        opt.value = y;
        opt.textContent = y + " 年";
        yearSel.appendChild(opt);
      });
    }

    const params = new URLSearchParams(window.location.search);
    let activeDir = params.get("dir") || "ALL";
    if (searchEl && params.get("q")) searchEl.value = params.get("q");

    const casRank = { "中科院1区": 1, "中科院2区": 2, "中科院3区": 3, "中科院4区": 4, "暂未标注": 9 };

    function applyFilters() {
      const yVal = yearSel ? yearSel.value : "ALL";
      const sciVal = sciSel ? sciSel.value : "ALL";
      const casVal = casSel ? casSel.value : "ALL";
      const sortVal = sortSel ? sortSel.value : "year-desc";
      const q = (searchEl ? searchEl.value : "").trim().toLowerCase();

      let visible = 0;
      const groups = Array.from(container.querySelectorAll("section.group"));

      groups.forEach((sec) => {
        const secId = sec.id;
        const secCards = Array.from(sec.querySelectorAll("article.paper"));
        let secVisible = 0;

        secCards.sort((a, b) => {
          const ya = Number(a.dataset.year || 0);
          const yb = Number(b.dataset.year || 0);
          if (sortVal === "year-asc") return ya - yb;
          if (sortVal === "cas-asc") {
            const ra = casRank[a.dataset.cas || "暂未标注"] || 9;
            const rb = casRank[b.dataset.cas || "暂未标注"] || 9;
            if (ra !== rb) return ra - rb;
            return yb - ya;
          }
          return yb - ya;
        });
        secCards.forEach((c) => sec.appendChild(c));

        secCards.forEach((card) => {
          let show = true;
          if (activeDir !== "ALL" && secId !== activeDir) show = false;
          if (show && yVal !== "ALL" && card.dataset.year !== yVal) show = false;
          if (show && sciVal !== "ALL") {
            const isSci = card.dataset.sci === "SCI";
            if (sciVal === "SCI" && !isSci) show = false;
            if (sciVal === "NON_SCI" && isSci) show = false;
          }
          if (show && casVal !== "ALL" && (card.dataset.cas || "暂未标注") !== casVal) show = false;
          if (show && q && !card.textContent.toLowerCase().includes(q)) show = false;
          card.hidden = !show;
          if (show) { secVisible++; visible++; }
        });

        if (secCards.length === 0) {
          sec.hidden = (activeDir !== "ALL" && activeDir !== secId) || Boolean(q) || yVal !== "ALL" || sciVal !== "ALL" || casVal !== "ALL";
        } else {
          sec.hidden = secVisible === 0;
        }
      });

      if (countEl) countEl.textContent = "共显示 " + visible + " / " + cards.length + " 篇已核对论文";
    }

    if (dirPills) {
      dirPills.querySelectorAll(".pill-btn").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.dir === activeDir);
        btn.addEventListener("click", () => {
          activeDir = btn.dataset.dir;
          dirPills.querySelectorAll(".pill-btn").forEach((b) => b.classList.toggle("is-active", b === btn));
          applyFilters();
        });
      });
    }

    [yearSel, sciSel, casSel, sortSel].forEach((el) => { if (el) el.addEventListener("change", applyFilters); });
    if (searchEl) searchEl.addEventListener("input", applyFilters);
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        activeDir = "ALL";
        if (dirPills) dirPills.querySelectorAll(".pill-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.dir === "ALL"));
        if (yearSel) yearSel.value = "ALL";
        if (sciSel) sciSel.value = "ALL";
        if (casSel) casSel.value = "ALL";
        if (sortSel) sortSel.value = "year-desc";
        if (searchEl) searchEl.value = "";
        applyFilters();
      });
    }

    applyFilters();
  }

  function toBibTeX(items) {
    return items.map((p, i) => {
      const year = String(p.date || "").slice(0, 4) || "2026";
      const firstAuthor = ((p.authors || [])[0] || "paper").split(/\s+/).pop().replace(/[^a-zA-Z0-9]/g, "") || "ref";
      const key = firstAuthor.toLowerCase() + year + "_" + (i + 1);
      return [
        "@article{" + key + ",",
        "  title = {" + (p.title || "") + "},",
        "  author = {" + (p.authors || []).join(" and ") + "},",
        "  journal = {" + (p.journal || "") + "},",
        "  year = {" + year + "},",
        p.doi ? "  doi = {" + p.doi + "}," : "",
        p.url ? "  url = {" + p.url + "}," : "",
        "}",
      ].filter(Boolean).join("\n");
    }).join("\n\n") + "\n";
  }

  function toRIS(items) {
    return items.map((p) => {
      const lines = ["TY  - JOUR", "TI  - " + (p.title || "")];
      (p.authors || []).forEach((a) => lines.push("AU  - " + a));
      if (p.journal) lines.push("JO  - " + p.journal);
      if (p.date) lines.push("PY  - " + String(p.date).slice(0, 4));
      if (p.doi) lines.push("DO  - " + p.doi);
      if (p.url) lines.push("UR  - " + p.url);
      if (p.note) lines.push("N1  - " + p.note);
      lines.push("ER  - ");
      return lines.join("\n");
    }).join("\n\n") + "\n";
  }

  function toMarkdown(items) {
    return "# 我的科研资源库\n\n" + items.map((p, i) =>
      (i + 1) + ". **" + (p.title || "") + "** — " + (p.authors || []).join(", ") +
      (p.journal ? " (*" + p.journal + "*)" : "") +
      (p.date ? ", " + formatShortDate(p.date) : "") +
      (p.doi ? " [DOI](https://doi.org/" + p.doi + ")" : (p.url ? " [Link](" + p.url + ")" : "")) +
      (p.tags && p.tags.length ? " `" + p.tags.join("` `") + "`" : "") +
      (p.note ? "\n   - 笔记：" + p.note : "")
    ).join("\n") + "\n";
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function initLibraryPage() {
    const listEl = document.getElementById("lib-list");
    const countEl = document.getElementById("lib-count");
    const searchEl = document.getElementById("lib-search");
    const tagSel = document.getElementById("lib-tag-filter");
    const originSel = document.getElementById("lib-origin-filter");
    const bindBtn = document.getElementById("bind-local-pdf-btn");
    const unbindBtn = document.getElementById("unbind-local-pdf-btn");
    const pdfStatusEl = document.getElementById("local-pdf-status");
    if (!listEl) return;

    const selectedKeys = new Set();

    function refreshPdfStatus() {
      if (!pdfStatusEl) return;
      if (!("showDirectoryPicker" in window)) {
        pdfStatusEl.textContent = "当前浏览器不支持 File System Access API，请在本机 Chrome 或 Edge 桌面版中使用此功能。";
        if (bindBtn) bindBtn.disabled = true;
        if (unbindBtn) unbindBtn.hidden = true;
        return;
      }
      if (localPdfState.bound && localPdfState.dirHandle) {
        const extra = localPdfState.indexed ? ("，已索引 " + localPdfState.files.length + " 个本机 PDF 文件") : "（点击任意“打开本机 PDF”按钮时将请求一次读取授权）";
        pdfStatusEl.textContent = "已关联本机文件夹：「" + localPdfState.dirHandle.name + "」" + extra + "。仅在当前浏览器生效，绝不上传任何文件。";
        if (unbindBtn) unbindBtn.hidden = false;
      } else {
        pdfStatusEl.textContent = "当前未关联本机 PDF 文件夹。未关联时，全站不显示任何本地 PDF 按钮（对公开访客完全不可见）。";
        if (unbindBtn) unbindBtn.hidden = true;
      }
    }

    if (bindBtn) {
      bindBtn.addEventListener("click", async () => {
        try {
          const handle = await window.showDirectoryPicker({ mode: "read" });
          await idbSet("pdfDirHandle", handle);
          localPdfState.bound = true;
          localPdfState.dirHandle = handle;
          await indexLocalPdfs(true);
          refreshPdfStatus();
          renderLibrary();
        } catch (err) {
          if (err && err.name !== "AbortError") alert("绑定失败：" + err.message);
        }
      });
    }

    if (unbindBtn) {
      unbindBtn.addEventListener("click", async () => {
        await idbDel("pdfDirHandle");
        await idbDel("pdfPaperLinks");
        localPdfState.bound = false;
        localPdfState.dirHandle = null;
        localPdfState.files = [];
        localPdfState.links = {};
        localPdfState.indexed = false;
        refreshPdfStatus();
        renderLibrary();
      });
    }

    function getFiltered() {
      const all = getMergedLibrary();
      const q = (searchEl ? searchEl.value : "").trim().toLowerCase();
      const tVal = tagSel ? tagSel.value : "ALL";
      const oVal = originSel ? originSel.value : "ALL";
      return all.filter((p) => {
        if (tVal !== "ALL" && !(p.tags || []).includes(tVal)) return false;
        if (oVal !== "ALL" && p._origin !== oVal) return false;
        if (q) {
          const hay = (p.title + " " + (p.authors || []).join(" ") + " " + p.journal + " " + (p.tags || []).join(" ") + " " + (p.note || "")).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function refreshTagOptions() {
      if (!tagSel) return;
      const cur = tagSel.value;
      const tags = new Set();
      getMergedLibrary().forEach((p) => (p.tags || []).forEach((t) => t && tags.add(t)));
      tagSel.innerHTML = '<option value="ALL">全部标签</option>' +
        Array.from(tags).sort().map((t) => '<option value="' + esc(t) + '">' + esc(t) + '</option>').join("");
      if (Array.from(tags).includes(cur)) tagSel.value = cur;
    }

    function renderLibrary() {
      refreshTagOptions();
      const items = getFiltered();
      const total = getMergedLibrary().length;
      if (countEl) countEl.textContent = "共显示 " + items.length + " / " + total + " 篇收藏论文";

      if (!items.length) {
        listEl.innerHTML = '<p class="note">资源库为空，或当前筛选下无匹配条目。可在“科研成果”“期刊追踪”或“热点追踪”中勾选收录论文。</p>';
        return;
      }

      listEl.innerHTML = items.map((p, idx) => {
        const k = paperKey(p);
        const checked = selectedKeys.has(k);
        const originLabel = p._origin === "repo" ? "GitHub 已同步" : (p._origin === "both" ? "已同步 + 本地修改" : "仅本机浏览器");
        return (
          '<article class="paper">' +
            '<div class="paper-badges">' +
              '<label style="display:inline-flex;align-items:center;gap:4px;margin-right:6px;font-size:12px;"><input type="checkbox" data-sel="' + idx + '" ' + (checked ? "checked" : "") + '> 选择</label>' +
              '<span class="tag year">' + esc(formatShortDate(p.date) || "日期未知") + '</span>' +
              '<span class="tag">' + esc(originLabel) + '</span>' +
              (p.tags || []).map((t) => '<span class="tag unverified">' + esc(t) + '</span>').join("") +
            '</div>' +
            '<h3><a href="' + esc(p.url || (p.doi ? "https://doi.org/" + p.doi : "#")) + '" target="_blank" rel="noopener">' + esc(p.title) + '</a></h3>' +
            '<p class="meta-line">' +
              '<span>' + esc((p.authors || []).join(", ")) + '</span>' +
              (p.journal ? '<span>· ' + esc(p.journal) + '</span>' : '') +
              (p.doi ? '<span>· DOI: ' + esc(p.doi) + '</span>' : '') +
            '</p>' +
            '<div class="lib-note-row">' +
              '<input type="text" data-edit-tags="' + idx + '" value="' + esc((p.tags || []).join(", ")) + '" placeholder="标签（逗号分隔）">' +
              '<input type="text" data-edit-note="' + idx + '" value="' + esc(p.note || "") + '" placeholder="个人阅读笔记">' +
              '<button type="button" class="btn sm" data-save-meta="' + idx + '">保存备注</button>' +
            '</div>' +
            '<div class="paper-actions">' +
              (localPdfState.bound ? '<button type="button" class="btn sm local-pdf-btn" data-lib-pdf="' + idx + '">打开本机 PDF</button>' : '') +
              (p._origin !== "repo" ? '<button type="button" class="btn sm danger" data-del-local="' + idx + '">移出本机列表</button>' : '') +
            '</div>' +
          '</article>'
        );
      }).join("");

      listEl.querySelectorAll("[data-sel]").forEach((chk) => {
        chk.addEventListener("change", () => {
          const k = paperKey(items[Number(chk.dataset.sel)]);
          if (chk.checked) selectedKeys.add(k); else selectedKeys.delete(k);
        });
      });

      listEl.querySelectorAll("[data-save-meta]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.saveMeta);
          const p = items[idx];
          const tagsInput = listEl.querySelector('[data-edit-tags="' + idx + '"]');
          const noteInput = listEl.querySelector('[data-edit-note="' + idx + '"]');
          const newTags = (tagsInput ? tagsInput.value : "").split(/[,，]/).map((s) => s.trim()).filter(Boolean);
          const newNote = noteInput ? noteInput.value.trim() : "";
          const local = readLocalLibrary();
          const k = paperKey(p);
          const pos = local.findIndex((x) => paperKey(x) === k);
          const updated = Object.assign({}, p, { tags: newTags, note: newNote, saved_at: new Date().toISOString().slice(0, 19) + "Z" });
          delete updated._origin;
          if (pos >= 0) local[pos] = updated; else local.unshift(updated);
          writeLocalLibrary(local);
          btn.textContent = "已保存";
          setTimeout(() => renderLibrary(), 400);
        });
      });

      listEl.querySelectorAll("[data-del-local]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const k = paperKey(items[Number(btn.dataset.delLocal)]);
          const local = readLocalLibrary().filter((x) => paperKey(x) !== k);
          selectedKeys.delete(k);
          writeLocalLibrary(local);
          renderLibrary();
        });
      });

      listEl.querySelectorAll("[data-lib-pdf]").forEach((btn) => {
        btn.addEventListener("click", () => openLocalPdfForPaper(items[Number(btn.dataset.libPdf)]));
      });
      window.dispatchEvent(new CustomEvent("pfz:library-rendered"));
    }

    function getExportTarget() {
      const filtered = getFiltered();
      if (selectedKeys.size > 0) {
        return filtered.filter((p) => selectedKeys.has(paperKey(p)));
      }
      return filtered;
    }

    const bindExport = (id, fn, filename, mime) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("click", () => {
        const target = getExportTarget();
        if (!target.length) return alert("当前没有可导出的论文条目。");
        downloadFile(filename, fn(target), mime);
      });
    };
    bindExport("exp-bib", toBibTeX, "pfzhao-library.bib", "application/x-bibtex;charset=utf-8");
    bindExport("exp-ris", toRIS, "pfzhao-library.ris", "application/x-research-info-systems;charset=utf-8");
    bindExport("exp-md", toMarkdown, "pfzhao-library.md", "text/markdown;charset=utf-8");
    bindExport("exp-json", (arr) => JSON.stringify({ updated_at: new Date().toISOString(), items: arr.map(({ _origin, ...rest }) => rest) }, null, 2), "pfzhao-library.json", "application/json;charset=utf-8");

    const syncBtn = document.getElementById("sync-github-btn");
    if (syncBtn) {
      syncBtn.addEventListener("click", () => {
        const target = getExportTarget().map(({ _origin, ...rest }) => rest);
        if (!target.length) return alert("当前没有可同步的论文条目。");
        const compact = JSON.stringify({ items: target });
        const body = "由科研科普站「我的资源库」自动生成，提交后 GitHub Actions 将自动合并到 `data/library.json` 并关闭本 Issue。\n\n```json\n" + compact + "\n```\n";
        const title = "[Library Sync] 同步 " + target.length + " 篇文献 (" + formatShortDate(new Date().toISOString()) + ")";
        const url = "https://github.com/" + GITHUB_REPO + "/issues/new?title=" + encodeURIComponent(title) + "&body=" + encodeURIComponent(body);
        if (url.length > 7500) {
          if (navigator.clipboard) navigator.clipboard.writeText(body).catch(() => {});
          alert("条目较多，URL 超长。已尝试将同步 JSON 复制到剪贴板，请在打开的 Issue 页面粘贴正文并提交。");
          window.open("https://github.com/" + GITHUB_REPO + "/issues/new?title=" + encodeURIComponent(title), "_blank", "noopener");
        } else {
          window.open(url, "_blank", "noopener");
        }
      });
    }

    if (searchEl) searchEl.addEventListener("input", renderLibrary);
    if (tagSel) tagSel.addEventListener("change", renderLibrary);
    if (originSel) originSel.addEventListener("change", renderLibrary);

    window.PfzApp = Object.assign(window.PfzApp || {}, {
      paperKey,
      getFilteredLibrary: getFiltered,
      refreshLibraryUI: () => {
        updateLibraryBadge();
        renderLibrary();
      },
    });
    refreshPdfStatus();
    renderLibrary();
  }

  function loadGitHubPrivateSync() {
    if (document.getElementById("pfz-gh-sync-js")) return;
    const ver = "20261229dismiss";
    if (!document.getElementById("pfz-gh-sync-css")) {
      const link = document.createElement("link");
      link.id = "pfz-gh-sync-css";
      link.rel = "stylesheet";
      link.href = ROOT + "assets/github-sync.css?v=" + ver;
      document.head.appendChild(link);
    }
    const script = document.createElement("script");
    script.id = "pfz-gh-sync-js";
    script.src = ROOT + "assets/github-sync.js?v=" + ver;
    script.defer = true;
    document.head.appendChild(script);
  }

  function initMembershipEntries() {
    let root = ROOT;
    if (!root && !document.body.hasAttribute("data-root")) {
      const own = Array.from(document.scripts).find(s => /(?:^|\/)assets\/app\.js(?:\?|$)/.test(s.getAttribute("src") || ""));
      if (own) root = (own.getAttribute("src") || "").replace(/assets\/app\.js(?:\?.*)?$/, "");
    }
    function makeLink(cls) {
      const a = document.createElement("a");
      if (cls) a.className = cls;
      a.href = root + "membership.html";
      a.textContent = "会员与合作";
      a.dataset.membershipEntry = "true";
      if (PAGE === "membership") a.setAttribute("aria-current", "page");
      return a;
    }
    const drawerNav = document.querySelector("#nav-drawer .drawer-sections") || document.getElementById("nav-drawer");
    if (drawerNav && !drawerNav.querySelector('[data-membership-entry]')) {
      drawerNav.appendChild(makeLink("drawer-section-link"));
    }
    const footer = document.querySelector("footer.site-footer") || document.querySelector("footer");
    if (footer && !footer.querySelector('[data-membership-entry]')) {
      const col = Array.from(footer.querySelectorAll(".footer-col")).find(c => {
        const h = c.querySelector("h4");
        return h && h.textContent.trim() === "站内栏目";
      });
      const list = col && col.querySelector("ul");
      if (list) {
        const li = document.createElement("li");
        li.appendChild(makeLink(""));
        list.appendChild(li);
      } else {
        const div = document.createElement("div");
        div.style.marginTop = "12px";
        div.appendChild(makeLink(""));
        footer.appendChild(div);
      }
    }

    const banners = Array.from(document.querySelectorAll("[data-membership-banner]"));
    if (!banners.length) return;
    if (!document.getElementById("pfz-membership-banner-css")) {
      const style = document.createElement("style");
      style.id = "pfz-membership-banner-css";
      style.textContent =
        ".pfz-mem-banner{display:flex;align-items:center;justify-content:space-between;gap:8px 18px;" +
        "margin:18px 0;padding:12px 14px 12px 18px;background:var(--surface);border:1px solid var(--border);" +
        "border-left:3px solid var(--accent);color:var(--ink-secondary);font-size:13.5px;line-height:1.6;min-width:0}" +
        ".pfz-mem-banner[hidden]{display:none!important}" +
        ".pfz-mem-banner p{margin:0;min-width:0;flex:1;overflow-wrap:anywhere}" +
        ".pfz-mem-banner a{font-weight:600;color:var(--accent);white-space:normal}" +
        ".pfz-mem-banner button{flex:none;border:0;background:transparent;color:var(--muted);" +
        "font-size:20px;line-height:1;width:30px;height:30px;padding:0;cursor:pointer;border-radius:2px}" +
        ".pfz-mem-banner button:hover{color:var(--ink);background:var(--surface-hover)}" +
        ".pfz-mem-banner button:focus-visible{outline:2px solid var(--accent-teal);outline-offset:2px}" +
        "@media(max-width:560px){.pfz-mem-banner{align-items:flex-start;padding:10px 8px 10px 12px;font-size:13px}}";
      document.head.appendChild(style);
    }
    banners.forEach(b => {
      const key = "pfz_membership_banner_dismissed_" + b.dataset.membershipBanner;
      try { if (localStorage.getItem(key) === "1") b.hidden = true; } catch (_) {}
      const close = b.querySelector("[data-membership-dismiss]");
      if (close) close.addEventListener("click", () => {
        b.hidden = true;
        try { localStorage.setItem(key, "1"); } catch (_) {}
      });
    });
  }

  async function boot() {
    window.PfzApp = Object.assign(window.PfzApp || {}, {
      paperKey,
      refreshLibraryUI: updateLibraryBadge,
    });
    initTheme();
    initNavigation();
    initMembershipEntries();
    loadGitHubPrivateSync();
    await Promise.all([loadRepoLibrary(), initLocalPdfState()]);
    initLiveTicker();

    if (PAGE === "home") await initHomeRail();
    else if (PAGE === "tracker-journals") await initTrackerPage("journals");
    else if (PAGE === "tracker-hotspots") await initTrackerPage("hotspots");
    else if (PAGE === "publications") initPublicationsPage();
    else if (PAGE === "library") initLibraryPage();
    else if (PAGE === "paper-detail") injectDetailPageLocalPdfButton();
  }

  function loadSiteStats() {
    if (document.getElementById("pfz-site-stats-js")) return;
    const own = document.currentScript || Array.from(document.scripts).find(s => /(?:^|\/)assets\/app\.js(?:\?|$)/.test(s.getAttribute("src") || ""));
    let root = ROOT;
    if (own && /(?:^|\/)assets\/app\.js(?:\?|$)/.test(own.getAttribute("src") || "")) {
      root = (own.getAttribute("src") || "").replace(/assets\/app\.js(?:\?.*)?$/, "");
    }
    const script = document.createElement("script");
    script.id = "pfz-site-stats-js";
    script.src = root + "assets/site-stats.js?v=20270102";
    script.async = true;
    document.head.appendChild(script);
  }

  try {
    loadSiteStats();
  } catch (_) {}

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
