/* 科研工作台 · Tools4Science Tile / Interactive Mind Map / Collapsible Outline */
(function () {
  "use strict";

  const STORAGE_KEY = "pfzhao_tools4science_v1";
  let defaultTree = null;
  let tree = null;
  let currentView = "tile"; // tile | mindmap | outline
  let activeCategory = "ALL";
  let searchQuery = "";
  let collapsedIds = new Set();

  // Mind map pan/zoom state
  let mmScale = 0.9;
  let mmTx = 40;
  let mmTy = 40;
  let dragging = false;
  let dragStart = { x: 0, y: 0, tx: 0, ty: 0 };

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function genId() {
    return "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function saveTree() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tree)); } catch (_) {}
  }

  function loadStoredTree() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.id === "root" ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function findNodeAndParent(node, targetId, parent) {
    if (node.id === targetId) return { node, parent };
    for (const ch of node.children || []) {
      const found = findNodeAndParent(ch, targetId, node);
      if (found) return found;
    }
    return null;
  }

  function collectAllNodes(node, out, path) {
    const curPath = node.id === "root" ? node.title : (path ? path + " / " + node.title : node.title);
    out.push({ id: node.id, title: node.title, level: node.level, path: curPath });
    for (const ch of node.children || []) {
      collectAllNodes(ch, out, node.id === "root" ? "" : curPath);
    }
  }

  function filterNode(node, q) {
    if (!q) return node;
    const hit = (node.title || "").toLowerCase().includes(q) || (node.url || "").toLowerCase().includes(q) || (node.desc || "").toLowerCase().includes(q);
    if (hit) return node;
    const keptChildren = [];
    for (const ch of node.children || []) {
      const f = filterNode(ch, q);
      if (f) keptChildren.push(f);
    }
    if (keptChildren.length) {
      return Object.assign({}, node, { children: keptChildren });
    }
    return null;
  }

  function countStats(node) {
    let nodes = node.id === "root" ? 0 : 1;
    let links = node.url ? 1 : 0;
    for (const ch of node.children || []) {
      const s = countStats(ch);
      nodes += s.nodes;
      links += s.links;
    }
    return { nodes, links };
  }

  /* ---------- Markdown Export & Import ---------- */
  function treeToMarkdown(node) {
    const lines = [];
    function walk(n, depth) {
      const hashes = "#".repeat(Math.min(Math.max(depth, 1), 6));
      let label = n.title || "";
      if (n.url) {
        label = label === n.url ? ("<" + n.url + ">") : ("[" + label + "](" + n.url + ")");
      }
      lines.push(hashes + " " + label);
      lines.push("");
      for (const ch of n.children || []) {
        walk(ch, depth + 1);
      }
    }
    walk(node, 1);
    return lines.join("\n");
  }

  function markdownToTree(mdText) {
    const lines = String(mdText || "").split(/\r?\n/);
    const root = { id: "root", title: "Tools4Science", level: 1, url: "", children: [] };
    const stack = [root];
    let counter = 0;

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const hm = line.match(/^(#{1,6})\s+(.*)$/);
      if (!hm) continue;
      const level = hm[1].length;
      const text = hm[2].trim().replace(/\\&/g, "&");
      let url = "";
      let title = text;
      const ml = text.match(/^\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)$/);
      const al = text.match(/^<(https?:\/\/[^>\s]+)>$/);
      if (ml) {
        title = ml[1].trim();
        url = ml[2].trim();
      } else if (al) {
        title = al[1].trim();
        url = al[1].trim();
      } else {
        const inline = text.match(/\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/);
        if (inline) {
          url = inline[2].trim();
          title = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g, "$1").trim();
        }
      }
      if (level === 1 && counter === 0) {
        root.title = title || "Tools4Science";
        continue;
      }
      counter++;
      const node = { id: "m" + counter + "_" + genId(), title, level, url, children: [] };
      while (stack.length > 1 && stack[stack.length - 1].level >= level) {
        stack.pop();
      }
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    }
    return root;
  }

  /* ---------- Edit / Delete / Add Actions ---------- */
  function editNode(id) {
    const found = findNodeAndParent(tree, id, null);
    if (!found) return;
    const n = found.node;
    const newTitle = prompt("修改名称：", n.title);
    if (newTitle === null) return;
    const newUrl = prompt("修改网址（分类或纯文字备注可留空）：", n.url || "");
    if (newUrl === null) return;
    n.title = newTitle.trim() || n.title;
    n.url = newUrl.trim();
    saveTree();
    renderAll();
  }

  function deleteNode(id) {
    if (id === "root") return;
    const found = findNodeAndParent(tree, id, null);
    if (!found || !found.parent) return;
    const hasKids = (found.node.children || []).length > 0;
    const msg = hasKids
      ? ("确定删除「" + found.node.title + "」及其下全部 " + found.node.children.length + " 个子节点吗？")
      : ("确定删除「" + found.node.title + "」吗？");
    if (!confirm(msg)) return;
    found.parent.children = (found.parent.children || []).filter((c) => c.id !== id);
    try {
      const deleted = new Set(loadCatalogDeletions());
      (function mark(n) {
        deleted.add(String(n.id));
        for (const ch of n.children || []) mark(ch);
      })(found.node);
      localStorage.setItem(CATALOG_DELETED_KEY, JSON.stringify(Array.from(deleted)));
    } catch (_) {}
    saveTree();
    renderAll();
  }


  /* ---------- Catalog upgrade for returning visitors ----------
     The tree is cached in localStorage, so a saved copy would otherwise hide
     default items added later. When the shipped catalog revision changes,
     default links whose id starts with "xlj-" and whose URL is not already in
     the saved tree are merged in (under matching category titles, recreating
     missing categories). User-added items, edits and earlier deletions of
     older default items are kept. The revision is recorded so an item the
     user deletes afterwards is not re-added on the next visit. */
  const CATALOG_REV = "20270101-yanweb";
  const PREVIOUS_CATALOG_REV = "20261231-skill-desc2";
  const CATALOG_REV_KEY = "pfzhao_tools4science_catalog_rev";
  const CATALOG_PREFIX = "xlj-";

  function catalogUrlKey(u) {
    const raw = String(u || "").trim();
    if (!/^https?:\/\//i.test(raw)) return "";
    try {
      const x = new URL(raw);
      const host = x.hostname.toLowerCase().replace(/^www\./, "") + (x.port ? ":" + x.port : "");
      const path = x.pathname.replace(/\/+$/, "");
      return host + path + x.search + x.hash;
    } catch (_) {
      return raw.toLowerCase();
    }
  }

  function collectUrlKeys(node, set) {
    const k = catalogUrlKey(node.url);
    if (k) set.add(k);
    for (const e of node.extra_links || []) {
      const ek = catalogUrlKey(typeof e === "string" ? e : e && e.url);
      if (ek) set.add(ek);
    }
    for (const ch of node.children || []) collectUrlKeys(ch, set);
  }

  function collectIds(node, set) {
    set.add(node.id);
    for (const ch of node.children || []) collectIds(ch, set);
  }

  function hasCatalogAdditions(node) {
    if (String(node.id || "").startsWith(CATALOG_PREFIX)) return true;
    return (node.children || []).some(hasCatalogAdditions);
  }

  const CATALOG_DELETED_KEY = "pfzhao_tools4science_deleted_v1";
  function loadCatalogDeletions() {
    try {
      const d = JSON.parse(localStorage.getItem(CATALOG_DELETED_KEY) || "[]");
      return Array.isArray(d) ? d : [];
    } catch (_) { return []; }
  }

  function yanwebUrlKey(u) {
    const k = catalogUrlKey(u);
    if (!k) return "";
    try {
      const x = new URL(String(u).trim());
      const tracking = new Set(["source","ref","from","channel","channelcode","invite","invite_code","inviter","invitecode","icode","passagecode","aff","affiliate","partner","p_s_c","invitationcode","invitation_code","sharecode","share_code","share","promoter","promo","spm","referrer","referer","yq","kwd","bd_vid","spread","invitation","code_from","via","cmp","sc","sales","sale","agent","aid_channel","cg_click_id","cgv","utm","ch","hmmd","inviteid","regfrom","track_id","fromid","stat","attr_tracker_id","sourceid","channelid","ad_channel","referral","campaign_id","tracking_id","__cf_chl_rt_tk","__cf_chl_tk"]);
      for (const q of Array.from(x.searchParams.keys())) {
        if (tracking.has(q.toLowerCase()) || q.toLowerCase().startsWith("utm_")) x.searchParams.delete(q);
      }
      return catalogUrlKey(x.href);
    } catch (_) { return k; }
  }

  function hasYanwebAdditions(node) {
    if (String(node.id || "").startsWith("xlj-yanweb-")) return true;
    return (node.children || []).some(hasYanwebAdditions);
  }

  function mergeCatalogAdditions(stored, defaults, incremental) {
    const urls = new Set();
    const ids = new Set();
    collectUrlKeys(stored, urls);
    collectIds(stored, ids);
    const deleted = new Set(loadCatalogDeletions());
    const normalized = new Set();
    (function index(n) {
      if (n.url) normalized.add(yanwebUrlKey(n.url));
      for (const e of n.extra_links || []) {
        const u = typeof e === "string" ? e : e && e.url;
        if (u) normalized.add(yanwebUrlKey(u));
      }
      for (const ch of n.children || []) index(ch);
    })(stored);
    let added = 0;

    function place(parent, dn) {
      const kids = dn.children || [];
      const isLink = !!dn.url && kids.length === 0;
      const isYanweb = String(dn.id || "").startsWith("xlj-yanweb-");
      if (isLink) {
        if (!String(dn.id || "").startsWith(CATALOG_PREFIX)) return;
        if (incremental && !isYanweb) return;
        const k = catalogUrlKey(dn.url);
        if (!k || urls.has(k) || ids.has(dn.id) || deleted.has(String(dn.id))) return;
        if (isYanweb && normalized.has(yanwebUrlKey(dn.url))) return;
        const copy = clone(dn);
        copy.level = Math.min(6, (parent.level || 1) + 1);
        parent.children = parent.children || [];
        parent.children.push(copy);
        urls.add(k);
        normalized.add(yanwebUrlKey(dn.url));
        ids.add(copy.id);
        added++;
        return;
      }
      if (incremental ? !hasYanwebAdditions(dn) : !hasCatalogAdditions(dn)) return;
      let target = (parent.children || []).find((c) => c.id === dn.id) ||
        (parent.children || []).find((c) => (c.title || "") === (dn.title || "") && !(c.url && !(c.children || []).length));
      if (!target && incremental) {
        const moved = findNodeAndParent(stored, dn.id);
        if (moved) target = moved.node;
      }
      if (!target) {
        if (ids.has(dn.id) || deleted.has(String(dn.id))) return;
        // A category that existed before this import was deliberately removed
        // by a visitor who already had the previous catalog.
        if (incremental && !isYanweb) return;
        target = clone(dn);
        target.level = Math.min(6, (parent.level || 1) + 1);
        const freshKids = target.children || [];
        target.children = [];
        parent.children = parent.children || [];
        parent.children.push(target);
        ids.add(target.id);
        for (const ch of freshKids) place(target, ch);
        return;
      }
      for (const ch of kids) place(target, ch);
    }

    for (const ch of defaults.children || []) place(stored, ch);
    return added;
  }

  /* Copy shipped descriptions onto the visitor's saved tree. Matching is by
     node id, then by normalized URL. A description the visitor already has is
     kept unless it is identical to the shipped one. */
  function mergeCatalogDescriptions(stored, defaults) {
    const byId = new Map();
    const byUrl = new Map();
    (function index(n) {
      if (n.desc) {
        byId.set(n.id, n.desc);
        const k = catalogUrlKey(n.url);
        if (k && !byUrl.has(k)) byUrl.set(k, n.desc);
      }
      for (const ch of n.children || []) index(ch);
    })(defaults);
    let changed = 0;
    (function apply(n) {
      const k = catalogUrlKey(n.url);
      const d = byId.get(n.id) || (k ? byUrl.get(k) : "");
      if (d && n.desc !== d && (!n.desc || byId.has(n.id))) {
        n.desc = d;
        changed++;
      }
      for (const ch of n.children || []) apply(ch);
    })(stored);
    return changed;
  }

  function applyCatalogUpgrade(stored) {
    let rev = null;
    try { rev = localStorage.getItem(CATALOG_REV_KEY); } catch (_) {}
    if (rev === CATALOG_REV) return stored;
    let added = 0;
    try { added = mergeCatalogAdditions(stored, defaultTree, rev === PREVIOUS_CATALOG_REV); } catch (_) { added = 0; }
    let described = 0;
    try { described = mergeCatalogDescriptions(stored, defaultTree); } catch (_) { described = 0; }
    try {
      if (added > 0 || described > 0) localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
      localStorage.setItem(CATALOG_REV_KEY, CATALOG_REV);
    } catch (_) {}
    return stored;
  }

  /* ---------- Icons: favicon with DuckDuckGo fallback, then monogram ---------- */
  const VIEW_KEY = "pfzhao_tools4science_view_v2";
  let sectionCollapsed = new Set();

  function hostnameOf(url) {
    const u = String(url || "").trim();
    if (!/^https?:\/\//i.test(u)) return "";
    try {
      const h = new URL(u).hostname.toLowerCase();
      return h.replace(/^www\./, "");
    } catch (_) {
      const m = u.match(/^https?:\/\/([^\/\s:?#]+)/i);
      return m ? m[1].toLowerCase().replace(/^www\./, "") : "";
    }
  }

  function isUrlTitle(t) {
    return /^https?:\/\//i.test(String(t || "").trim());
  }

  function displayTitle(n) {
    const t = String(n.title || "").trim();
    if (isUrlTitle(t)) {
      const h = hostnameOf(t);
      if (h) return h;
    }
    return t || hostnameOf(n.url) || "(未命名)";
  }

  function hashHue(str) {
    let h = 0;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    // muted, evenly spread palette
    const hues = [210, 168, 28, 262, 340, 140, 12, 190, 48, 300, 96, 230];
    return hues[h % hues.length];
  }

  function monogramOf(n, host) {
    let src = "";
    if (host) {
      src = host.replace(/^\d+\.\d+\.\d+\.\d+$/, "") || host;
      const parts = src.split(".").filter(Boolean);
      // use the registrable-ish label
      src = parts.length >= 2 ? parts[parts.length - 2] : parts[0] || src;
      if (/^(com|net|org|edu|gov|ac)$/.test(src) && parts.length >= 3) src = parts[parts.length - 3];
    }
    if (!src) src = displayTitle(n);
    src = src.replace(/^[\s\[\]【】（）()《》"'“”]+/, "");
    const chars = Array.from(src);
    if (!chars.length) return "·";
    const first = chars[0];
    if (/[\u3400-\u9fff\uf900-\ufaff]/.test(first)) return first;
    let out = first;
    if (chars[1] && /[a-z0-9]/i.test(chars[1]) && /[a-z]/i.test(first)) out += chars[1];
    return out;
  }

  function iconHtml(n, sizeCls) {
    const host = hostnameOf(n.url);
    const mono = monogramOf(n, host);
    const hue = hashHue(host || displayTitle(n));
    const note = !n.url;
    const img = host
      ? '<img src="https://www.google.com/s2/favicons?domain=' + encodeURIComponent(host) + '&amp;sz=64" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fav-host="' + esc(host) + '" data-fav-step="0">'
      : "";
    return (
      '<span class="t4s-ico ' + (sizeCls || "") + (note ? " is-note" : "") + '" style="--mh:' + hue + '" aria-hidden="true">' +
        '<span class="t4s-mono">' + esc(mono) + "</span>" + img +
      "</span>"
    );
  }

  function onFavLoad(img) {
    // Google returns a 16px generic globe when it has no icon; treat that as a miss.
    if (img.dataset.favStep === "0" && img.naturalWidth > 0 && img.naturalWidth <= 16 && img.dataset.favHost && !/^\d/.test(img.dataset.favHost)) {
      tryDuck(img);
      return;
    }
    img.classList.add("is-loaded");
  }
  function tryDuck(img) {
    img.dataset.favStep = "1";
    img.classList.remove("is-loaded");
    img.src = "https://icons.duckduckgo.com/ip3/" + encodeURIComponent(img.dataset.favHost) + ".ico";
  }
  function onFavError(img) {
    if (img.dataset.favStep === "0") tryDuck(img);
    else img.remove();
  }
  function bindFavicons(scope) {
    (scope || document).querySelectorAll("img[data-fav-host]").forEach((img) => {
      if (img.dataset.favBound) return;
      img.dataset.favBound = "1";
      img.addEventListener("load", () => onFavLoad(img));
      img.addEventListener("error", () => onFavError(img));
      if (img.complete) {
        if (img.naturalWidth > 0) onFavLoad(img);
        else onFavError(img);
      }
    });
  }

  function highlight(text) {
    const s = String(text == null ? "" : text);
    const q = searchQuery.toLowerCase();
    if (!q) return esc(s);
    const lower = s.toLowerCase();
    let out = "";
    let i = 0;
    while (i < s.length) {
      const j = lower.indexOf(q, i);
      if (j < 0) { out += esc(s.slice(i)); break; }
      out += esc(s.slice(i, j)) + '<mark class="t4s-hit">' + esc(s.slice(j, j + q.length)) + "</mark>";
      i = j + q.length;
      if (q.length === 0) break;
    }
    return out;
  }

  function opsHtml(id, cls) {
    return (
      '<span class="' + cls + '">' +
        '<button type="button" class="t4s-op" data-edit="' + esc(id) + '" title="编辑" aria-label="编辑">✎</button>' +
        '<button type="button" class="t4s-op is-del" data-del="' + esc(id) + '" title="删除" aria-label="删除">×</button>' +
      "</span>"
    );
  }

  function metaLine(n) {
    const host = hostnameOf(n.url);
    if (host) {
      const t = String(n.title || "").trim();
      if (isUrlTitle(t)) {
        try { const p = new URL(t).pathname; if (p && p !== "/") return host + p; } catch (_) {}
      }
      return host;
    }
    if (n.url) return n.url;
    return "备注";
  }

  /* A linked entry whose descendants are only text notes (descriptions) is shown
     as one card: the notes are folded into its description instead of being
     rendered as separate note cards. */
  function descendantsAreNotes(n) {
    for (const ch of n.children || []) {
      if (ch.url) return false;
      if (!descendantsAreNotes(ch)) return false;
    }
    return true;
  }

  function isFoldedEntry(n) {
    // A note entry (no URL) whose descendants are only placeholder notes (标题 / 子主题).
    if (!n.url && hasKids(n) && descendantsAreNotes(n) && n.desc) return true;
    if (!(n.url && hasKids(n))) return false;
    if (descendantsAreNotes(n)) return true;
    // Notes that only repeat this entry's own URL (e.g. install/update links) are folded too.
    const own = catalogUrlKey(n.url);
    let ok = true;
    (function walk(x) {
      for (const ch of x.children || []) {
        if (ch.url && catalogUrlKey(ch.url) !== own) ok = false;
        walk(ch);
      }
    })(n);
    return ok;
  }

  function noteTexts(n, out) {
    for (const ch of n.children || []) {
      const t = String(ch.title || "").trim();
      if (t && t !== "标题" && t !== "子主题") out.push(t);
      noteTexts(ch, out);
    }
    return out;
  }

  function descOf(n) {
    const d = String(n.desc || "").trim();
    if (d) return d;
    if (isFoldedEntry(n)) return noteTexts(n, []).join(" ");
    return "";
  }

  function shortUrl(u) {
    let s = String(u || "").trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "");
    if (s.length > 64) s = s.slice(0, 40) + "…" + s.slice(-20);
    return s;
  }

  function descHtml(n, cls) {
    const d = descOf(n);
    return d ? '<span class="' + cls + '">' + highlight(d) + "</span>" : "";
  }

  function cardHtml(n) {
    const title = displayTitle(n);
    const meta = metaLine(n);
    const desc = descOf(n);
    const tip = (n.title || "") + (desc ? "\n" + desc : "") + (n.url ? "\n" + n.url : "");
    const urlLine = n.url ? '<span class="t4s-card__url" title="' + esc(n.url) + '">' + highlight(shortUrl(n.url)) + "</span>" : "";
    const inner =
      iconHtml(n, "") +
      '<span class="t4s-card__text">' +
        '<span class="t4s-card__title">' + highlight(title) + "</span>" +
        descHtml(n, "t4s-card__desc") +
        (n.url ? urlLine : '<span class="t4s-card__meta">' + highlight(meta) + "</span>") +
      "</span>";
    const main = n.url
      ? '<a class="t4s-card__main" href="' + esc(n.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(tip) + '">' + inner + "</a>"
      : '<span class="t4s-card__main" title="' + esc(tip) + '">' + inner + "</span>";
    return '<div class="t4s-card' + (n.url ? "" : " is-note") + (desc ? " has-desc" : "") + '" data-node="' + esc(n.id) + '">' + main + opsHtml(n.id, "t4s-card__ops") + "</div>";
  }

  function chipHtml(n) {
    const title = displayTitle(n);
    const tip = (n.title || "") + (n.url ? "\n" + n.url : "");
    const dDesc = descOf(n);
    const inner = iconHtml(n, "t4s-ico--sm") + '<span class="t4s-dchip__label">' + highlight(title) + "</span>" +
      (dDesc ? '<span class="t4s-dchip__desc">' + highlight(dDesc) + "</span>" : "") +
      (n.url ? '<span class="t4s-dchip__url">' + esc(shortUrl(n.url)) + "</span>" : "");
    const ops = opsHtml(n.id, "t4s-dchip__ops");
    if (n.url) {
      return '<a class="t4s-dchip" data-node="' + esc(n.id) + '" href="' + esc(n.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(tip) + '">' + inner + ops + "</a>";
    }
    return '<span class="t4s-dchip is-note" data-node="' + esc(n.id) + '" title="' + esc(tip) + '">' + inner + ops + "</span>";
  }

  function hasKids(n) { return !!(n.children && n.children.length); }

  function leafCount(n) {
    let c = 0;
    if (!hasKids(n)) return 1;
    if (n.url) c++;
    for (const ch of n.children) c += leafCount(ch);
    return c;
  }

  function subHeadHtml(n, nested, pathPrefix) {
    const label = (pathPrefix ? esc(pathPrefix) + " › " : "") + (n.url
      ? '<a href="' + esc(n.url) + '" target="_blank" rel="noopener noreferrer">' + highlight(n.title) + "</a>"
      : highlight(n.title));
    return (
      '<div class="t4s-sub' + (nested ? " t4s-sub--nested" : "") + '">' +
        '<span class="t4s-sub__label">' + label + "</span>" +
        (n.desc ? '<span class="t4s-sub__desc">' + highlight(n.desc) + "</span>" : "") +
        '<span class="t4s-sub__cnt">' + leafCount(n) + "</span>" +
        '<span class="t4s-sub__line"></span>' +
        '<span class="t4s-sub__ops">' +
        '<button type="button" class="t4s-op" data-add-under="' + esc(n.id) + '" title="在此分类下新增">+</button>' +
        '<button type="button" class="t4s-op" data-edit="' + esc(n.id) + '" title="编辑">✎</button>' +
        '<button type="button" class="t4s-op is-del" data-del="' + esc(n.id) + '" title="删除">×</button>' +
        "</span>" +
      "</div>"
    );
  }

  /* Emit children in source order: leaves become cards; groups become inline sub-labels. */
  function emitChildren(node, out, itemFn, depth) {
    for (const ch of node.children || []) {
      if (hasKids(ch) && !isFoldedEntry(ch)) {
        out.push(subHeadHtml(ch, depth > 0, ""));
        emitChildren(ch, out, itemFn, depth + 1);
      } else {
        out.push(itemFn(ch));
      }
    }
  }

  function categoryHeadHtml(cat, collapsible) {
    const collapsed = collapsible && sectionCollapsed.has(cat.id) && !searchQuery;
    const st = countStats(cat);
    const title = cat.url
      ? '<a href="' + esc(cat.url) + '" target="_blank" rel="noopener noreferrer">' + highlight(cat.title) + "</a>"
      : highlight(cat.title);
    return {
      collapsed,
      html:
        '<div class="t4s-cat__head">' +
          (collapsible ? '<button type="button" class="t4s-cat__toggle" data-sec-toggle="' + esc(cat.id) + '" aria-expanded="' + (!collapsed) + '" title="' + (collapsed ? "展开" : "折叠") + '">' + (collapsed ? "+" : "−") + "</button>" : "") +
          '<span class="t4s-cat__bar" aria-hidden="true"></span>' +
          '<h2 class="t4s-cat__title">' + title + "</h2>" +
          '<span class="t4s-count" title="' + st.nodes + " 个节点，" + st.links + ' 个网址">' + leafCount(cat) + " 项 · " + st.links + " 链接</span>" +
          '<span class="t4s-cat__ops">' +
            '<button type="button" class="t4s-op" data-add-under="' + esc(cat.id) + '" title="在此分类下新增">+</button>' +
            '<button type="button" class="t4s-op" data-edit="' + esc(cat.id) + '" title="编辑分类">✎</button>' +
            '<button type="button" class="t4s-op is-del" data-del="' + esc(cat.id) + '" title="删除分类">×</button>' +
          "</span>" +
        "</div>",
    };
  }

  function visibleCats(viewRoot) {
    return (viewRoot.children || []).filter((c) => activeCategory === "ALL" || c.id === activeCategory);
  }

  function bindCommon(container) {
    container.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); editNode(b.dataset.edit); }));
    container.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); deleteNode(b.dataset.del); }));
    container.querySelectorAll("[data-add-under]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openAddUnder(b.dataset.addUnder); }));
    container.querySelectorAll("[data-sec-toggle]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.secToggle;
      if (sectionCollapsed.has(id)) sectionCollapsed.delete(id); else sectionCollapsed.add(id);
      renderAll();
    }));
    // chips are <a>: prevent navigation when clicking their edit/delete buttons
    bindFavicons(container);
  }

  function renderSectionedView(viewRoot, container, itemFn, gridCls, wrapCls) {
    const cats = visibleCats(viewRoot);
    if (!cats.length) {
      container.innerHTML = '<p class="t4s-empty">当前搜索或分类下暂无工具条目。</p>';
      return;
    }
    const html = cats.map((cat) => {
      const head = categoryHeadHtml(cat, true);
      const out = [];
      if (cat.url && !hasKids(cat)) out.push(itemFn(cat));
      emitChildren(cat, out, itemFn, 0);
      if (!out.length) out.push('<p class="t4s-empty" style="grid-column:1/-1;padding:10px;">此分类下暂无条目</p>');
      return (
        '<section class="t4s-cat' + (head.collapsed ? " is-collapsed" : "") + '" id="t4s-cat-' + esc(cat.id) + '">' +
          head.html +
          '<div class="t4s-cat__body ' + gridCls + '">' + out.join("") + "</div>" +
        "</section>"
      );
    }).join("");
    container.innerHTML = wrapCls ? '<div class="' + wrapCls + '">' + html + "</div>" : html;
    bindCommon(container);
  }

  function renderTileView(viewRoot, container) {
    renderSectionedView(viewRoot, container, cardHtml, "t4s-grid", "");
  }

  function renderDirectoryView(viewRoot, container) {
    renderSectionedView(viewRoot, container, chipHtml, "t4s-dirgrid", "t4s-dir");
  }

  /* ---------- Render Interactive Mind Map (SVG Horizontal Tree) ---------- */
  let mmBounds = null;
  let mmFitted = false;
  const mmPan = { bound: false };

  function textWidth(str, size) {
    let w = 0;
    for (const ch of Array.from(str)) w += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? size : size * 0.58;
    return w;
  }

  function renderMindMapView(viewRoot, container) {
    const mmRoot = activeCategory === "ALL"
      ? viewRoot
      : Object.assign({}, viewRoot, { children: (viewRoot.children || []).filter((c) => c.id === activeCategory) });

    const ROW_H = 36;
    const COL_GAP = 250;
    const nodes = [];
    const edges = [];
    let leafRow = 0;

    function layout(n, depth) {
      const kids = (!collapsedIds.has(n.id) && n.children) ? n.children : [];
      const x = depth * COL_GAP;
      let y;
      if (!kids.length) {
        y = leafRow * ROW_H;
        leafRow++;
      } else {
        const childYs = kids.map((c) => layout(c, depth + 1));
        y = (childYs[0] + childYs[childYs.length - 1]) / 2;
      }
      const label = displayTitle(n);
      const shown = label.length > 24 ? label.slice(0, 23) + "…" : label;
      const isLeafLink = !hasKids(n);
      const iconW = isLeafLink ? 24 : 0;
      const boxW = Math.min(230, Math.max(70, Math.ceil(textWidth(shown, 12.5)) + 20 + iconW));
      nodes.push({ node: n, x, y, depth, w: boxW, shown, icon: isLeafLink, hasKids: hasKids(n), collapsed: collapsedIds.has(n.id) });
      for (const c of kids) edges.push({ fromId: n.id, toId: c.id });
      return y;
    }

    layout(mmRoot, 0);
    const byId = new Map(nodes.map((nd) => [nd.node.id, nd]));

    const edgePaths = edges.map((e) => {
      const a = byId.get(e.fromId);
      const b = byId.get(e.toId);
      if (!a || !b) return "";
      const x1 = a.x + a.w + (a.hasKids ? 18 : 0);
      const y1 = a.y;
      const x2 = b.x;
      const y2 = b.y;
      const mx = (x1 + x2) / 2;
      const stroke = a.depth === 0 ? "var(--accent)" : "var(--muted)";
      return '<path d="M' + x1 + " " + y1 + " C" + mx + " " + y1 + " " + mx + " " + y2 + " " + x2 + " " + y2 + '" fill="none" stroke="' + stroke + '" stroke-opacity="' + (a.depth === 0 ? "0.45" : "0.35") + '" stroke-width="' + (a.depth === 0 ? "1.6" : "1.2") + '"/>';
    }).join("");

    const nodeEls = nodes.map((nd) => {
      const n = nd.node;
      const isRoot = nd.depth === 0;
      const fill = isRoot ? "var(--accent)" : (nd.depth === 1 ? "var(--chip-bg)" : "var(--card)");
      const stroke = isRoot ? "var(--accent)" : (nd.depth === 1 ? "var(--accent-teal)" : (n.url ? "var(--border)" : "var(--border)"));
      const textFill = isRoot ? "var(--bg)" : (n.url ? "var(--accent-teal)" : (nd.hasKids ? "var(--ink)" : "var(--muted)"));
      const h = nd.depth <= 1 ? 28 : 26;
      const rect = '<rect x="' + nd.x + '" y="' + (nd.y - h / 2) + '" width="' + nd.w + '" height="' + h + '" rx="' + (nd.depth <= 1 ? 5 : 4) + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="1"/>';
      const icon = nd.icon
        ? '<foreignObject class="t4s-mm-fo" x="' + (nd.x + 5) + '" y="' + (nd.y - 9) + '" width="18" height="18">' + iconHtml(n, "") + "</foreignObject>"
        : "";
      const tx = nd.x + (nd.icon ? 28 : 10);
      const txt = '<text x="' + tx + '" y="' + (nd.y + 4.5) + '" font-size="' + (nd.depth <= 1 ? "13" : "12.5") + '" font-weight="' + (nd.depth <= 1 ? "700" : (n.url ? "600" : "400")) + '" fill="' + textFill + '">' + highlight(nd.shown) + "</text>";
      const tip = "<title>" + esc((n.title || "") + (n.url ? "\n" + n.url : "")) + "</title>";
      const wrapped = n.url
        ? '<a href="' + esc(n.url) + '" target="_blank" rel="noopener noreferrer">' + tip + rect + icon + txt + "</a>"
        : (tip + rect + icon + txt);
      const toggle = nd.hasKids
        ? '<g data-mm-toggle="' + esc(n.id) + '" style="cursor:pointer;">' +
            '<circle cx="' + (nd.x + nd.w + 9) + '" cy="' + nd.y + '" r="7.5" fill="var(--bg)" stroke="var(--muted)" stroke-width="1"/>' +
            '<text x="' + (nd.x + nd.w + 9) + '" y="' + (nd.y + 3.8) + '" text-anchor="middle" font-size="11" font-weight="700" fill="var(--ink)">' + (nd.collapsed ? "+" : "−") + "</text>" +
          "</g>"
        : "";
      return "<g>" + wrapped + toggle + "</g>";
    }).join("");

    let minY = Infinity, maxY = -Infinity, maxX = 0;
    nodes.forEach((nd) => {
      minY = Math.min(minY, nd.y - 16);
      maxY = Math.max(maxY, nd.y + 16);
      maxX = Math.max(maxX, nd.x + nd.w + 22);
    });
    mmBounds = { minX: -6, minY: minY - 4, maxX, maxY: maxY + 4 };

    container.innerHTML =
      '<div class="mindmap-wrap" id="mm-wrap">' +
        '<div class="mindmap-toolbar">' +
          '<button type="button" class="btn sm" id="mm-zoom-in" title="放大">+</button>' +
          '<button type="button" class="btn sm" id="mm-zoom-out" title="缩小">−</button>' +
          '<button type="button" class="btn sm" id="mm-fit" title="适应屏幕">适应屏幕</button>' +
          '<button type="button" class="btn sm" id="mm-reset" title="重置视图">重置</button>' +
          '<button type="button" class="btn sm" id="mm-expand-all">全部展开</button>' +
          '<button type="button" class="btn sm" id="mm-collapse-l2">折叠至二级</button>' +
        "</div>" +
        '<svg class="mindmap-svg" id="mm-svg">' +
          '<g id="mm-viewport" transform="translate(' + mmTx + "," + mmTy + ") scale(" + mmScale + ')">' +
            edgePaths + nodeEls +
          "</g>" +
        "</svg>" +
      "</div>" +
      '<p class="t4s-mm-hint">拖拽空白处平移 · 滚轮缩放 · 点击节点旁 + / − 折叠或展开分支 · 点击带图标的节点直接打开网站。</p>';

    const wrap = document.getElementById("mm-wrap");
    const vp = document.getElementById("mm-viewport");
    const updateVp = () => { if (vp) vp.setAttribute("transform", "translate(" + mmTx + "," + mmTy + ") scale(" + mmScale + ")"); };
    const fit = () => {
      if (!wrap || !mmBounds) return;
      const W = wrap.clientWidth, H = wrap.clientHeight;
      if (!W || !H) return;
      const pad = 20;
      const bw = Math.max(1, mmBounds.maxX - mmBounds.minX);
      const bh = Math.max(1, mmBounds.maxY - mmBounds.minY);
      const s = Math.min((W - pad * 2) / bw, (H - pad * 2) / bh);
      mmScale = Math.min(1.25, Math.max(0.2, s));
      // If fitting makes text unreadably small, fit width and align to top instead.
      if (mmScale < 0.45 && bh * 0.45 > H) {
        mmScale = Math.min(1, Math.max(0.45, (W - pad * 2) / bw));
        mmTx = pad - mmBounds.minX * mmScale;
        mmTy = pad - mmBounds.minY * mmScale;
      } else {
        mmTx = (W - bw * mmScale) / 2 - mmBounds.minX * mmScale;
        mmTy = (H - bh * mmScale) / 2 - mmBounds.minY * mmScale;
      }
      updateVp();
    };
    if (!mmFitted) { fit(); mmFitted = true; }

    wrap.addEventListener("pointerdown", (e) => {
      if (e.target.closest("a") || e.target.closest("button") || e.target.closest("[data-mm-toggle]")) return;
      dragging = true;
      dragStart = { x: e.clientX, y: e.clientY, tx: mmTx, ty: mmTy };
      try { wrap.setPointerCapture(e.pointerId); } catch (_) {}
    });
    wrap.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      mmTx = dragStart.tx + (e.clientX - dragStart.x);
      mmTy = dragStart.ty + (e.clientY - dragStart.y);
      updateVp();
    });
    const endDrag = () => { dragging = false; };
    wrap.addEventListener("pointerup", endDrag);
    wrap.addEventListener("pointercancel", endDrag);

    wrap.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = wrap.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const next = Math.min(2.5, Math.max(0.15, mmScale * factor));
      const k = next / mmScale;
      mmTx = px - (px - mmTx) * k;
      mmTy = py - (py - mmTy) * k;
      mmScale = next;
      updateVp();
    }, { passive: false });

    const zoomAt = (factor) => {
      const W = wrap.clientWidth / 2, H = wrap.clientHeight / 2;
      const next = Math.min(2.5, Math.max(0.15, mmScale * factor));
      const k = next / mmScale;
      mmTx = W - (W - mmTx) * k;
      mmTy = H - (H - mmTy) * k;
      mmScale = next;
      updateVp();
    };
    document.getElementById("mm-zoom-in").addEventListener("click", () => zoomAt(1.2));
    document.getElementById("mm-zoom-out").addEventListener("click", () => zoomAt(1 / 1.2));
    document.getElementById("mm-fit").addEventListener("click", fit);
    document.getElementById("mm-reset").addEventListener("click", fit);
    document.getElementById("mm-expand-all").addEventListener("click", () => { collapsedIds.clear(); renderAll(); });
    document.getElementById("mm-collapse-l2").addEventListener("click", () => {
      collapsedIds.clear();
      (tree.children || []).forEach((c) => collapsedIds.add(c.id));
      renderAll();
    });

    container.querySelectorAll("[data-mm-toggle]").forEach((g) => {
      g.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = g.dataset.mmToggle;
        if (collapsedIds.has(id)) collapsedIds.delete(id); else collapsedIds.add(id);
        renderAll();
      });
    });
    bindFavicons(container);
    if (!mmPan.bound) {
      mmPan.bound = true;
      window.addEventListener("resize", () => { if (currentView === "mindmap" && document.getElementById("mm-wrap") && !document.getElementById("ws-tools").hidden) { /* keep user transform */ } });
    }
  }

  /* ---------- Render Outline Tree View ---------- */
  function renderOutlineView(viewRoot, container) {
    const cats = visibleCats(viewRoot);
    if (!cats.length) {
      container.innerHTML = '<p class="t4s-empty">当前搜索或分类下暂无工具条目。</p>';
      return;
    }

    function renderBranch(n, depth) {
      const kids = hasKids(n);
      const isCollapsed = collapsedIds.has(n.id);
      const icon = kids && depth === 0 ? "" : iconHtml(n, "t4s-ico--md");
      const labelText = kids ? highlight(n.title) : highlight(displayTitle(n));
      const label = n.url
        ? '<a href="' + esc(n.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(n.url) + '">' + labelText + "</a>"
        : (kids ? '<strong' + (depth === 0 ? ' class="outline-cat"' : "") + ">" + labelText + "</strong>" : "<span>" + labelText + "</span>");
      const host = hostnameOf(n.url);
      const dom = host ? '<span class="t4s-domain">' + esc(host) + "</span>" : "";
      const oDesc = n.desc ? '<span class="t4s-outline-desc">' + highlight(n.desc) + "</span>" : "";
      return (
        '<li class="outline-node">' +
          '<div class="outline-row">' +
            (kids ? '<button type="button" class="outline-toggle" data-ol-toggle="' + esc(n.id) + '">' + (isCollapsed ? "+" : "−") + "</button>" : '<span style="display:inline-block;width:20px;text-align:center;color:var(--muted);">·</span>') +
            icon + label + dom + oDesc +
            '<button type="button" class="wb-mini-btn" data-edit="' + esc(n.id) + '" title="编辑">✎</button>' +
            '<button type="button" class="wb-mini-btn" data-del="' + esc(n.id) + '" title="删除">×</button>' +
          "</div>" +
          (kids && !isCollapsed ? "<ul>" + n.children.map((c) => renderBranch(c, depth + 1)).join("") + "</ul>" : "") +
        "</li>"
      );
    }

    container.innerHTML = '<ul class="outline-tree">' + cats.map((c) => renderBranch(c, 0)).join("") + "</ul>";
    container.querySelectorAll("[data-ol-toggle]").forEach((b) => {
      b.addEventListener("click", () => {
        const id = b.dataset.olToggle;
        if (collapsedIds.has(id)) collapsedIds.delete(id); else collapsedIds.add(id);
        renderAll();
      });
    });
    bindCommon(container);
  }

  function openAddUnder(id) {
    const addPanel = document.getElementById("wb-add-panel");
    const importPanel = document.getElementById("wb-import-panel");
    if (!addPanel) return;
    addPanel.hidden = false;
    if (importPanel) importPanel.hidden = true;
    refreshParentSelect();
    const sel = document.getElementById("wb-add-parent");
    if (sel && id) sel.value = id;
    const t = document.getElementById("wb-add-title");
    if (t) t.focus();
    addPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  /* ---------- Main Render ---------- */
  function renderCategoryPills() {
    const el = document.getElementById("wb-cat-pills");
    if (!el || !tree) return;
    const allStats = countStats(tree);
    let html = '<button type="button" class="pill-btn ' + (activeCategory === "ALL" ? "is-active" : "") + '" data-cat="ALL">全部 <span class="cnt">' + allStats.links + "</span></button>";
    for (const c of tree.children || []) {
      const st = countStats(c);
      html += '<button type="button" class="pill-btn ' + (activeCategory === c.id ? "is-active" : "") + '" data-cat="' + esc(c.id) + '" title="' + esc(c.title) + "：" + st.links + ' 个网址">' + esc(c.title) + ' <span class="cnt">' + st.links + "</span></button>";
    }
    el.innerHTML = html;
    el.querySelectorAll(".pill-btn").forEach((b) => {
      b.addEventListener("click", () => {
        activeCategory = b.dataset.cat;
        renderAll();
      });
    });
  }

  function refreshParentSelect() {
    const sel = document.getElementById("wb-add-parent");
    if (!sel || !tree) return;
    const list = [];
    collectAllNodes(tree, list, "");
    sel.innerHTML = list.filter((n) => n.level <= 4).map((n) =>
      '<option value="' + esc(n.id) + '">' + esc(n.path) + '</option>'
    ).join("");
  }

  function renderAll() {
    if (!tree) return;
    renderCategoryPills();
    refreshParentSelect();

    const stats = countStats(tree);
    const metaEl = document.getElementById("wb-stats");
    if (metaEl) metaEl.textContent = "共 " + (tree.children || []).length + " 个一级分类 · " + stats.nodes + " 个节点 · " + stats.links + " 个可点击网址";

    const viewRoot = searchQuery ? (filterNode(tree, searchQuery.toLowerCase()) || { id: "root", title: tree.title, level: 1, children: [] }) : tree;
    const mount = document.getElementById("wb-mount");
    if (!mount) return;

    if (currentView === "tile") renderTileView(viewRoot, mount);
    else if (currentView === "directory") renderDirectoryView(viewRoot, mount);
    else if (currentView === "mindmap") renderMindMapView(viewRoot, mount);
    else renderOutlineView(viewRoot, mount);
    if (searchQuery) {
      const shown = mount.querySelectorAll(".t4s-card, .t4s-dchip, .outline-node").length;
      if (metaEl) metaEl.textContent = "搜索「" + searchQuery + "」· 匹配 " + shown + " 项";
    }
  }

  function downloadFile(name, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function initWorkbench() {
    const mount = document.getElementById("wb-mount");
    if (!mount) return;
    try {
      const res = await fetch("data/tools4science.json", { cache: "no-cache" });
      const data = await res.json();
      defaultTree = data.root;
    } catch (err) {
      mount.innerHTML = '<p class="note">工具数据加载失败：' + esc(err.message) + '</p>';
      return;
    }

    const storedTree = loadStoredTree();
    if (storedTree) {
      tree = applyCatalogUpgrade(storedTree);
    } else {
      tree = clone(defaultTree);
      try { localStorage.setItem(CATALOG_REV_KEY, CATALOG_REV); } catch (_) {}
    }
    // Start mindmap with level-3 branches collapsed so initial view is super readable
    (tree.children || []).forEach((c) => {
      (c.children || []).forEach((sc) => { if ((sc.children || []).length > 4) collapsedIds.add(sc.id); });
    });

    try {
      const savedView = localStorage.getItem(VIEW_KEY);
      if (["tile", "directory", "mindmap", "outline"].includes(savedView)) currentView = savedView;
    } catch (_) {}
    const syncViewButtons = () => {
      document.querySelectorAll("[data-wb-view]").forEach((b) => {
        const on = b.dataset.wbView === currentView;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
    };
    syncViewButtons();
    document.querySelectorAll("[data-wb-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentView = btn.dataset.wbView;
        try { localStorage.setItem(VIEW_KEY, currentView); } catch (_) {}
        syncViewButtons();
        renderAll();
      });
    });

    // "/" focuses the tool search; Esc clears it.
    document.addEventListener("keydown", (e) => {
      const panel = document.getElementById("ws-tools");
      if (!panel || panel.hidden) return;
      const t = e.target;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const se = document.getElementById("wb-search");
        if (se) { e.preventDefault(); se.focus(); se.select(); }
      } else if (e.key === "Escape" && t && t.id === "wb-search" && t.value) {
        t.value = "";
        searchQuery = "";
        renderAll();
      }
    });

    const ioMenu = document.getElementById("wb-io-menu");
    if (ioMenu) {
      ioMenu.addEventListener("click", (e) => {
        if (e.target.closest(".t4s-menu__panel button")) ioMenu.open = false;
      });
      document.addEventListener("click", (e) => {
        if (ioMenu.open && !ioMenu.contains(e.target)) ioMenu.open = false;
      });
    }

    const searchEl = document.getElementById("wb-search");
    if (searchEl) {
      searchEl.addEventListener("input", () => {
        searchQuery = searchEl.value.trim();
        renderAll();
      });
    }

    const addPanel = document.getElementById("wb-add-panel");
    const importPanel = document.getElementById("wb-import-panel");
    document.getElementById("wb-toggle-add").addEventListener("click", () => {
      addPanel.hidden = !addPanel.hidden;
      if (importPanel) importPanel.hidden = true;
    });
    document.getElementById("wb-toggle-import").addEventListener("click", () => {
      importPanel.hidden = !importPanel.hidden;
      if (addPanel) addPanel.hidden = true;
    });

    document.getElementById("wb-add-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const parentId = document.getElementById("wb-add-parent").value;
      const title = document.getElementById("wb-add-title").value.trim();
      const url = document.getElementById("wb-add-url").value.trim();
      if (!title) return;
      const found = findNodeAndParent(tree, parentId, null);
      if (!found) return;
      const newNode = {
        id: genId(),
        title,
        level: Math.min(6, (found.node.level || 1) + 1),
        url,
        children: [],
      };
      found.node.children = found.node.children || [];
      found.node.children.push(newNode);
      collapsedIds.delete(found.node.id);
      saveTree();
      document.getElementById("wb-add-title").value = "";
      document.getElementById("wb-add-url").value = "";
      addPanel.hidden = true;
      renderAll();
    });

    document.getElementById("wb-exp-md").addEventListener("click", () => {
      downloadFile("Tools4Science.md", treeToMarkdown(tree), "text/markdown;charset=utf-8");
    });
    document.getElementById("wb-exp-json").addEventListener("click", () => {
      downloadFile("tools4science.json", JSON.stringify({ root: tree }, null, 2) + "\n", "application/json;charset=utf-8");
    });

    const mdFile = document.getElementById("wb-import-file");
    const mdText = document.getElementById("wb-import-text");
    if (mdFile) {
      mdFile.addEventListener("change", () => {
        const f = mdFile.files && mdFile.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => { if (mdText) mdText.value = String(reader.result || ""); };
        reader.readAsText(f, "utf-8");
      });
    }
    document.getElementById("wb-import-apply").addEventListener("click", () => {
      const txt = mdText ? mdText.value.trim() : "";
      if (!txt) return alert("请粘贴 Markdown 内容或选择 .md 文件。");
      const parsed = markdownToTree(txt);
      if (!parsed.children.length) return alert("未解析到任何二级分类（##），请检查 Markdown 标题层级。");
      tree = parsed;
      activeCategory = "ALL";
      collapsedIds.clear();
      saveTree();
      importPanel.hidden = true;
      renderAll();
    });

    document.getElementById("wb-reset-default").addEventListener("click", () => {
      if (!confirm("确定清除本地修改，恢复为网站默认的 Tools4Science 工具树吗？")) return;
      try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(CATALOG_DELETED_KEY); } catch (_) {}
      tree = clone(defaultTree);
      activeCategory = "ALL";
      collapsedIds.clear();
      renderAll();
    });

    renderAll();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initWorkbench);
  } else {
    initWorkbench();
  }
})();
