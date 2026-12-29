/* 社科资讯与摘录笔记工作台 */
(function () {
  "use strict";

  const DATA_URL = "data/social-science.json";
  const LS_NOTES_KEY = "pfz_ss_notes_v1";
  const LS_DELETED_KEY = "pfz_ss_deleted_v1";
  const IDB_NAME = "pfzhao_social_science_db";
  const IDB_STORE = "kv";
  const IDB_VERSION = 1;

  const DOMAIN_TO_TOPIC = {
    traffic: "交通强国",
    logistics: "现代物流",
    low_altitude: "低空经济",
    energy_ev: "电动汽车充电与V2G",
    parking_urban: "城市停车",
    governance_fund: "国家治理",
  };

  let payload = { meta: {}, categories: [], sources: [], items: [] };
  let sourceMap = new Map();
  let statusMap = new Map();
  let notes = [];
  let deletedIds = new Set();

  let activeView = "feed";
  let feedDomain = "all";
  let feedCategory = "all";
  let feedSource = "all";
  let feedQuery = "";

  let notesQuery = "";
  let notesTopic = "all";
  let notesUsage = "all";

  let toastTimer = null;

  /* ---------- Dual Persistence: localStorage + IndexedDB ---------- */
  function openIdb() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return resolve(null);
      try {
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (err) {
        resolve(null);
      }
    });
  }

  async function idbGet(key) {
    try {
      const db = await openIdb();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function idbSet(key, val) {
    try {
      const db = await openIdb();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      /* ignore */
    }
  }

  function lsRead(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function lsWrite(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      /* ignore */
    }
  }

  async function loadPersistedState() {
    const lsNotes = lsRead(LS_NOTES_KEY, null);
    const idbNotes = await idbGet(LS_NOTES_KEY);
    if (Array.isArray(lsNotes) && lsNotes.length >= (Array.isArray(idbNotes) ? idbNotes.length : 0)) {
      notes = lsNotes;
    } else if (Array.isArray(idbNotes)) {
      notes = idbNotes;
      lsWrite(LS_NOTES_KEY, notes);
    } else {
      notes = [];
    }

    const lsDel = lsRead(LS_DELETED_KEY, null);
    const idbDel = await idbGet(LS_DELETED_KEY);
    deletedIds = new Set([
      ...(Array.isArray(lsDel) ? lsDel : []),
      ...(Array.isArray(idbDel) ? idbDel : []),
    ]);
  }

  async function saveNotes() {
    lsWrite(LS_NOTES_KEY, notes);
    await idbSet(LS_NOTES_KEY, notes);
  }

  async function saveDeleted() {
    const arr = Array.from(deletedIds);
    lsWrite(LS_DELETED_KEY, arr);
    await idbSet(LS_DELETED_KEY, arr);
  }

  /* ---------- Utilities ---------- */
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg) {
    const el = document.getElementById("ss-toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2600);
  }

  async function copyText(text, label) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      showToast(label || "已复制到剪贴板");
    } catch {
      showToast("复制失败，请手动选中复制");
    }
  }

  function todayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }

  /* ---------- View Switching ---------- */
  function switchView(view) {
    activeView = view;
    document.querySelectorAll(".ss-tab[data-view]").forEach((btn) => {
      const active = btn.dataset.view === view;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    const sections = {
      feed: document.getElementById("ss-view-feed"),
      notes: document.getElementById("ss-view-notes"),
      sources: document.getElementById("ss-view-sources"),
    };
    Object.entries(sections).forEach(([k, el]) => {
      if (el) el.hidden = k !== view;
    });
  }

  /* ---------- Render Stats ---------- */
  function updateStats() {
    const visibleItems = (payload.items || []).filter((it) => !deletedIds.has(it.id));
    const elArt = document.getElementById("ss-stat-articles");
    const elNotes = document.getElementById("ss-stat-notes");
    const elSources = document.getElementById("ss-stat-sources");
    const elUpdated = document.getElementById("ss-stat-updated");
    const tabFeed = document.getElementById("ss-tab-feed-count");
    const tabNotes = document.getElementById("ss-tab-notes-count");
    const tabSources = document.getElementById("ss-tab-sources-count");

    if (elArt) elArt.textContent = String(visibleItems.length);
    if (elNotes) elNotes.textContent = String(notes.length);
    if (elSources) elSources.textContent = String((payload.sources || []).length || 23);
    if (elUpdated) elUpdated.textContent = (payload.meta && payload.meta.updated_at) || "--";
    if (tabFeed) tabFeed.textContent = String(visibleItems.length);
    if (tabNotes) tabNotes.textContent = String(notes.length);
    if (tabSources) tabSources.textContent = String((payload.sources || []).length || 23);

    const delPill = document.getElementById("ss-deleted-pill");
    if (delPill) {
      if (deletedIds.size > 0) {
        delPill.hidden = false;
        delPill.textContent = "已删除 " + deletedIds.size + " 条 · 恢复";
      } else {
        delPill.hidden = true;
      }
    }
  }

  /* ---------- Populate Filter Controls & Datalist ---------- */
  function populateSelectors() {
    const catSel = document.getElementById("ss-filter-category");
    const srcSel = document.getElementById("ss-filter-source");
    const datalist = document.getElementById("ss-sources-datalist");

    if (catSel) {
      catSel.innerHTML = '<option value="all">全部 4 类来源</option>';
      (payload.categories || []).forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = c.short || c.name;
        catSel.appendChild(opt);
      });
    }

    if (srcSel) {
      srcSel.innerHTML = '<option value="all">全部 ' + (payload.sources || []).length + ' 个网站</option>';
      (payload.sources || []).forEach((s) => {
        const st = statusMap.get(s.id);
        const cnt = st ? st.count : 0;
        const opt = document.createElement("option");
        opt.value = s.id;
        opt.textContent = s.name + (cnt > 0 ? " (" + cnt + ")" : "");
        srcSel.appendChild(opt);
      });
    }

    if (datalist) {
      datalist.innerHTML = "";
      (payload.sources || []).forEach((s) => {
        const opt = document.createElement("option");
        opt.value = s.name;
        datalist.appendChild(opt);
      });
    }
  }

  /* ---------- Render View 1: Feed ---------- */
  function renderFeed() {
    const grid = document.getElementById("ss-feed-grid");
    const summary = document.getElementById("ss-feed-summary");
    if (!grid) return;

    const q = feedQuery.trim().toLowerCase();
    const list = (payload.items || []).filter((it) => {
      if (deletedIds.has(it.id)) return false;
      if (feedDomain !== "all" && it.domain !== feedDomain) return false;
      if (feedCategory !== "all" && it.category !== feedCategory) return false;
      if (feedSource !== "all" && it.source_id !== feedSource) return false;
      if (q) {
        const hay = (it.title + " " + it.source_name + " " + (it.domain_label || "") + " " + (it.tags || []).join(" ")).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const activeSrcCount = (payload.meta && payload.meta.active_sources) || 0;
    if (summary) {
      summary.textContent =
        "当前显示 " + list.length + " 条实时抓取资讯（本次成功抓取 " + activeSrcCount + "/" + (payload.sources || []).length + " 个官方站点；所有 23 个网站均可在「权威信息源」中一键站内检索）";
    }

    if (!list.length) {
      grid.innerHTML =
        '<div class="ss-empty-state" style="grid-column:1/-1;"><h3>当前筛选条件下暂无匹配资讯</h3><p>可切换其他研究方向、清空关键词，或前往「23 个权威信息源」使用站内定向检索。</p></div>';
      return;
    }

    grid.innerHTML = list
      .map((it) => {
        const src = sourceMap.get(it.source_id);
        const color = (src && src.color) || "#16324f";
        return (
          '<article class="ss-article-card" data-id="' + esc(it.id) + '">' +
          '  <div>' +
          '    <div class="ss-article-card__meta">' +
          '      <div class="ss-article-card__leftmeta">' +
          '        <span class="ss-source-badge"><span class="ss-source-dot" style="background:' + esc(color) + '"></span>' + esc(it.source_name) + '</span>' +
          '        <span class="ss-domain-chip">' + esc(it.domain_label || "政策研究") + '</span>' +
          '      </div>' +
          '      <span class="ss-date-label">' + esc(it.date || "近期") + '</span>' +
          '    </div>' +
          '    <h3 class="ss-article-card__title"><a href="' + esc(it.url) + '" target="_blank" rel="noopener">' + esc(it.title) + '</a></h3>' +
          '  </div>' +
          '  <div class="ss-article-card__actions">' +
          '    <div class="ss-article-card__actions-left">' +
          '      <button type="button" class="ss-btn ss-btn--sm ss-btn--accent" data-action="excerpt" data-id="' + esc(it.id) + '">摘录为笔记</button>' +
          '      <button type="button" class="ss-btn ss-btn--sm' + (isInLibrary({ url: it.url, title: it.title }) ? " is-saved" : "") + '" data-action="lib" data-id="' + esc(it.id) + '">' + (isInLibrary({ url: it.url, title: it.title }) ? "★ 已收藏" : "收藏到资源库") + '</button>' +
          '      <a class="ss-btn ss-btn--sm" href="' + esc(it.url) + '" target="_blank" rel="noopener">阅读原文 ↗</a>' +
          '    </div>' +
          '    <button type="button" class="ss-btn ss-btn--sm ss-btn--danger" data-action="delete-item" data-id="' + esc(it.id) + '">删除</button>' +
          '  </div>' +
          '</article>'
        );
      })
      .join("");
  }

  /* ---------- Notes Workbench ---------- */
  function getSelectedTopics() {
    const selected = [];
    document.querySelectorAll("#ss-topic-chips .ss-topic-chip.is-selected").forEach((b) => {
      if (b.dataset.topic) selected.push(b.dataset.topic);
    });
    const custom = (document.getElementById("note-custom-topic").value || "")
      .split(/[,，、;；]/)
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set([...selected, ...custom]));
  }

  function setSelectedTopics(topics) {
    const set = new Set(topics || []);
    const presetSet = new Set();
    document.querySelectorAll("#ss-topic-chips .ss-topic-chip").forEach((b) => {
      const t = b.dataset.topic;
      presetSet.add(t);
      b.classList.toggle("is-selected", set.has(t));
    });
    const custom = (topics || []).filter((t) => !presetSet.has(t));
    const customEl = document.getElementById("note-custom-topic");
    if (customEl) customEl.value = custom.join(", ");
  }

  function resetNoteForm() {
    const form = document.getElementById("ss-note-form");
    if (form) form.reset();
    document.getElementById("note-edit-id").value = "";
    setSelectedTopics([]);
    document.getElementById("ss-form-heading").textContent = "新建社科摘录笔记";
    document.getElementById("ss-form-submit").textContent = "保存摘录笔记";
    document.getElementById("ss-form-cancel-edit").hidden = true;
  }

  function prefillNoteFromArticle(article, quotes) {
    resetNoteForm();
    if (Array.isArray(quotes) && quotes.length) {
      document.getElementById("note-quotes").value = quotes.join("\n");
    }
    document.getElementById("note-title").value = article.title || "";
    document.getElementById("note-source").value = article.source_name || "";
    document.getElementById("note-date").value = article.date || "";
    document.getElementById("note-url").value = article.url || "";
    const mappedTopic = DOMAIN_TO_TOPIC[article.domain];
    if (mappedTopic) setSelectedTopics([mappedTopic]);
    switchView("notes");
    const card = document.getElementById("ss-note-form-card");
    if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => {
      const qEl = document.getElementById("note-quotes");
      if (qEl) qEl.focus();
    }, 250);
    showToast("已带入文章信息，请粘贴重点摘录语句并保存");
  }

  function startEditNote(noteId) {
    const note = notes.find((n) => n.id === noteId);
    if (!note) return;
    document.getElementById("note-edit-id").value = note.id;
    document.getElementById("note-title").value = note.title || "";
    document.getElementById("note-source").value = note.source || "";
    document.getElementById("note-date").value = note.date || "";
    document.getElementById("note-url").value = note.url || "";
    document.getElementById("note-usage").value = note.usage || "国社科申报书";
    document.getElementById("note-quotes").value = (note.quotes || []).join("\n");
    document.getElementById("note-commentary").value = note.commentary || "";
    setSelectedTopics(note.topics || []);
    document.getElementById("ss-form-heading").textContent = "正在编辑摘录笔记";
    document.getElementById("ss-form-submit").textContent = "更新笔记";
    document.getElementById("ss-form-cancel-edit").hidden = false;
    const card = document.getElementById("ss-note-form-card");
    if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function formatGbCitation(note) {
    const src = note.source || "佚名";
    const title = note.title || "无标题";
    const pubDate = note.date || "日期不详";
    const accDate = todayIso();
    const urlPart = note.url ? " " + note.url + "." : "";
    return "[1] " + src + ". " + title + "[EB/OL]. (" + pubDate + ")[" + accDate + "]." + urlPart;
  }

  function formatProseCitation(note) {
    const src = note.source || "相关报道";
    const year = (note.date && note.date.slice(0, 4)) || String(new Date().getFullYear());
    const firstQuote = (note.quotes && note.quotes[0]) || note.title || "";
    return "据" + src + "（" + year + "）指出：“" + firstQuote + "”";
  }

  function formatQuotesCopy(note) {
    const body = (note.quotes || []).map((q) => "“" + q + "”").join("\n");
    const attr = "—— " + (note.source || "") + "《" + (note.title || "") + "》" + (note.date ? "（" + note.date + "）" : "");
    return body + "\n" + attr + (note.url ? "\n" + note.url : "");
  }

  function refreshNotesTopicFilter() {
    const sel = document.getElementById("ss-notes-topic-filter");
    if (!sel) return;
    const prev = sel.value || "all";
    const allTopics = new Set();
    notes.forEach((n) => (n.topics || []).forEach((t) => allTopics.add(t)));
    sel.innerHTML = '<option value="all">全部方向标签</option>';
    Array.from(allTopics)
      .sort()
      .forEach((t) => {
        const opt = document.createElement("option");
        opt.value = t;
        opt.textContent = t;
        sel.appendChild(opt);
      });
    sel.value = allTopics.has(prev) ? prev : "all";
    notesTopic = sel.value;
  }

  function renderNotes() {
    refreshNotesTopicFilter();
    const listEl = document.getElementById("ss-notes-list");
    const countEl = document.getElementById("ss-notes-match-count");
    if (!listEl) return;

    const q = notesQuery.trim().toLowerCase();
    const filtered = notes.filter((n) => {
      if (notesTopic !== "all" && !(n.topics || []).includes(notesTopic)) return false;
      if (notesUsage !== "all" && n.usage !== notesUsage) return false;
      if (q) {
        const hay = [
          n.title,
          n.source,
          n.usage,
          (n.topics || []).join(" "),
          (n.quotes || []).join(" "),
          n.commentary || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (countEl) countEl.textContent = "共 " + filtered.length + " 条笔记";

    if (!filtered.length) {
      listEl.innerHTML = notes.length
        ? '<div class="ss-empty-state"><h3>未找到匹配的摘录笔记</h3><p>尝试放宽搜索关键词或重置方向/用途筛选条件。</p></div>'
        : '<div class="ss-empty-state"><h3>尚无已保存的社科摘录笔记</h3><p>在「最新资讯流」中点击任意文章的<strong>「摘录为笔记」</strong>自动带入标题与链接，或直接填写上方表单保存重点金句。所有笔记均永久保存在本机浏览器，支持随时一键复制 GB/T 7714 引用与导出 Markdown。</p><button type="button" class="ss-btn ss-btn--accent" id="ss-empty-go-feed">前往浏览最新资讯流</button></div>';
      const goBtn = document.getElementById("ss-empty-go-feed");
      if (goBtn) goBtn.addEventListener("click", () => switchView("feed"));
      return;
    }

    listEl.innerHTML = filtered
      .map((n) => {
        const titleHtml = n.url
          ? '<a href="' + esc(n.url) + '" target="_blank" rel="noopener">' + esc(n.title) + " ↗</a>"
          : esc(n.title);
        const quotesHtml = (n.quotes || [])
          .map((q) => '<blockquote class="ss-note-quote">' + esc(q) + "</blockquote>")
          .join("");
        const commentaryHtml = n.commentary
          ? '<div class="ss-note-commentary"><strong>个人批注：</strong>' + esc(n.commentary) + "</div>"
          : "";
        const topicChips = (n.topics || [])
          .map((t) => '<span class="ss-domain-chip">' + esc(t) + "</span>")
          .join("");

        return (
          '<article class="ss-note-card" data-note-id="' + esc(n.id) + '">' +
          '  <div class="ss-note-card__meta">' +
          '    <div class="ss-note-card__tags">' +
          '      <span class="ss-source-badge">' + esc(n.source) + "</span>" +
          '      <span class="ss-usage-badge">' + esc(n.usage || "政策参考") + "</span>" +
          topicChips +
          "    </div>" +
          '    <span class="ss-date-label">' + esc(n.date || "日期未填") + "</span>" +
          "  </div>" +
          '  <h3 class="ss-note-card__title">' + titleHtml + "</h3>" +
          '  <div class="ss-note-quotes">' + quotesHtml + "</div>" +
          commentaryHtml +
          '  <div class="ss-note-card__actions">' +
          '    <div class="ss-note-card__copy-group">' +
          '      <button type="button" class="ss-btn ss-btn--sm" data-note-action="copy-quote" data-note-id="' + esc(n.id) + '">复制摘录金句</button>' +
          '      <button type="button" class="ss-btn ss-btn--sm" data-note-action="copy-gb" data-note-id="' + esc(n.id) + '">复制 GB/T 7714 引用</button>' +
          '      <button type="button" class="ss-btn ss-btn--sm" data-note-action="copy-prose" data-note-id="' + esc(n.id) + '">复制行文引用句</button>' +
          "    </div>" +
          '    <div class="ss-note-card__edit-group">' +
          '      <button type="button" class="ss-btn ss-btn--sm" data-note-action="edit" data-note-id="' + esc(n.id) + '">编辑</button>' +
          '      <button type="button" class="ss-btn ss-btn--sm ss-btn--danger" data-note-action="delete" data-note-id="' + esc(n.id) + '">删除</button>' +
          "    </div>" +
          "  </div>" +
          "</article>"
        );
      })
      .join("");
  }

  function exportMarkdown() {
    if (!notes.length) {
      showToast("当前没有可导出的笔记");
      return;
    }
    const tick = String.fromCharCode(96);
    const lines = [
      "# 社科资讯摘录与引用笔记",
      "",
      "- 导出时间：" + todayIso(),
      "- 笔记总数：" + notes.length + " 条",
      "",
      "---",
      "",
    ];
    notes.forEach((n, idx) => {
      lines.push("## " + (idx + 1) + ". " + n.title);
      lines.push("");
      lines.push("- **来源**：" + n.source + (n.date ? "（" + n.date + "）" : ""));
      lines.push("- **用途**：" + (n.usage || "未分类"));
      if (n.topics && n.topics.length) lines.push("- **方向标签**：" + n.topics.join(" / "));
      if (n.url) lines.push("- **原文链接**：" + n.url);
      lines.push("");
      lines.push("### 重点摘录");
      (n.quotes || []).forEach((q) => lines.push("> " + q));
      lines.push("");
      if (n.commentary) {
        lines.push("### 个人批注");
        lines.push(n.commentary);
        lines.push("");
      }
      lines.push("### GB/T 7714 参考引用");
      lines.push(tick + formatGbCitation(n) + tick);
      lines.push("");
      lines.push("---");
      lines.push("");
    });
    downloadBlob(lines.join("\n"), "social-science-notes-" + todayIso() + ".md", "text/markdown;charset=utf-8");
    showToast("已导出 Markdown 笔记文件");
  }

  function exportJson() {
    if (!notes.length) {
      showToast("当前没有可导出的笔记");
      return;
    }
    const data = {
      exported_at: new Date().toISOString(),
      version: 1,
      notes,
    };
    downloadBlob(JSON.stringify(data, null, 2), "social-science-notes-" + todayIso() + ".json", "application/json;charset=utf-8");
    showToast("已导出 JSON 备份文件");
  }

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importJsonFile(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const incoming = Array.isArray(parsed) ? parsed : Array.isArray(parsed.notes) ? parsed.notes : null;
      if (!incoming) {
        showToast("JSON 格式不正确，未找到 notes 数组");
        return;
      }
      const existingIds = new Set(notes.map((n) => n.id));
      let added = 0;
      incoming.forEach((raw) => {
        if (!raw || !raw.title) return;
        const id = raw.id && !existingIds.has(raw.id) ? String(raw.id) : "note_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
        existingIds.add(id);
        notes.unshift({
          id,
          title: String(raw.title),
          source: String(raw.source || ""),
          date: String(raw.date || ""),
          url: String(raw.url || ""),
          usage: String(raw.usage || "国社科申报书"),
          topics: Array.isArray(raw.topics) ? raw.topics.map(String) : [],
          quotes: Array.isArray(raw.quotes) ? raw.quotes.map(String).filter(Boolean) : [],
          commentary: String(raw.commentary || ""),
          updated_at: raw.updated_at || new Date().toISOString(),
        });
        added++;
      });
      await saveNotes();
      updateStats();
      renderNotes();
      showToast("成功导入 " + added + " 条笔记（已与现有笔记合并）");
    } catch {
      showToast("导入失败：无法解析该 JSON 文件");
    }
  }

  /* ---------- Render View 3: 23 Authoritative Sources ---------- */
  function buildSiteSearchUrl(domain, keyword, engine) {
    const kw = (keyword || "").trim();
    const query = kw ? "site:" + domain + " " + kw : "site:" + domain;
    const enc = encodeURIComponent(query);
    if (engine === "google") return "https://www.google.com/search?q=" + enc;
    if (engine === "baidu") return "https://www.baidu.com/s?wd=" + enc;
    return "https://www.bing.com/search?q=" + enc;
  }

  function renderSources() {
    const container = document.getElementById("ss-sources-container");
    if (!container) return;

    const cats = payload.categories || [];
    const srcs = payload.sources || [];

    container.innerHTML = cats
      .map((cat) => {
        const group = srcs.filter((s) => s.category === cat.id);
        const cards = group
          .map((s) => {
            const st = statusMap.get(s.id);
            const cnt = st ? st.count : 0;
            const mono = (s.name || "源").slice(0, 1);
            const googleFav = "https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=" + encodeURIComponent(s.url) + "&size=64";
            const ddgFav = "https://icons.duckduckgo.com/ip3/" + encodeURIComponent(s.domain) + ".ico";

            return (
              '<article class="ss-source-card">' +
              '  <div>' +
              '    <div class="ss-source-card__top">' +
              '      <div class="ss-favicon-wrap" data-mono="' + esc(mono) + '" data-color="' + esc(s.color || "#16324f") + '">' +
              '        <img src="' + esc(googleFav) + '" data-fallback="' + esc(ddgFav) + '" alt="" loading="lazy" width="22" height="22">' +
              "      </div>" +
              '      <div class="ss-source-card__info">' +
              '        <h4 class="ss-source-card__name"><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + "</a></h4>" +
              '        <div class="ss-source-card__domain">' + esc(s.domain) + "</div>" +
              "      </div>" +
              "    </div>" +
              '    <p class="ss-source-card__desc" style="margin-top:9px;">' + esc(s.desc) + "</p>" +
              "  </div>" +
              '  <div class="ss-source-card__actions">' +
              '    <a class="ss-btn ss-btn--sm" href="' + esc(s.url) + '" target="_blank" rel="noopener">直达官网 ↗</a>' +
              '    <button type="button" class="ss-btn ss-btn--sm ss-btn--accent" data-source-action="site-search" data-domain="' + esc(s.domain) + '">站内检索 ⌕</button>' +
              (cnt > 0
                ? '    <button type="button" class="ss-btn ss-btn--sm" data-source-action="filter-feed" data-source-id="' + esc(s.id) + '">已抓 ' + cnt + " 条</button>"
                : "") +
              "  </div>" +
              "</article>"
            );
          })
          .join("");

        return (
          '<div class="ss-cat-block">' +
          '  <div class="ss-cat-block__head">' +
          "    <h3>" + esc(cat.name) + "（" + group.length + "）</h3>" +
          '    <p class="ss-cat-block__desc">' + esc(cat.desc) + "</p>" +
          "  </div>" +
          '  <div class="ss-source-grid">' + cards + "</div>" +
          "</div>"
        );
      })
      .join("");

    // Bind 3-tier favicon fallback: Google -> DuckDuckGo -> colored monogram
    container.querySelectorAll(".ss-favicon-wrap img").forEach((img) => {
      img.addEventListener("error", function onErr() {
        const fb = img.dataset.fallback;
        if (fb && img.src !== fb) {
          img.dataset.fallback = "";
          img.src = fb;
        } else {
          const wrap = img.parentElement;
          if (wrap) {
            wrap.style.background = wrap.dataset.color || "#16324f";
            wrap.textContent = wrap.dataset.mono || "源";
          }
        }
      });
    });
  }

  /* ---------- Event Binding ---------- */
  function bindEvents() {
    document.querySelectorAll(".ss-tab[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    const quickBtn = document.getElementById("ss-quick-new-note");
    if (quickBtn) {
      quickBtn.addEventListener("click", () => {
        resetNoteForm();
        switchView("notes");
        const card = document.getElementById("ss-note-form-card");
        if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
        setTimeout(() => {
          const t = document.getElementById("note-title");
          if (t) t.focus();
        }, 200);
      });
    }

    document.querySelectorAll("#ss-domain-pills .ss-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        feedDomain = btn.dataset.domain || "all";
        document.querySelectorAll("#ss-domain-pills .ss-pill").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        renderFeed();
      });
    });

    document.getElementById("ss-filter-category").addEventListener("change", (e) => {
      feedCategory = e.target.value;
      renderFeed();
    });
    document.getElementById("ss-filter-source").addEventListener("change", (e) => {
      feedSource = e.target.value;
      renderFeed();
    });
    document.getElementById("ss-feed-search").addEventListener("input", (e) => {
      feedQuery = e.target.value;
      renderFeed();
    });

    document.getElementById("ss-deleted-pill").addEventListener("click", async () => {
      deletedIds.clear();
      await saveDeleted();
      updateStats();
      renderFeed();
      showToast("已恢复全部隐藏的资讯条目");
    });

    document.getElementById("ss-feed-grid").addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const id = btn.dataset.id;
      const action = btn.dataset.action;
      if (action === "delete-item" && id) {
        deletedIds.add(id);
        await saveDeleted();
        updateStats();
        renderFeed();
        showToast("已永久隐藏该条目（可点击“恢复”找回）");
      } else if (action === "lib" && id) {
        const item = (payload.items || []).find((x) => x.id === id);
        if (!item) return;
        const libItem = { url: item.url, title: item.title, source: item.source_name, date: item.date, tags: item.tags || [] };
        if (isInLibrary(libItem)) {
          removeFromLibrary(libItem);
          showToast("已从「我的资源库」移出");
        } else {
          saveToLibrary(libItem);
          showToast("已收藏到「我的资源库」");
        }
        refreshEngineButtons();
      } else if (action === "excerpt" && id) {
        const item = (payload.items || []).find((x) => x.id === id);
        if (item) prefillNoteFromArticle(item);
      }
    });

    document.getElementById("ss-topic-chips").addEventListener("click", (e) => {
      const chip = e.target.closest(".ss-topic-chip");
      if (!chip) return;
      chip.classList.toggle("is-selected");
    });

    document.getElementById("ss-form-reset").addEventListener("click", resetNoteForm);
    document.getElementById("ss-form-cancel-edit").addEventListener("click", resetNoteForm);

    document.getElementById("ss-note-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = document.getElementById("note-title").value.trim();
      const source = document.getElementById("note-source").value.trim();
      const date = document.getElementById("note-date").value.trim();
      const url = document.getElementById("note-url").value.trim();
      const usage = document.getElementById("note-usage").value;
      const quotesRaw = document.getElementById("note-quotes").value;
      const quotes = quotesRaw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const commentary = document.getElementById("note-commentary").value.trim();
      const topics = getSelectedTopics();

      if (!title || !source || !quotes.length) {
        showToast("请填写文章标题、来源机构与至少一条摘录语句");
        return;
      }

      const editId = document.getElementById("note-edit-id").value;
      const nowIso = new Date().toISOString();

      if (editId) {
        const idx = notes.findIndex((n) => n.id === editId);
        if (idx >= 0) {
          notes[idx] = {
            ...notes[idx],
            title,
            source,
            date,
            url,
            usage,
            topics,
            quotes,
            commentary,
            updated_at: nowIso,
          };
        }
        showToast("摘录笔记已更新并保存到本地");
      } else {
        notes.unshift({
          id: "note_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
          title,
          source,
          date,
          url,
          usage,
          topics,
          quotes,
          commentary,
          created_at: nowIso,
          updated_at: nowIso,
        });
        showToast("摘录笔记已永久保存到本地");
      }

      await saveNotes();
      resetNoteForm();
      updateStats();
      renderNotes();
    });

    document.getElementById("ss-notes-search").addEventListener("input", (e) => {
      notesQuery = e.target.value;
      renderNotes();
    });
    document.getElementById("ss-notes-topic-filter").addEventListener("change", (e) => {
      notesTopic = e.target.value;
      renderNotes();
    });
    document.getElementById("ss-notes-usage-filter").addEventListener("change", (e) => {
      notesUsage = e.target.value;
      renderNotes();
    });

    document.getElementById("ss-notes-list").addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-note-action]");
      if (!btn) return;
      const id = btn.dataset.noteId;
      const action = btn.dataset.noteAction;
      const note = notes.find((n) => n.id === id);
      if (!note) return;

      if (action === "copy-quote") {
        await copyText(formatQuotesCopy(note), "已复制摘录金句与出处");
      } else if (action === "copy-gb") {
        await copyText(formatGbCitation(note), "已复制 GB/T 7714 规范引用");
      } else if (action === "copy-prose") {
        await copyText(formatProseCitation(note), "已复制行文引用句");
      } else if (action === "edit") {
        startEditNote(id);
      } else if (action === "delete") {
        notes = notes.filter((n) => n.id !== id);
        await saveNotes();
        updateStats();
        renderNotes();
        showToast("已删除该条笔记");
      }
    });

    document.getElementById("ss-export-md").addEventListener("click", exportMarkdown);
    document.getElementById("ss-export-json").addEventListener("click", exportJson);
    document.getElementById("ss-import-json").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) {
        await importJsonFile(file);
        e.target.value = "";
      }
    });

    document.getElementById("ss-preset-keywords").addEventListener("click", (e) => {
      const chip = e.target.closest(".ss-preset-chip");
      if (!chip) return;
      const kw = chip.dataset.kw || "";
      document.getElementById("ss-site-keyword").value = kw;
      document.querySelectorAll("#ss-preset-keywords .ss-preset-chip").forEach((c) => {
        c.classList.toggle("is-active", c === chip);
      });
    });

    document.getElementById("ss-sources-container").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-source-action]");
      if (!btn) return;
      const action = btn.dataset.sourceAction;
      if (action === "site-search") {
        const domain = btn.dataset.domain;
        const kw = document.getElementById("ss-site-keyword").value;
        const engine = document.getElementById("ss-search-engine").value;
        const url = buildSiteSearchUrl(domain, kw, engine);
        window.open(url, "_blank", "noopener");
      } else if (action === "filter-feed") {
        const sid = btn.dataset.sourceId;
        feedSource = sid || "all";
        const sel = document.getElementById("ss-filter-source");
        if (sel) sel.value = feedSource;
        switchView("feed");
        renderFeed();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }


  /* ======================================================================
     全网与公众号文章按题检索 · Title Search Engine & URL Capture
     ====================================================================== */
  const LIB_KEY = "pfzhao_library_v1";
  const CORS_PROXY = "https://proxy.corsfix.com/?";
  const ENGINE_TIMEOUT = 12000;
  const engineResults = new Map();
  const engineOrder = [];
  let engineScope = "all";
  let engineSeq = 0;

  const CHANNEL_LABEL = {
    local: "站内已收录",
    bing: "Bing 资讯",
    gnews: "Google 新闻",
    wechat: "微信公众号",
    openalex: "OpenAlex",
    crossref: "Crossref",
    url: "链接解析",
    manual: "手动录入",
  };

  function engineFetch(url, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms || ENGINE_TIMEOUT);
    return fetch(url, { signal: ctl.signal }).finally(() => clearTimeout(timer));
  }

  function isUrlInput(s) {
    return /^https?:\/\/\S+$/i.test(String(s || "").trim());
  }

  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
  }

  function isWechatUrl(url) {
    return /(^|\.)mp\.weixin\.qq\.com$/i.test(hostOf(url));
  }

  function isGoogleNewsUrl(url) {
    return /(^|\.)news\.google\.com$/i.test(hostOf(url));
  }

  function normUrl(url) {
    let u = String(url || "").trim();
    if (!u) return "";
    u = u.replace(/^http:\/\//i, "https://").replace(/#.*$/, "");
    if (isWechatUrl(u)) {
      try {
        const x = new URL(u);
        if (x.pathname === "/s" && x.searchParams.get("__biz")) {
          return "https://mp.weixin.qq.com/s?__biz=" + x.searchParams.get("__biz") + "&mid=" + (x.searchParams.get("mid") || "") + "&idx=" + (x.searchParams.get("idx") || "");
        }
        return "https://mp.weixin.qq.com" + x.pathname.replace(/\/$/, "");
      } catch { /* ignore */ }
    }
    return u.replace(/\/$/, "");
  }

  function normTitle(t) {
    return String(t || "").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  }

  function rssDateToIso(s) {
    if (!s) return "";
    const str = String(s);
    const m0 = str.match(/(20\d{2})[-/年.](\d{1,2})[-/月.](\d{1,2})/);
    if (m0 && !/[A-Za-z]{3},/.test(str)) return m0[1] + "-" + m0[2].padStart(2, "0") + "-" + m0[3].padStart(2, "0");
    const t = Date.parse(str);
    if (isNaN(t)) return m0 ? m0[1] + "-" + m0[2].padStart(2, "0") + "-" + m0[3].padStart(2, "0") : "";
    const d = new Date(t + 8 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }

  function decodeBingLink(link) {
    try {
      const u = new URL(link);
      const inner = u.searchParams.get("url");
      if (inner && /^https?:/i.test(inner)) {
          try { return new URL(inner).href; } catch { return inner; }
        }
    } catch { /* ignore */ }
    return link;
  }

  function stripHtml(html) {
    const d = new DOMParser().parseFromString(String(html || ""), "text/html");
    return (d.body.textContent || "").replace(/\s+/g, " ").trim();
  }

  function notifyStateChanged() {
    try { window.dispatchEvent(new CustomEvent("pfz:state-changed")); } catch { /* ignore */ }
  }

  /* ---------- Library (pfzhao_library_v1) ---------- */
  function readLibrary() {
    try {
      const arr = JSON.parse(localStorage.getItem(LIB_KEY) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  }

  function refreshLibBadge(arr) {
    if (window.PfzApp && typeof window.PfzApp.refreshLibraryUI === "function") {
      try { window.PfzApp.refreshLibraryUI(); return; } catch { /* ignore */ }
    }
    document.querySelectorAll("[data-lib-count]").forEach((el) => { el.textContent = String(arr.length); });
  }

  function writeLibrary(arr) {
    try { localStorage.setItem(LIB_KEY, JSON.stringify(arr)); } catch { /* ignore */ }
    refreshLibBadge(arr);
    notifyStateChanged();
  }

  function findLibraryIndex(lib, item) {
    const nu = normUrl(item.url);
    const nt = normTitle(item.title);
    return lib.findIndex((x) => {
      if (!x || typeof x !== "object") return false;
      if (nu && x.url && normUrl(x.url) === nu) return true;
      if (nt && normTitle(x.title) === nt && (!nu || !x.url || isGoogleNewsUrl(x.url))) return true;
      return false;
    });
  }

  function isInLibrary(item) {
    return findLibraryIndex(readLibrary(), item) >= 0;
  }

  function saveToLibrary(item) {
    const lib = readLibrary();
    if (findLibraryIndex(lib, item) >= 0) return false;
    const idBasis = normUrl(item.url) || normTitle(item.title);
    let h = 5381;
    for (let i = 0; i < idBasis.length; i++) h = ((h << 5) + h + idBasis.charCodeAt(i)) >>> 0;
    const quotes = (item.quotes || []).filter(Boolean);
    lib.unshift({
      id: "ss-" + h.toString(36),
      title: item.title || "",
      authors: item.authors && item.authors.length ? item.authors : (item.source ? [item.source] : []),
      journal: item.source || "",
      date: item.date || "",
      doi: item.doi || "",
      url: item.url || "",
      category: "社科资讯",
      source_page: "social-science",
      tags: Array.from(new Set(["社科资讯"].concat(item.wechat ? ["微信公众号"] : []).concat(item.academic ? ["学术文献"] : []).concat(item.tags || []))),
      note: quotes.length ? "摘录：" + quotes.join(" / ") : (item.snippet || ""),
      saved_at: new Date().toISOString().slice(0, 19) + "Z",
    });
    writeLibrary(lib);
    return true;
  }

  function removeFromLibrary(item) {
    const lib = readLibrary();
    const idx = findLibraryIndex(lib, item);
    if (idx < 0) return false;
    lib.splice(idx, 1);
    writeLibrary(lib);
    return true;
  }

  /* ---------- Notes ---------- */
  function findNoteIndex(item) {
    const nu = normUrl(item.url);
    const nt = normTitle(item.title);
    return notes.findIndex((n) => (nu && n.url && normUrl(n.url) === nu) || (nt && normTitle(n.title) === nt && (!nu || !n.url)));
  }

  async function saveExcerptNote(item) {
    const nowIso = new Date().toISOString();
    let quotes = (item.quotes || []).map((q) => String(q).trim()).filter(Boolean);
    if (!quotes.length && item.snippet && !/^研究方向：/.test(item.snippet)) quotes = [String(item.snippet).trim()];
    if (!quotes.length) quotes = ["（待补充摘录）原文标题：" + (item.title || "")];
    const idx = findNoteIndex(item);
    if (idx >= 0) {
      const prev = notes[idx];
      const add = quotes.filter((q) => !q.startsWith("（待补充摘录）"));
      const merged = Array.from(new Set([...(prev.quotes || []), ...add]));
      notes[idx] = Object.assign({}, prev, {
        title: prev.title || item.title,
        source: prev.source || item.source,
        date: prev.date || item.date,
        url: prev.url || item.url,
        quotes: merged.length ? merged : prev.quotes,
        updated_at: nowIso,
      });
      await saveNotes();
      return "updated";
    }
    notes.unshift({
      id: "note_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      title: item.title || "无标题",
      source: item.source || hostOf(item.url) || "来源未注明",
      date: item.date || "",
      url: item.url || "",
      usage: item.academic ? "文献综述" : "论文引言/政策背景",
      topics: item.topics || [],
      quotes,
      commentary: "",
      created_at: nowIso,
      updated_at: nowIso,
    });
    await saveNotes();
    return "created";
  }

  /* ---------- Key sentence extraction ---------- */
  const SIGNAL_WORDS = ["指出", "强调", "提出", "要求", "明确", "坚持", "必须", "加快", "推进", "推动", "完善", "构建", "建设", "深化", "提升", "促进", "实现", "关键", "核心", "重点", "首次", "部署", "印发", "意见", "规划", "战略", "体系", "机制", "改革", "高质量"];

  function splitSentences(text) {
    const clean = String(text || "")
      .replace(/\r/g, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*#>`|]+/g, " ")
      .replace(/[ \t]+/g, " ");
    const out = [];
    clean.split(/\n+/).forEach((line) => {
      const l = line.trim();
      if (!l) return;
      const parts = l.match(/[^。！？!?]+[。！？!?]+[”’」』]?|[^。！？!?]+$/g) || [];
      parts.forEach((p) => {
        const s = p.trim().replace(/^([-–—*•·]+|\d{1,2}[.、)]|[（(][一二三四五六七八九十\d]+[)）])\s*/, "").trim();
        if (s) out.push(s);
      });
    });
    return out;
  }

  function extractKeySentences(text, title, limit) {
    const sents = splitSentences(text);
    const titleN = normTitle(title);
    const seen = new Set();
    const scored = [];
    sents.forEach((s, idx) => {
      const n = normTitle(s);
      if (s.length < 16 || s.length > 220) return;
      if (n === titleN || seen.has(n)) return;
      if (/^(来源|编辑|责编|责任编辑|原标题|免责声明|版权|扫码|点击|阅读原文|分享|收藏|点赞|在小说阅读器|去阅读)/.test(s)) return;
      if (/https?:\/\//.test(s)) return;
      if (/^[一二三四五六七八九十]+、/.test(s) && s.length < 40) return;
      if (/[：:]$/.test(s)) return;
      if (/责编|订阅|点击播报|字号|打印本页|分享到|扫一扫/.test(s)) return;
      const chinese = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
      if (chinese < Math.min(10, s.length * 0.4)) return;
      seen.add(n);
      let score = 0;
      SIGNAL_WORDS.forEach((w) => { if (s.includes(w)) score += 1.2; });
      if (/\d/.test(s)) score += 1.5;
      if (/[“”"]/.test(s)) score += 0.8;
      if (/^(要|必须|坚持|加快|推进|完善|深化)/.test(s)) score += 1;
      if (s.length >= 30 && s.length <= 140) score += 1.5;
      if (idx < 12) score += 0.8;
      scored.push({ s, idx, score });
    });
    const top = scored.sort((a, b) => b.score - a.score).slice(0, limit || 6);
    top.sort((a, b) => a.idx - b.idx);
    return top.map((x) => x.s);
  }

  /* ---------- Search channels ---------- */
  function localSearch(q) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const qn = normTitle(q);
    return (payload.items || [])
      .filter((it) => !deletedIds.has(it.id))
      .map((it) => {
        const hay = (it.title + " " + it.source_name + " " + (it.domain_label || "") + " " + (it.tags || []).join(" ")).toLowerCase();
        const tn = normTitle(it.title);
        let score = 0;
        if (qn && tn === qn) score += 100;
        else if (qn && tn.includes(qn)) score += 60;
        const hit = terms.filter((t) => hay.includes(t)).length;
        if (terms.length && hit === terms.length) score += 30;
        else if (hit) score += 8 * hit;
        return { it, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || String(b.it.date).localeCompare(String(a.it.date)))
      .slice(0, 20)
      .map(({ it }) => ({
        channel: "local",
        title: it.title,
        source: it.source_name,
        date: it.date || "",
        url: it.url,
        snippet: (it.domain_label ? "研究方向：" + it.domain_label : "") + (it.tags && it.tags.length ? " · 标签：" + it.tags.join("、") : ""),
        domain: it.domain,
        tags: it.tags || [],
        wechat: isWechatUrl(it.url),
      }));
  }

  function parseBingNewsMarkdown(md) {
    const { body } = parseFrontMatter(md);
    const lines = body.split("\n");
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^##\s+\[([^\]]+)\]\((https?:[^)\s]+)\)/);
      if (!m) continue;
      const url = m[2];
      if (/bing\.com/.test(url)) continue;
      let snippet = "";
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j].trim();
        if (!l) continue;
        if (/^##\s+/.test(l)) break;
        if (/^\[[^\]]+\]\(https?:\/\/www\.bing\.com/.test(l)) continue;
        snippet = l;
        break;
      }
      out.push({ channel: "bing", title: m[1].replace(/\.\.\.$/, "").trim(), source: hostOf(url), date: "", url, snippet: snippet.slice(0, 220) });
    }
    return out.filter((x) => x.title && x.url);
  }

  async function bingNewsSearch(q) {
    let txt = "";
    try {
      const r = await engineFetch(CORS_PROXY + "https://www.bing.com/news/search?q=" + encodeURIComponent(q) + "&format=rss", 9000);
      if (r.ok) txt = await r.text();
    } catch { /* fall through */ }
    if (!txt || !/<item[\s>]/.test(txt)) {
      const r2 = await engineFetch("https://defuddle.md/https://www.bing.com/news/search?q=" + encodeURIComponent(q) + "&setlang=zh-hans", 18000);
      if (!r2.ok) throw new Error("HTTP " + r2.status);
      const md = await r2.text();
      if (!/^---/.test(md)) throw new Error("unexpected response");
      return parseBingNewsMarkdown(md);
    }
    const d = new DOMParser().parseFromString(txt, "text/xml");
    if (d.querySelector("parsererror")) throw new Error("bad xml");
    return Array.from(d.querySelectorAll("item")).map((it) => {
      const srcEl = Array.from(it.children).find((c) => /source$/i.test(c.tagName));
      return {
        channel: "bing",
        title: (it.querySelector("title")?.textContent || "").trim(),
        source: srcEl ? srcEl.textContent.trim() : "",
        date: rssDateToIso(it.querySelector("pubDate")?.textContent),
        url: decodeBingLink((it.querySelector("link")?.textContent || "").trim()),
        snippet: stripHtml(it.querySelector("description")?.textContent || "").slice(0, 220),
      };
    }).filter((x) => x.title && x.url);
  }

  async function googleNewsSearch(q) {
    const feed = "https://news.google.com/rss/search?q=" + encodeURIComponent(q) + "&hl=zh-CN&gl=CN&ceid=CN:zh-Hans";
    let txt = "";
    try {
      const r = await engineFetch(CORS_PROXY + feed, 9000);
      if (r.ok) txt = await r.text();
    } catch { /* fall through */ }
    if (txt && /<item[\s>]/.test(txt)) {
      const d = new DOMParser().parseFromString(txt, "text/xml");
      if (d.querySelector("parsererror")) throw new Error("bad xml");
      return Array.from(d.querySelectorAll("item")).slice(0, 30).map((it) => {
      let title = (it.querySelector("title")?.textContent || "").trim();
      const srcEl = it.querySelector("source");
      const source = srcEl ? srcEl.textContent.trim() : "";
      if (source && title.endsWith(" - " + source)) title = title.slice(0, -(" - " + source).length).trim();
      return {
        channel: "gnews",
        title,
        source,
        date: rssDateToIso(it.querySelector("pubDate")?.textContent),
        url: (it.querySelector("link")?.textContent || "").trim(),
        snippet: "",
        via_google: true,
      };
    }).filter((x) => x.title && x.url && !/^微信公众平台$/.test(x.title));
    }
    const r2 = await engineFetch("https://api.rss2json.com/v1/api.json?rss_url=" + encodeURIComponent(feed), 10000);
    const j = await r2.json().catch(() => null);
    if (!r2.ok || !j || j.status !== "ok") throw new Error("google news unavailable");
    return (j.items || []).slice(0, 30).map((it) => {
      let title = String(it.title || "").trim();
      const source = String(it.author || "").trim();
      const m = title.match(/^(.*) - ([^-]+)$/);
      let src = source;
      if (m) { title = m[1].trim(); if (!src) src = m[2].trim(); }
      return { channel: "gnews", title, source: src, date: rssDateToIso(it.pubDate), url: String(it.link || "").trim(), snippet: "", via_google: true };
    }).filter((x) => x.title && x.url && !/^微信公众平台$/.test(x.title));
  }

  function openAlexAbstract(inv) {
    if (!inv || typeof inv !== "object") return "";
    const words = [];
    Object.keys(inv).forEach((w) => { (inv[w] || []).forEach((p) => { words[p] = w; }); });
    return words.filter(Boolean).join("");
  }

  async function openAlexSearch(q) {
    const r = await engineFetch("https://api.openalex.org/works?search=" + encodeURIComponent(q) + "&per-page=8");
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    return (j.results || []).map((w) => {
      const authors = (w.authorships || []).map((a) => a.author && a.author.display_name).filter(Boolean);
      const src = w.primary_location && w.primary_location.source && w.primary_location.source.display_name;
      const abs = openAlexAbstract(w.abstract_inverted_index);
      return {
        channel: "openalex",
        academic: true,
        title: w.title || w.display_name || "",
        source: src || "OpenAlex",
        authors,
        date: w.publication_date || String(w.publication_year || ""),
        url: w.doi || (w.primary_location && w.primary_location.landing_page_url) || w.id,
        doi: w.doi ? w.doi.replace(/^https?:\/\/doi\.org\//, "") : "",
        snippet: (authors.length ? authors.slice(0, 4).join("，") + (authors.length > 4 ? " 等" : "") + (abs ? " · " : "") : "") + abs.slice(0, 200),
        abstract: abs,
      };
    }).filter((x) => x.title);
  }

  async function crossrefSearch(q) {
    const r = await engineFetch("https://api.crossref.org/works?query.bibliographic=" + encodeURIComponent(q) + "&rows=8");
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    return ((j.message && j.message.items) || []).map((w) => {
      const authors = (w.author || []).map((a) => a.name || ((a.family || "") + (a.given ? (/[\u4e00-\u9fa5]/.test(a.family || "") ? "" : " ") + a.given : "")).trim()).filter(Boolean);
      const dp = w.issued && w.issued["date-parts"] && w.issued["date-parts"][0];
      const date = dp ? dp.map((n, i) => (i ? String(n).padStart(2, "0") : String(n))).join("-") : "";
      const abs = w.abstract ? stripHtml(w.abstract) : "";
      return {
        channel: "crossref",
        academic: true,
        title: (w.title || [])[0] || "",
        source: (w["container-title"] || [])[0] || w.publisher || "Crossref",
        authors,
        date,
        url: w.URL || (w.DOI ? "https://doi.org/" + w.DOI : ""),
        doi: w.DOI || "",
        snippet: (authors.length ? authors.slice(0, 4).join("，") + (authors.length > 4 ? " 等" : "") : "") + (abs ? " · " + abs.slice(0, 200) : ""),
        abstract: abs,
      };
    }).filter((x) => x.title);
  }

  /* ---------- Article parsing ---------- */
  function parseFrontMatter(md) {
    const meta = {};
    let body = md;
    const m = md.match(/^---\n([\s\S]*?)\n---\n?/);
    if (m) {
      m[1].split("\n").forEach((line) => {
        const kv = line.match(/^(\w+):\s*(.*)$/);
        if (kv) meta[kv[1]] = kv[2].replace(/^"|"$/g, "").trim();
      });
      body = md.slice(m[0].length);
    }
    return { meta, body };
  }

  function cleanArticleTitle(t) {
    return String(t || "").trim().replace(/_(政策解读|新闻报道)_中国政府网$/, "").replace(/[-_|]\s*(中国社会科学网|求是网|人民网.*|新华网|光明网.*)$/, "").trim();
  }

  function extractDateFromDoc(doc, text) {
    const metas = ['meta[property="article:published_time"]', 'meta[name="publishdate"]', 'meta[name="PubDate"]', 'meta[name="pubdate"]', 'meta[name="publish_date"]', 'meta[itemprop="datePublished"]', 'meta[name="weibo: article:create_at"]'];
    for (const sel of metas) {
      const el = doc.querySelector(sel);
      const v = el && (el.getAttribute("content") || "");
      const iso = rssDateToIso(v);
      if (iso) return iso;
    }
    const m = String(text || "").match(/(20\d{2})[-年/.](\d{1,2})[-月/.](\d{1,2})/);
    if (m) return m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0");
    return "";
  }

  function extractSourceFromDoc(doc, url) {
    const host = hostOf(url);
    const known = (payload.sources || []).find((s) => s.domain && host.endsWith(String(s.domain).replace(/^www\./, "")));
    const srcLine0 = ((doc.body && doc.body.textContent) || "").match(/来源[：:]\s*([\u4e00-\u9fa5A-Za-z0-9·]{2,20})/);
    if (srcLine0 && !/^(本站|网络|互联网)/.test(srcLine0[1])) return srcLine0[1];
    const metas = ['meta[name="source"]', 'meta[property="og:site_name"]', 'meta[name="SiteName"]', 'meta[name="sitename"]'];
    for (const sel of metas) {
      const el = doc.querySelector(sel);
      const v = el && (el.getAttribute("content") || "").trim();
      if (v && v.length <= 30 && !/^\d+$/.test(v)) return v;
    }
    if (known) return known.name;
    const srcLine = ((doc.body && doc.body.textContent) || "").match(/来源[：:]\s*([\u4e00-\u9fa5A-Za-z0-9·]{2,20})/);
    if (srcLine) return srcLine[1];
    return host;
  }

  function docParagraphs(doc) {
    doc.querySelectorAll("script,style,noscript,nav,header,footer,aside,form").forEach((n) => n.remove());
    const selectors = ["#js_content", "#UCAP-CONTENT", ".pages_content", ".TRS_Editor", ".trs_editor_view", ".article-content", "#article_content", ".article", "#article", ".content", "#content", ".rm_txt_con", ".text_con", ".detail-content", ".article-box"];
    let best = null;
    let bestLen = 0;
    selectors.forEach((sel) => {
      doc.querySelectorAll(sel).forEach((el) => {
        const len = (el.textContent || "").trim().length;
        if (len > bestLen) { best = el; bestLen = len; }
      });
    });
    const root = best && bestLen > 200 ? best : doc.body;
    if (!root) return "";
    let paras = Array.from(root.querySelectorAll("p")).map((p) => (p.textContent || "").replace(/\s+/g, " ").trim()).filter((t) => t.length >= 12);
    if (paras.join("").length < 120) {
      paras = (root.textContent || "").split(/\n+/).map((t) => t.replace(/\s+/g, " ").trim()).filter((t) => t.length >= 12);
    }
    if (paras.join("").length < 120) {
      paras = (root.textContent || "").split(/(?<=[。！？])/).map((t) => t.replace(/\s+/g, " ").trim()).filter((t) => t.length >= 12);
    }
    return Array.from(new Set(paras)).join("\n");
  }

  async function proxyText(target, ms) {
    // proxy.corsfix.com 仅允许已登记域名（localhost 可用，github.io 返回 403），失败时改用 defuddle.md
    try {
      const r = await engineFetch(CORS_PROXY + target, ms || 12000);
      if (r.ok) {
        const t = await r.text();
        if (t && !/corsfix_error/.test(t.slice(0, 300))) return { kind: "html", text: t, buf: null };
      }
    } catch { /* fall through */ }
    const r2 = await engineFetch("https://defuddle.md/" + target, 18000);
    if (!r2.ok) throw new Error("HTTP " + r2.status);
    const md = await r2.text();
    if (!/^---/.test(md)) throw new Error("unexpected response");
    return { kind: "md", text: md };
  }

  async function fetchHtmlViaProxy(url) {
    const r = await engineFetch(CORS_PROXY + url, 15000);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const buf = await r.arrayBuffer();
    let txt = new TextDecoder("utf-8").decode(buf);
    const cs = (txt.slice(0, 3000).match(/charset=["']?([\w-]+)/i) || [])[1];
    if (cs && /gb|big5/i.test(cs)) {
      try { txt = new TextDecoder(/^big/i.test(cs) ? "big5" : "gbk").decode(buf); } catch { /* keep */ }
    }
    return txt;
  }

  async function parseWithDefuddle(url) {
    const r = await engineFetch("https://defuddle.md/" + url, 18000);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const md = await r.text();
    if (!/^---/.test(md)) throw new Error("unexpected response");
    return parseFrontMatter(md);
  }

  async function microlinkMeta(url) {
    try {
      const r = await engineFetch("https://api.microlink.io/?url=" + encodeURIComponent(url), 15000);
      if (!r.ok) return null;
      const j = await r.json();
      return j && j.status === "success" ? j.data : null;
    } catch { return null; }
  }

  async function parseArticle(url) {
    const out = { url, title: "", source: "", date: "", text: "", candidates: [], ok: false, reason: "", parser: "" };
    const wechat = isWechatUrl(url);
    if (isGoogleNewsUrl(url)) {
      out.reason = "google-news";
      return out;
    }
    if (wechat) {
      try {
        const { meta, body } = await parseWithDefuddle(url);
        const text = body || "";
        if (meta.title && !/环境异常/.test(meta.title) && text.replace(/\s+/g, "").length > 60 && !/wappoc_appmsgcaptcha/.test(text)) {
          out.title = meta.title;
          out.source = meta.author && !/^\d+$/.test(meta.author) ? meta.author + "（微信公众号）" : "微信公众号";
          out.date = rssDateToIso(meta.published || "");
          out.text = text;
          out.parser = "defuddle";
          out.ok = true;
        } else {
          out.reason = "wechat-blocked";
        }
      } catch (e) {
        out.reason = "wechat-blocked";
      }
      if (!out.ok || !out.date) {
        const ml = await microlinkMeta(url);
        if (ml) {
          if (!out.title && ml.title) out.title = ml.title;
          if ((!out.source || out.source === "微信公众号") && ml.author) out.source = ml.author + "（微信公众号）";
          if (!out.date && ml.date) out.date = rssDateToIso(ml.date);
          if (!out.ok && ml.description && !out.title) out.text = ml.description;
        }
      }
      if (!out.source) out.source = "微信公众号";
    } else {
      try {
        const html = await fetchHtmlViaProxy(url);
        if (/wappoc_appmsgcaptcha|环境异常|请完成安全验证/.test(html.slice(0, 5000)) && html.length < 30000) throw new Error("blocked");
        const doc = new DOMParser().parseFromString(html, "text/html");
        const og = doc.querySelector('meta[property="og:title"]');
        const h1 = doc.querySelector("h1");
        out.title = cleanArticleTitle((og && og.getAttribute("content")) || (h1 && h1.textContent.trim()) || doc.title || "");
        const text = docParagraphs(doc);
        out.source = extractSourceFromDoc(doc, url);
        out.date = extractDateFromDoc(doc, ((doc.body && doc.body.textContent) || "").slice(0, 30000));
        out.text = text;
        out.parser = "corsfix";
        out.ok = text.replace(/\s+/g, "").length > 80;
        if (!out.ok) out.reason = "no-body";
      } catch (e) {
        out.reason = "fetch-failed";
      }
      if (!out.ok || !out.title) {
        try {
          const jr = await engineFetch("https://r.jina.ai/" + url, 18000);
          const jt = jr.ok ? await jr.text() : "";
          if (jt && /^Title:/m.test(jt) && !/AuthenticationRequiredError/.test(jt)) {
            const tm = jt.match(/^Title:\s*(.+)$/m);
            const pm = jt.match(/^Published Time:\s*(.+)$/m);
            const body = jt.split(/Markdown Content:/)[1] || "";
            if (body.replace(/\s+/g, "").length > 80) {
              out.text = body;
              out.ok = true;
              out.parser = "jina";
            }
            if (!out.title && tm) out.title = cleanArticleTitle(tm[1]);
            if (!out.date && pm) out.date = rssDateToIso(pm[1]);
            if (!out.source || out.source === hostOf(url)) {
              const sm = body.match(/来源[：:]\s*([一-龥A-Za-z0-9·]{2,20})/);
              if (sm) out.source = sm[1];
            }
            if (!out.date) out.date = rssDateToIso((body.match(/20\d{2}年\d{1,2}月\d{1,2}日/) || [""])[0]);
          }
        } catch { /* ignore */ }
      }
      if (!out.ok || !out.title) {
        try {
          const { meta, body } = await parseWithDefuddle(url);
          if ((body || "").replace(/\s+/g, "").length > 80) {
            out.text = body;
            out.ok = true;
            out.parser = "defuddle";
          }
          if (!out.title && meta.title) out.title = cleanArticleTitle(meta.title);
          if (!out.date && meta.published) out.date = rssDateToIso(meta.published);
          if ((!out.source || out.source === hostOf(url)) && meta.site && !/^\d+$/.test(meta.site)) out.source = meta.site;
        } catch { /* ignore */ }
      }
      if (!out.title || !out.date || !out.ok) {
        const ml = await microlinkMeta(url);
        if (ml) {
          if (!out.title && ml.title) out.title = cleanArticleTitle(ml.title);
          if (!out.date && ml.date) out.date = rssDateToIso(ml.date);
          if (!out.source && ml.publisher) out.source = ml.publisher;
        }
      }
    }
    out.candidates = extractKeySentences(out.text, out.title, 6);
    if (out.ok && !out.candidates.length && out.text) out.candidates = splitSentences(out.text).filter((s) => s.length >= 10).slice(0, 4);
    return out;
  }

  /* ---------- Rendering ---------- */
  function cssEscape(s) {
    return String(s).replace(/["\\]/g, "\\$&");
  }

  function resultKey(r) {
    if (r.url && !isGoogleNewsUrl(r.url)) return "u:" + normUrl(r.url);
    return "t:" + normTitle(r.title);
  }

  function setChannelStatus(id, state, text) {
    const box = document.getElementById("ss-engine-status");
    if (!box) return;
    let el = box.querySelector('[data-chan="' + id + '"]');
    if (!el) {
      el = document.createElement("span");
      el.dataset.chan = id;
      box.appendChild(el);
    }
    el.className = "ss-chan is-" + state;
    el.textContent = text;
  }

  function addEngineResults(list) {
    list.forEach((r) => {
      r.wechat = r.wechat || isWechatUrl(r.url) || /微信公众|公众号/.test(r.source || "");
      const k = resultKey(r);
      if (engineResults.has(k)) {
        const prev = engineResults.get(k);
        if (!prev.snippet && r.snippet) prev.snippet = r.snippet;
        if (prev.via_google && !r.via_google && r.url) { prev.url = r.url; prev.via_google = false; }
        if (!prev.source && r.source) prev.source = r.source;
        return;
      }
      // Google 新闻条目若与已有同标题条目重复，则合并
      const tk = "t:" + normTitle(r.title);
      const dupKey = engineOrder.find((ek) => {
        const e = engineResults.get(ek);
        return e && normTitle(e.title) === normTitle(r.title) && normTitle(r.title);
      });
      if (dupKey) {
        const prev = engineResults.get(dupKey);
        if (!prev.snippet && r.snippet) prev.snippet = r.snippet;
        if (prev.via_google && !r.via_google && r.url) {
          engineResults.delete(dupKey);
          prev.url = r.url;
          prev.via_google = false;
          prev.key = k;
          engineResults.set(k, prev);
          engineOrder[engineOrder.indexOf(dupKey)] = k;
        }
        return;
      }
      void tk;
      r.key = k;
      engineResults.set(k, r);
      engineOrder.push(k);
    });
    renderEngineResults();
  }

  function scopeMatch(r) {
    if (engineScope === "all") return true;
    if (engineScope === "local") return r.channel === "local";
    if (engineScope === "web") return r.channel === "bing" || r.channel === "gnews";
    if (engineScope === "wechat") return !!r.wechat;
    if (engineScope === "academic") return !!r.academic;
    return true;
  }

  function libButtonLabel(item) {
    return isInLibrary(item) ? "★ 已收藏 · 移出资源库" : "仅收藏到资源库";
  }

  function renderEngineResults() {
    const box = document.getElementById("ss-engine-results");
    if (!box) return;
    const stash = {};
    box.querySelectorAll(".ss-result__detail").forEach((d) => {
      if (d.hidden) return;
      stash[d.dataset.key] = {
        html: d.innerHTML,
        cands: d._candidates,
        parsed: d.dataset.parsed,
        values: Array.from(d.querySelectorAll("[data-field]")).map((el) => el.value),
        checks: Array.from(d.querySelectorAll(".ss-cand input")).map((c) => c.checked),
      };
    });
    const list = engineOrder.map((k) => engineResults.get(k)).filter((r) => r && (r.pinned || scopeMatch(r)));
    if (!list.length) {
      const any = engineOrder.length > 0;
      box.innerHTML = engineSeq && !box.dataset.loading
        ? '<div class="ss-empty-state"><h3>' + (any ? "当前通道下暂无结果" : "未检索到结果") + '</h3><p>' +
          (engineScope === "wechat"
            ? "公开新闻索引暂未返回公众号文章。请点击上方「展开精确检索直达」中的「搜狗微信搜索」，打开文章后复制链接粘贴回检索框即可解析并保存；若公众号触发访问验证，可使用「手动快速录入」粘贴正文一键抽句。"
            : "可更换关键词、切换到「全部通道」，或使用「精确检索直达」按题目查找后复制文章链接粘贴回检索框解析。") +
          "</p></div>"
        : "";
      return;
    }
    const pinned = list.filter((r) => r.pinned);
    const rank = { local: 0, bing: 1, gnews: 2, openalex: 3, crossref: 4 };
    const rest = list.filter((r) => !r.pinned).sort((a, b) => (rank[a.channel] ?? 9) - (rank[b.channel] ?? 9));
    const html = [];
    pinned.forEach((r) => html.push(renderResultCard(r)));
    if (rest.length) {
      html.push('<div class="ss-engine__group-title">' + (pinned.length ? "按文章标题检索到的相关结果" : "检索结果") + "（" + rest.length + "）</div>");
      rest.forEach((r) => html.push(renderResultCard(r)));
    }
    box.innerHTML = html.join("");
    Object.keys(stash).forEach((k) => {
      const d = box.querySelector('.ss-result__detail[data-key="' + cssEscape(k) + '"]');
      if (!d) return;
      const s = stash[k];
      d.innerHTML = s.html;
      d.hidden = false;
      d._candidates = s.cands;
      if (s.parsed) d.dataset.parsed = s.parsed;
      const fields = d.querySelectorAll("[data-field]");
      s.values.forEach((v, i) => { if (fields[i]) fields[i].value = v; });
      const inputs = d.querySelectorAll(".ss-cand input");
      s.checks.forEach((v, i) => { if (inputs[i]) inputs[i].checked = v; });
    });
  }

  function renderResultCard(r) {
    const chanCls = r.wechat ? " ss-result__chan--wechat" : r.academic ? " ss-result__chan--academic" : r.channel === "local" ? " ss-result__chan--local" : "";
    const chanLabel = r.wechat && r.channel !== "url" && r.channel !== "manual" ? "微信公众号 · " + CHANNEL_LABEL[r.channel] : CHANNEL_LABEL[r.channel] || r.channel;
    const titleHtml = r.url
      ? '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.title) + "</a>"
      : esc(r.title);
    const savedNote = findNoteIndex(r) >= 0;
    return (
      '<article class="ss-result" data-key="' + esc(r.key) + '">' +
      '<div class="ss-result__meta">' +
      '<span class="ss-result__chan' + chanCls + '">' + esc(chanLabel) + "</span>" +
      (r.source ? "<span>" + esc(r.source) + "</span>" : "") +
      (r.date ? "<span>" + esc(r.date) + "</span>" : "") +
      (r.url ? "<span>" + esc(hostOf(r.url)) + "</span>" : "") +
      (r.via_google ? "<span>链接为 Google 新闻跳转页</span>" : "") +
      (isInLibrary(r) ? '<span class="ss-saved-flag">已在资源库</span>' : "") +
      (savedNote ? '<span class="ss-saved-flag">已有摘录笔记</span>' : "") +
      "</div>" +
      '<h3 class="ss-result__title">' + titleHtml + "</h3>" +
      (r.snippet ? '<p class="ss-result__snippet">' + esc(r.snippet) + "</p>" : "") +
      '<div class="ss-result__actions">' +
      '<button type="button" class="ss-btn ss-btn--sm ss-btn--primary" data-engine-action="dual" data-key="' + esc(r.key) + '">一键双存（资源库 + 摘录笔记）</button>' +
      '<button type="button" class="ss-btn ss-btn--sm' + (isInLibrary(r) ? " is-saved" : "") + '" data-engine-action="lib" data-key="' + esc(r.key) + '">' + libButtonLabel(r) + "</button>" +
      '<button type="button" class="ss-btn ss-btn--sm ss-btn--accent" data-engine-action="parse" data-key="' + esc(r.key) + '">解析正文并抽句</button>' +
      '<button type="button" class="ss-btn ss-btn--sm" data-engine-action="edit" data-key="' + esc(r.key) + '">打开摘录笔记编辑</button>' +
      (r.url ? '<a class="ss-btn ss-btn--sm" href="' + esc(r.url) + '" target="_blank" rel="noopener">打开原文 ↗</a>' : "") +
      "</div>" +
      '<div class="ss-result__detail" data-key="' + esc(r.key) + '" hidden></div>' +
      "</article>"
    );
  }

  function detailEl(r) {
    return document.querySelector('.ss-result__detail[data-key="' + cssEscape(r.key) + '"]');
  }

  function renderDetail(r, parsed, opts) {
    const box = detailEl(r);
    if (!box) return;
    const o = opts || {};
    const cands = (parsed && parsed.candidates) || [];
    const notice = o.notice ? '<p class="ss-result__notice' + (o.ok ? " is-ok" : "") + '">' + o.notice + "</p>" : "";
    const urlVal = (parsed && parsed.url) || (r.via_google ? "" : r.url) || "";
    box.hidden = false;
    box.innerHTML =
      notice +
      '<div class="ss-parsed-meta">' +
      '<label>标题</label><input type="text" data-field="title" value="' + esc((parsed && parsed.title) || r.title || "") + '">' +
      '<label>来源 / 公众号</label><input type="text" data-field="source" value="' + esc((parsed && parsed.source) || r.source || "") + '">' +
      '<label>发表日期</label><input type="text" data-field="date" value="' + esc((parsed && parsed.date) || r.date || "") + '" placeholder="YYYY-MM-DD">' +
      '<label>原文链接</label><input type="text" data-field="url" value="' + esc(urlVal) + '" placeholder="可粘贴原文真实链接">' +
      "</div>" +
      '<div class="ss-cand-title">关键句候选（勾选后写入摘录笔记；未勾选时默认取前 3 条）</div>' +
      (cands.length
        ? '<div class="ss-cand-list">' + cands.map((c, i) => '<label class="ss-cand"><input type="checkbox" data-cand="' + i + '"' + (i < 3 ? " checked" : "") + "><span>" + esc(c) + "</span></label>").join("") + "</div>"
        : '<p class="ss-cand-empty">暂未抽取到关键句。可在下方粘贴正文后点击「从粘贴正文抽句」。</p>') +
      '<div class="ss-engine__manual-body"><label>手动补全 / 粘贴正文自动抽句<textarea rows="4" data-field="paste" placeholder="若自动解析失败或需补充，请打开原文复制正文粘贴到这里..."></textarea></label>' +
      '<div class="ss-engine__manual-actions"><button type="button" class="ss-btn ss-btn--sm" data-engine-action="paste-extract" data-key="' + esc(r.key) + '">从粘贴正文抽句</button>' +
      (r.url ? '<a class="ss-btn ss-btn--sm" href="' + esc(r.url) + '" target="_blank" rel="noopener">打开原文复制正文 ↗</a>' : "") +
      "</div></div>" +
      '<div class="ss-detail-actions">' +
      '<button type="button" class="ss-btn ss-btn--sm ss-btn--primary" data-engine-action="dual" data-key="' + esc(r.key) + '" data-from-detail="1">一键双存（资源库 + 摘录笔记）</button>' +
      '<button type="button" class="ss-btn ss-btn--sm' + (isInLibrary(r) ? " is-saved" : "") + '" data-engine-action="lib" data-key="' + esc(r.key) + '" data-from-detail="1">' + libButtonLabel(r) + "</button>" +
      '<button type="button" class="ss-btn ss-btn--sm" data-engine-action="edit" data-key="' + esc(r.key) + '" data-from-detail="1">打开摘录笔记编辑</button>' +
      "</div>";
    box._candidates = cands;
  }

  function collectDetail(r) {
    const box = detailEl(r);
    const item = {
      title: r.title,
      source: r.source,
      date: r.date,
      url: r.url || "",
      snippet: r.snippet,
      academic: r.academic,
      wechat: r.wechat,
      authors: r.authors || [],
      doi: r.doi || "",
      tags: r.tags || [],
      topics: [],
      quotes: [],
    };
    if (r.domain && DOMAIN_TO_TOPIC[r.domain]) item.topics = [DOMAIN_TO_TOPIC[r.domain]];
    if (box && !box.hidden) {
      const val = (f) => { const el = box.querySelector('[data-field="' + f + '"]'); return el ? el.value.trim() : ""; };
      item.title = val("title") || item.title;
      item.source = val("source") || item.source;
      item.date = val("date") || item.date;
      const u = val("url");
      if (u) item.url = u;
      const cands = box._candidates || [];
      const checks = Array.from(box.querySelectorAll(".ss-cand input"));
      const picked = checks.filter((c) => c.checked).map((c) => cands[Number(c.dataset.cand)]).filter(Boolean);
      item.quotes = picked.length ? picked : cands.slice(0, 3);
    }
    if (!item.quotes.length && r.abstract) item.quotes = splitSentences(r.abstract).filter((s) => s.length >= 8).slice(0, 3);
    if (!item.quotes.length && r.snippet && !/^研究方向：/.test(r.snippet) && !r.academic) item.quotes = [r.snippet];
    if (!item.source) item.source = hostOf(item.url) || "来源未注明";
    return item;
  }

  async function parseResult(r) {
    let box = detailEl(r);
    if (box) {
      box.hidden = false;
      box.innerHTML = '<p class="ss-loading">正在解析正文并抽取关键句...</p>';
    }
    if (r.academic) {
      const abs = r.abstract || "";
      const parsed = { title: r.title, source: r.source, date: r.date, url: r.url, ok: !!abs, candidates: abs ? extractKeySentences(abs, r.title, 6) : [] };
      if (abs && !parsed.candidates.length) parsed.candidates = splitSentences(abs).filter((s) => s.length >= 8).slice(0, 4);
      renderDetail(r, parsed, { ok: !!abs, notice: abs ? "学术文献：已从摘要中抽取关键句候选。" : "该学术条目未提供摘要，可粘贴摘要或正文后抽句。" });
      markParsed(r);
      return;
    }
    if (!r.url) {
      renderDetail(r, { title: r.title, source: r.source, date: r.date, candidates: [] }, { notice: "该条目没有可用链接，请粘贴正文后抽句。" });
      markParsed(r);
      return;
    }
    let target = r.url;
    let resolvedNote = "";
    if (isGoogleNewsUrl(target)) {
      try {
        const hits = await bingNewsSearch(r.title.replace(/["“”]/g, " "));
        const tn = normTitle(r.title);
        const hit = hits.find((h) => normTitle(h.title) === tn) || hits.find((h) => tn.length > 6 && (normTitle(h.title).includes(tn) || tn.includes(normTitle(h.title))));
        if (hit && hit.url && !isGoogleNewsUrl(hit.url)) {
          target = hit.url;
          resolvedNote = "已通过 Bing 资讯将 Google 新闻跳转链接还原为原文链接。";
        }
      } catch { /* ignore */ }
      if (isGoogleNewsUrl(target)) {
        renderDetail(r, { title: r.title, source: r.source, date: r.date, url: "", candidates: [] }, {
          notice: "该结果的链接是 Google 新闻跳转页，无法直接解析正文。请点击「打开原文 ↗」进入文章后复制真实链接填入「原文链接」，或直接粘贴正文后点击「从粘贴正文抽句」。",
        });
        markParsed(r);
        return;
      }
    }
    const parsed = await parseArticle(target);
    parsed.url = target;
    if (!parsed.title || /^正在解析/.test(parsed.title)) parsed.title = /^正在解析/.test(r.title) ? "" : r.title;
    if (!parsed.source) parsed.source = r.source;
    if (!parsed.date) parsed.date = r.date;
    if (resolvedNote) {
      r.url = target;
      r.via_google = false;
    }
    r.parsed = parsed;
    box = detailEl(r);
    if (parsed.ok) {
      renderDetail(r, parsed, {
        ok: true,
        notice: esc((resolvedNote ? resolvedNote + " " : "") + "已解析正文" + (parsed.candidates.length ? "，抽取 " + parsed.candidates.length + " 条关键句候选" : "，但未抽取到合适的关键句，可粘贴正文补充") + "。请核对标题、来源与日期后保存。"),
      });
    } else {
      const why = parsed.reason === "wechat-blocked"
        ? "微信公众号对该自动解析通道返回了访问验证页，未能读取正文。"
        : "该网页暂时无法自动解析正文（站点限制或网络超时）。";
      renderDetail(r, parsed, {
        notice: esc(why) + "已尽量填入可获得的标题、来源与日期；请点击「打开原文复制正文 ↗」，将正文粘贴到下方后点击「从粘贴正文抽句」，或直接手动补全后保存。",
      });
    }
    markParsed(r);
  }

  function markParsed(r) {
    const box = detailEl(r);
    if (box) box.dataset.parsed = "1";
  }

  /* ---------- Engine actions ---------- */
  function updateExactLinks(q) {
    const query = (q || "").trim();
    const quoted = query ? '"' + query.replace(/["“”]/g, "") + '"' : "";
    const map = {
      sogou: query ? "https://weixin.sogou.com/weixin?type=2&query=" + encodeURIComponent(query) : "https://weixin.sogou.com/",
      baidu: query ? "https://www.baidu.com/s?wd=" + encodeURIComponent(quoted) : "https://www.baidu.com/",
      bing: query ? "https://www.bing.com/search?q=" + encodeURIComponent(quoted) : "https://www.bing.com/",
      google: query ? "https://www.google.com/search?q=" + encodeURIComponent(quoted) : "https://www.google.com/",
    };
    document.querySelectorAll("#ss-engine-exact-links a[data-exact]").forEach((a) => {
      a.href = map[a.dataset.exact];
    });
  }

  async function runUrlCapture(url) {
    const seq = ++engineSeq;
    engineResults.clear();
    engineOrder.length = 0;
    const status = document.getElementById("ss-engine-status");
    if (status) status.innerHTML = "";
    const resultsBox = document.getElementById("ss-engine-results");
    if (resultsBox) resultsBox.dataset.loading = "1";
    setChannelStatus("url", "loading", "链接解析：正在读取文章...");
    const r = {
      channel: "url",
      pinned: true,
      title: "正在解析：" + url,
      source: isWechatUrl(url) ? "微信公众号" : hostOf(url),
      date: "",
      url,
      snippet: "",
      wechat: isWechatUrl(url),
    };
    const localHit = (payload.items || []).find((it) => normUrl(it.url) === normUrl(url));
    if (localHit) {
      r.title = localHit.title;
      r.source = localHit.source_name;
      r.date = localHit.date || "";
      r.domain = localHit.domain;
      r.tags = localHit.tags || [];
    }
    addEngineResults([r]);
    await parseResult(r);
    if (seq !== engineSeq) return;
    if (resultsBox) delete resultsBox.dataset.loading;
    const p = r.parsed;
    if (p && p.title) {
      r.title = p.title;
      if (p.source) r.source = p.source;
      if (p.date) r.date = p.date;
    } else if (/^正在解析/.test(r.title)) {
      r.title = (isWechatUrl(url) ? "微信公众号文章（待补全标题）：" : "网页文章（待补全标题）：") + url;
    }
    setChannelStatus("url", p && p.ok ? "ok" : "fail", p && p.ok ? "链接解析：成功读取正文" : "链接解析：未能自动读取正文，请在卡片内手动补全 / 粘贴正文抽句");
    renderEngineResults();
    if (p && p.title) {
      runTitleSearch(p.title, { keepPinned: true, seq });
    }
  }

  async function runTitleSearch(q, opts) {
    const o = opts || {};
    const seq = o.seq || ++engineSeq;
    if (!o.keepPinned) {
      engineResults.clear();
      engineOrder.length = 0;
      const status = document.getElementById("ss-engine-status");
      if (status) status.innerHTML = "";
    }
    updateExactLinks(q);
    const resultsBox = document.getElementById("ss-engine-results");

    const t0 = performance.now();
    const local = localSearch(q);
    addEngineResults(local);
    setChannelStatus("local", local.length ? "ok" : "empty", "站内已收录：" + local.length + " 条（" + Math.round(performance.now() - t0) + "ms）");

    const jobs = [
      { id: "bing", label: "Bing 资讯", run: () => bingNewsSearch(q) },
      { id: "gnews", label: "Google 新闻", run: () => googleNewsSearch(q) },
      { id: "openalex", label: "OpenAlex", run: () => openAlexSearch(q) },
      { id: "crossref", label: "Crossref", run: () => crossrefSearch(q) },
    ];
    jobs.forEach((j) => setChannelStatus(j.id, "loading", j.label + "：检索中..."));
    if (resultsBox && !engineOrder.length) resultsBox.dataset.loading = "1";
    await Promise.allSettled(jobs.map(async (j) => {
      try {
        const list = await j.run();
        if (seq !== engineSeq) return;
        addEngineResults(list);
        setChannelStatus(j.id, list.length ? "ok" : "empty", j.label + "：" + list.length + " 条");
      } catch (e) {
        if (seq !== engineSeq) return;
        setChannelStatus(j.id, "fail", j.label + "：暂时不可用");
      }
    }));
    if (seq !== engineSeq) return;
    const wx = engineOrder.map((k) => engineResults.get(k)).filter((r) => r && r.wechat).length;
    setChannelStatus("wechat", wx ? "ok" : "empty", wx ? "微信公众号：匹配 " + wx + " 条" : "微信公众号：公开索引未返回公众号条目，可用「精确检索直达 → 搜狗微信搜索」后粘贴链接");
    if (resultsBox) delete resultsBox.dataset.loading;
    renderEngineResults();
  }

  function runEngine() {
    const input = document.getElementById("ss-engine-input");
    const q = ((input && input.value) || "").trim();
    if (!q) {
      showToast("请输入文章题目、关键词或粘贴文章链接");
      return;
    }
    if (isUrlInput(q)) runUrlCapture(q);
    else runTitleSearch(q);
  }

  function manualExtract() {
    const title = document.getElementById("ss-manual-title").value.trim();
    const source = document.getElementById("ss-manual-source").value.trim();
    const date = document.getElementById("ss-manual-date").value.trim();
    const url = document.getElementById("ss-manual-url").value.trim();
    const text = document.getElementById("ss-manual-text").value;
    if (!title && !url) {
      showToast("请至少填写文章标题或原文链接");
      return;
    }
    const r = {
      channel: "manual",
      pinned: true,
      title: title || url,
      source: source || (isWechatUrl(url) ? "微信公众号" : hostOf(url)),
      date,
      url,
      snippet: "",
      wechat: isWechatUrl(url) || /公众号/.test(source),
    };
    engineSeq++;
    engineResults.clear();
    engineOrder.length = 0;
    const status = document.getElementById("ss-engine-status");
    if (status) status.innerHTML = "";
    addEngineResults([r]);
    let cands = extractKeySentences(text, r.title, 6);
    if (!cands.length && text.trim()) cands = splitSentences(text).filter((s) => s.length >= 8).slice(0, 6);
    renderDetail(r, { title: r.title, source: r.source, date, url, ok: true, candidates: cands }, {
      ok: true,
      notice: cands.length ? "手动录入：已从粘贴正文中抽取 " + cands.length + " 条关键句候选。" : "手动录入：未粘贴正文或未抽取到关键句，可直接保存后在摘录笔记中补充。",
    });
    markParsed(r);
    showToast("已生成手动录入条目，可勾选关键句后保存");
  }

  function refreshEngineButtons() {
    document.querySelectorAll('#ss-engine-results button[data-engine-action="lib"]').forEach((b) => {
      const r = engineResults.get(b.dataset.key);
      if (!r) return;
      b.textContent = libButtonLabel(r);
      b.classList.toggle("is-saved", isInLibrary(r));
    });
    document.querySelectorAll("#ss-feed-grid button[data-action='lib']").forEach((b) => {
      const it = (payload.items || []).find((x) => x.id === b.dataset.id);
      if (!it) return;
      const saved = isInLibrary({ url: it.url, title: it.title });
      b.textContent = saved ? "★ 已收藏" : "收藏到资源库";
      b.classList.toggle("is-saved", saved);
    });
  }

  async function handleEngineAction(btn) {
    const action = btn.dataset.engineAction;
    const r = engineResults.get(btn.dataset.key);
    if (!r) return;
    if (action === "parse") {
      await parseResult(r);
      return;
    }
    if (action === "paste-extract") {
      const box = btn.closest(".ss-result__detail");
      const ta = box && box.querySelector('[data-field="paste"]');
      const text = ta ? ta.value : "";
      if (!text.trim()) { showToast("请先粘贴正文"); return; }
      const vals = {};
      box.querySelectorAll(".ss-parsed-meta [data-field]").forEach((el) => { vals[el.dataset.field] = el.value; });
      let cands = extractKeySentences(text, vals.title || r.title, 6);
      if (!cands.length) cands = splitSentences(text).filter((s) => s.length >= 8).slice(0, 6);
      renderDetail(r, { title: vals.title, source: vals.source, date: vals.date, url: vals.url, ok: true, candidates: cands }, {
        ok: true,
        notice: cands.length ? "已从粘贴正文中抽取 " + cands.length + " 条关键句候选。" : "粘贴内容中未找到合适的关键句。",
      });
      const d = detailEl(r);
      const ta2 = d && d.querySelector('[data-field="paste"]');
      if (ta2) ta2.value = text;
      markParsed(r);
      return;
    }
    if (action === "dual" || action === "lib" || action === "edit") {
      if (!btn.dataset.fromDetail && action !== "lib") {
        const box = detailEl(r);
        if (!box || box.hidden || box.dataset.parsed !== "1") await parseResult(r);
      }
      const item = collectDetail(r);
      if (/^正在解析|^.*待补全标题/.test(item.title) && !btn.dataset.fromDetail) {
        showToast("请先补全文章标题");
      }
      if (action === "lib") {
        if (isInLibrary(item)) {
          removeFromLibrary(item);
          showToast("已从「我的资源库」移出");
        } else {
          saveToLibrary(item);
          showToast("已收藏到「我的资源库」");
        }
        refreshEngineButtons();
        return;
      }
      if (action === "dual") {
        const added = saveToLibrary(item);
        const noteRes = await saveExcerptNote(item);
        notifyStateChanged();
        updateStats();
        renderNotes();
        refreshEngineButtons();
        showToast((added ? "已收藏到「我的资源库」" : "「我的资源库」中已有该条目") + "；摘录笔记" + (noteRes === "created" ? "已生成" : "已合并更新") + "（共 " + notes.length + " 条笔记）");
        return;
      }
      if (action === "edit") {
        const existing = findNoteIndex(item);
        prefillNoteFromArticle({
          title: item.title,
          source_name: item.source,
          date: item.date,
          url: item.url,
          domain: r.domain,
        }, item.quotes);
        if (existing >= 0) {
          const n = notes[existing];
          document.getElementById("note-edit-id").value = n.id;
          document.getElementById("note-commentary").value = n.commentary || "";
          if (n.usage) document.getElementById("note-usage").value = n.usage;
          if ((n.topics || []).length) setSelectedTopics(n.topics);
          const merged = Array.from(new Set([...(n.quotes || []), ...(item.quotes || [])]));
          document.getElementById("note-quotes").value = merged.join("\n");
          document.getElementById("ss-form-heading").textContent = "正在编辑摘录笔记";
          document.getElementById("ss-form-submit").textContent = "更新笔记";
          document.getElementById("ss-form-cancel-edit").hidden = false;
        }
      }
    }
  }

  function bindEngine() {
    const form = document.getElementById("ss-engine-form");
    if (!form) return;
    form.addEventListener("submit", (e) => { e.preventDefault(); runEngine(); });
    const input = document.getElementById("ss-engine-input");
    input.addEventListener("input", () => updateExactLinks(isUrlInput(input.value) ? "" : input.value));
    input.addEventListener("paste", () => {
      setTimeout(() => {
        const v = input.value.trim();
        updateExactLinks(isUrlInput(v) ? "" : v);
        if (isUrlInput(v)) runUrlCapture(v);
      }, 30);
    });
    document.getElementById("ss-engine-scopes").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-scope]");
      if (!b) return;
      engineScope = b.dataset.scope || "all";
      document.querySelectorAll("#ss-engine-scopes .ss-pill").forEach((x) => x.classList.toggle("is-active", x === b));
      renderEngineResults();
    });
    document.getElementById("ss-engine-manual-toggle").addEventListener("click", () => {
      const panel = document.getElementById("ss-engine-manual");
      const open = panel.hidden;
      panel.hidden = !open;
      document.getElementById("ss-engine-manual-toggle").setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        const v = input.value.trim();
        if (isUrlInput(v) && !document.getElementById("ss-manual-url").value) document.getElementById("ss-manual-url").value = v;
        else if (v && !document.getElementById("ss-manual-title").value) document.getElementById("ss-manual-title").value = v;
      }
    });
    document.getElementById("ss-manual-extract").addEventListener("click", manualExtract);
    document.getElementById("ss-engine-results").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-engine-action]");
      if (btn) handleEngineAction(btn);
    });
  }

  /* ---------- Init ---------- */
  async function init() {
    bindEvents();
    bindEngine();
    await loadPersistedState();

    try {
      const resp = await fetch(DATA_URL + "?v=" + Date.now());
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      payload = await resp.json();
    } catch (err) {
      console.error("Failed to load social-science.json:", err);
      const grid = document.getElementById("ss-feed-grid");
      if (grid) {
        grid.innerHTML = '<div class="ss-empty-state" style="grid-column:1/-1;"><h3>暂时无法加载实时资讯数据</h3><p>请刷新重试，或直接使用「摘录与笔记工作台」。</p></div>';
      }
    }

    sourceMap = new Map((payload.sources || []).map((s) => [s.id, s]));
    statusMap = new Map(((payload.meta && payload.meta.sources_status) || []).map((st) => [st.id, st]));

    populateSelectors();
    updateStats();
    renderFeed();
    renderNotes();
    renderSources();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
