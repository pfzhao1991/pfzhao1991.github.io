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

  function prefillNoteFromArticle(article) {
    resetNoteForm();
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

  /* ---------- Init ---------- */
  async function init() {
    bindEvents();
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
