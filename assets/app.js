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
      headlineEl.textContent = "点击查看 10 本交通与能源核心期刊最新论文追踪";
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
    if (!pillsEl || !listEl) return;

    const dataFile = mode === "journals" ? "data/journals.json" : "data/hotspots.json";
    let data;
    try {
      data = await fetchJson(dataFile);
    } catch (err) {
      listEl.innerHTML = '<p class="note">数据加载失败：' + esc(err.message) + '</p>';
      return;
    }

    const items = data.items || [];
    const groups = mode === "journals"
      ? (data.journals || []).map((j) => ({ key: j.name, label: j.short || j.name, count: j.count }))
      : (data.themes || []).map((t) => ({ key: t.key, label: t.label, count: t.count }));

    if (updatedEl) {
      updatedEl.textContent = "最近自动更新：" + formatShortDate(data.updated_at) + "（数据源：" + (data.source || "OpenAlex") + "）";
    }

    const params = new URLSearchParams(window.location.search);
    let activeKey = params.get(mode === "journals" ? "journal" : "theme") || "ALL";
    if (activeKey !== "ALL" && !groups.some((g) => g.key === activeKey)) activeKey = "ALL";
    if (searchEl && params.get("q")) searchEl.value = params.get("q");

    function renderPills() {
      const allBtn = '<button type="button" class="pill-btn ' + (activeKey === "ALL" ? "is-active" : "") + '" data-key="ALL">全部 <span class="cnt">' + items.length + '</span></button>';
      const rest = groups.map((g) =>
        '<button type="button" class="pill-btn ' + (activeKey === g.key ? "is-active" : "") + '" data-key="' + esc(g.key) + '">' +
          esc(g.label) + ' <span class="cnt">' + esc(g.count) + '</span>' +
        '</button>'
      ).join("");
      pillsEl.innerHTML = allBtn + rest;
      pillsEl.querySelectorAll(".pill-btn").forEach((b) => {
        b.addEventListener("click", () => {
          activeKey = b.dataset.key;
          renderPills();
          renderList();
        });
      });
    }

    function renderList() {
      const q = (searchEl ? searchEl.value : "").trim().toLowerCase();
      const sortBy = sortEl ? sortEl.value : "date-desc";
      let filtered = items.filter((p) => {
        if (activeKey !== "ALL" && p.category !== activeKey) return false;
        if (q) {
          const hay = (p.title + " " + (p.authors || []).join(" ") + " " + p.journal + " " + (p.abstract || "") + " " + p.category).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      filtered = filtered.slice().sort((a, b) => {
        if (sortBy === "date-asc") return String(a.date || "").localeCompare(String(b.date || ""));
        if (sortBy === "cited-desc") return (b.cited_by_count || 0) - (a.cited_by_count || 0);
        return String(b.date || "").localeCompare(String(a.date || ""));
      });

      if (countEl) countEl.textContent = "共显示 " + filtered.length + " / " + items.length + " 篇论文";
      if (!filtered.length) {
        listEl.innerHTML = '<p class="note">当前筛选条件下暂无匹配论文。</p>';
        return;
      }

      listEl.innerHTML = filtered.map((p, idx) => {
        const saved = isSavedInLibrary(p);
        const authors = (p.authors || []).slice(0, 6).join(", ") + ((p.authors || []).length > 6 ? " et al." : "");
        const hasAbs = Boolean(p.abstract && p.abstract.trim());
        return (
          '<article class="paper" data-idx="' + idx + '">' +
            '<div class="paper-badges">' +
              '<span class="tag year">' + esc(formatShortDate(p.date) || "日期未知") + '</span>' +
              '<span class="tag">' + esc(p.category) + '</span>' +
              (p.cited_by_count ? '<span class="tag unverified">被引 ' + esc(p.cited_by_count) + '</span>' : '') +
            '</div>' +
            '<h3><a href="' + esc(p.url || "#") + '" target="_blank" rel="noopener">' + esc(p.title) + '</a></h3>' +
            '<p class="meta-line">' +
              '<span>' + esc(authors || "作者待补充") + '</span>' +
              (p.journal ? '<span>· ' + esc(p.journal) + '</span>' : '') +
              (p.doi ? '<span>· <a href="https://doi.org/' + esc(p.doi) + '" target="_blank" rel="noopener">DOI: ' + esc(p.doi) + '</a></span>' : '') +
            '</p>' +
            '<div class="paper-actions">' +
              '<label class="btn sm ' + (saved ? "saved" : "") + '" style="cursor:pointer;">' +
                '<input type="checkbox" data-save-chk="' + idx + '" ' + (saved ? "checked" : "") + ' style="margin-right:4px;">' +
                '<span>' + (saved ? "已收录到资源库" : "收录到资源库") + '</span>' +
              '</label>' +
              (hasAbs ? '<button type="button" class="btn sm" data-abs-btn="' + idx + '">展开摘要</button>' : '') +
              (localPdfState.bound ? '<button type="button" class="btn sm local-pdf-btn" data-pdf-btn="' + idx + '">打开本机 PDF</button>' : '') +
            '</div>' +
            (hasAbs ? '<div class="abstract-box" id="abs-' + idx + '" hidden>' + esc(p.abstract) + '</div>' : '') +
          '</article>'
        );
      }).join("");

      listEl.querySelectorAll("[data-save-chk]").forEach((chk) => {
        chk.addEventListener("change", () => {
          const p = filtered[Number(chk.dataset.saveChk)];
          const nowSaved = toggleSavePaper(Object.assign({}, p, { source_page: PAGE }));
          chk.checked = nowSaved;
          const lbl = chk.closest("label");
          if (lbl) {
            lbl.classList.toggle("saved", nowSaved);
            const sp = lbl.querySelector("span");
            if (sp) sp.textContent = nowSaved ? "已收录到资源库" : "收录到资源库";
          }
        });
      });

      listEl.querySelectorAll("[data-abs-btn]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const box = document.getElementById("abs-" + btn.dataset.absBtn);
          if (!box) return;
          box.hidden = !box.hidden;
          btn.textContent = box.hidden ? "展开摘要" : "收起摘要";
        });
      });

      listEl.querySelectorAll("[data-pdf-btn]").forEach((btn) => {
        btn.addEventListener("click", () => {
          openLocalPdfForPaper(filtered[Number(btn.dataset.pdfBtn)]);
        });
      });
    }

    if (searchEl) searchEl.addEventListener("input", renderList);
    if (sortEl) sortEl.addEventListener("change", renderList);
    renderPills();
    renderList();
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

    refreshPdfStatus();
    renderLibrary();
  }

  async function boot() {
    initTheme();
    initNavigation();
    await Promise.all([loadRepoLibrary(), initLocalPdfState()]);
    initLiveTicker();

    if (PAGE === "home") await initHomeRail();
    else if (PAGE === "tracker-journals") await initTrackerPage("journals");
    else if (PAGE === "tracker-hotspots") await initTrackerPage("hotspots");
    else if (PAGE === "publications") initPublicationsPage();
    else if (PAGE === "library") initLibraryPage();
    else if (PAGE === "paper-detail") injectDetailPageLocalPdfButton();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
