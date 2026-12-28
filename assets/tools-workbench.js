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
    const hit = (node.title || "").toLowerCase().includes(q) || (node.url || "").toLowerCase().includes(q);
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
    saveTree();
    renderAll();
  }

  /* ---------- Render Tile View ---------- */
  function renderLeafChips(node) {
    const chips = [];
    function collect(n) {
      if (!n.children || !n.children.length) {
        chips.push(n);
      } else {
        if (n.url) chips.push(n);
        for (const c of n.children) collect(c);
      }
    }
    for (const c of node.children || []) collect(c);
    if (!chips.length && node.url) chips.push(node);

    return chips.map((c) => {
      const inner = c.url
        ? '<a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(c.title) + '</a>'
        : '<span>' + esc(c.title) + '</span>';
      return (
        '<span class="wb-chip ' + (c.url ? "" : "is-note") + '">' +
          inner +
          '<button type="button" class="wb-mini-btn" data-edit="' + esc(c.id) + '" title="编辑">✎</button>' +
          '<button type="button" class="wb-mini-btn" data-del="' + esc(c.id) + '" title="删除">×</button>' +
        '</span>'
      );
    }).join("");
  }

  function renderTileView(viewRoot, container) {
    const cats = (viewRoot.children || []).filter((c) => activeCategory === "ALL" || c.id === activeCategory);
    if (!cats.length) {
      container.innerHTML = '<p class="note">当前搜索或分类下暂无工具条目。</p>';
      return;
    }

    container.innerHTML = cats.map((cat) => {
      const directLeaves = [];
      const subGroups = [];
      for (const ch of cat.children || []) {
        if (ch.children && ch.children.length) subGroups.push(ch);
        else directLeaves.push(ch);
      }

      const subCardsHtml = subGroups.map((sg) => {
        // Check if sg itself has sub-subgroups (like #### 国外 / #### 国产)
        const nestedGroups = (sg.children || []).filter((x) => x.children && x.children.length);
        const nestedLeaves = (sg.children || []).filter((x) => !x.children || !x.children.length);
        let body = "";
        if (nestedGroups.length) {
          if (nestedLeaves.length) {
            body += '<div class="wb-chips" style="margin-bottom:8px;">' + renderLeafChips({ children: nestedLeaves }) + '</div>';
          }
          body += nestedGroups.map((ng) =>
            '<div style="margin-top:8px;">' +
              '<div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:5px;display:flex;justify-content:space-between;">' +
                '<span>' + esc(ng.title) + '</span>' +
                '<span><button type="button" class="wb-mini-btn" data-edit="' + esc(ng.id) + '">✎</button><button type="button" class="wb-mini-btn" data-del="' + esc(ng.id) + '">×</button></span>' +
              '</div>' +
              '<div class="wb-chips">' + renderLeafChips(ng) + '</div>' +
            '</div>'
          ).join("");
        } else {
          body = '<div class="wb-chips">' + renderLeafChips(sg) + '</div>';
        }
        return (
          '<div class="wb-subcard">' +
            '<div class="wb-subcard__head">' +
              '<h3>' + (sg.url ? '<a href="' + esc(sg.url) + '" target="_blank" rel="noopener">' + esc(sg.title) + '</a>' : esc(sg.title)) + '</h3>' +
              '<span><button type="button" class="wb-mini-btn" data-edit="' + esc(sg.id) + '" title="编辑">✎</button><button type="button" class="wb-mini-btn" data-del="' + esc(sg.id) + '" title="删除">×</button></span>' +
            '</div>' +
            body +
          '</div>'
        );
      }).join("");

      const directHtml = directLeaves.length
        ? '<div class="wb-subcard"><div class="wb-subcard__head"><h3>常用入口</h3></div><div class="wb-chips">' + renderLeafChips({ children: directLeaves }) + '</div></div>'
        : "";

      return (
        '<section class="wb-tile-section">' +
          '<h2>' +
            '<span>' + esc(cat.title) + '</span>' +
            '<span><button type="button" class="btn sm" data-edit="' + esc(cat.id) + '">✎ 编辑分类</button> <button type="button" class="btn sm danger" data-del="' + esc(cat.id) + '">× 删除</button></span>' +
          '</h2>' +
          '<div class="wb-subgrid">' + subCardsHtml + directHtml + '</div>' +
        '</section>'
      );
    }).join("");

    container.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => editNode(b.dataset.edit)));
    container.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => deleteNode(b.dataset.del)));
  }

  /* ---------- Render Interactive Mind Map (SVG Horizontal Tree) ---------- */
  function renderMindMapView(viewRoot, container) {
    const mmRoot = activeCategory === "ALL"
      ? viewRoot
      : Object.assign({}, viewRoot, { children: (viewRoot.children || []).filter((c) => c.id === activeCategory) });

    // Compute layout coordinates
    const ROW_H = 34;
    const COL_GAP = 230;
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
      const boxW = Math.min(200, Math.max(84, (n.title || "").length * 11 + 26));
      nodes.push({ node: n, x, y, depth, w: boxW, hasKids: (n.children || []).length > 0, collapsed: collapsedIds.has(n.id) });
      for (const c of kids) {
        edges.push({ fromId: n.id, toId: c.id });
      }
      return y;
    }

    layout(mmRoot, 0);
    const byId = new Map(nodes.map((nd) => [nd.node.id, nd]));

    const edgePaths = edges.map((e) => {
      const a = byId.get(e.fromId);
      const b = byId.get(e.toId);
      if (!a || !b) return "";
      const x1 = a.x + a.w;
      const y1 = a.y;
      const x2 = b.x;
      const y2 = b.y;
      const mx = (x1 + x2) / 2;
      return '<path d="M' + x1 + ' ' + y1 + ' C' + mx + ' ' + y1 + ' ' + mx + ' ' + y2 + ' ' + x2 + ' ' + y2 + '" fill="none" stroke="var(--border-strong)" stroke-opacity="0.38" stroke-width="1.5"/>';
    }).join("");

    const nodeEls = nodes.map((nd) => {
      const n = nd.node;
      const fill = nd.depth === 0 ? "var(--accent)" : (nd.depth === 1 ? "var(--chip-bg)" : "var(--card)");
      const stroke = nd.depth === 0 ? "var(--accent)" : (n.url ? "var(--accent-teal)" : "var(--border)");
      const textFill = nd.depth === 0 ? "#ffffff" : (n.url ? "var(--accent-teal)" : "var(--ink)");
      const label = (n.title || "").length > 22 ? (n.title.slice(0, 21) + "…") : (n.title || "");
      const rect = '<rect x="' + nd.x + '" y="' + (nd.y - 13) + '" width="' + nd.w + '" height="26" rx="4" fill="' + fill + '" stroke="' + stroke + '" stroke-width="1.2"/>';
      const txt = '<text x="' + (nd.x + 10) + '" y="' + (nd.y + 4) + '" font-size="12" font-weight="' + (nd.depth <= 1 ? "700" : "500") + '" fill="' + textFill + '">' + esc(label) + '</text>';
      const wrapped = n.url
        ? '<a href="' + esc(n.url) + '" target="_blank" rel="noopener">' + rect + txt + '</a>'
        : (rect + txt);
      const toggle = nd.hasKids
        ? '<g data-mm-toggle="' + esc(n.id) + '" style="cursor:pointer;">' +
            '<circle cx="' + (nd.x + nd.w + 9) + '" cy="' + nd.y + '" r="8" fill="var(--bg)" stroke="var(--border-strong)" stroke-width="1.2"/>' +
            '<text x="' + (nd.x + nd.w + 9) + '" y="' + (nd.y + 4) + '" text-anchor="middle" font-size="11" font-weight="700" fill="var(--ink)">' + (nd.collapsed ? "+" : "−") + '</text>' +
          '</g>'
        : "";
      return '<g>' + wrapped + toggle + '</g>';
    }).join("");

    container.innerHTML =
      '<div class="mindmap-wrap" id="mm-wrap">' +
        '<div class="mindmap-toolbar">' +
          '<button type="button" class="btn sm" id="mm-zoom-in">+</button>' +
          '<button type="button" class="btn sm" id="mm-zoom-out">−</button>' +
          '<button type="button" class="btn sm" id="mm-reset">重置视图</button>' +
          '<button type="button" class="btn sm" id="mm-expand-all">全部展开</button>' +
          '<button type="button" class="btn sm" id="mm-collapse-l2">折叠至二级</button>' +
        '</div>' +
        '<svg class="mindmap-svg" id="mm-svg">' +
          '<g id="mm-viewport" transform="translate(' + mmTx + ',' + mmTy + ') scale(' + mmScale + ')">' +
            edgePaths + nodeEls +
          '</g>' +
        '</svg>' +
      '</div>' +
      '<p class="source-note">提示：拖拽空白区域可平移，滚轮或右上角按钮可缩放，点击节点右侧 + / − 可折叠或展开分支，点击青色文字节点直接打开网站。</p>';

    const wrap = document.getElementById("mm-wrap");
    const vp = document.getElementById("mm-viewport");
    const updateVp = () => { if (vp) vp.setAttribute("transform", "translate(" + mmTx + "," + mmTy + ") scale(" + mmScale + ")"); };

    wrap.addEventListener("mousedown", (e) => {
      if (e.target.closest("a") || e.target.closest("button") || e.target.closest("[data-mm-toggle]")) return;
      dragging = true;
      dragStart = { x: e.clientX, y: e.clientY, tx: mmTx, ty: mmTy };
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      mmTx = dragStart.tx + (e.clientX - dragStart.x);
      mmTy = dragStart.ty + (e.clientY - dragStart.y);
      updateVp();
    });
    window.addEventListener("mouseup", () => { dragging = false; });

    wrap.addEventListener("wheel", (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      mmScale = Math.min(2.2, Math.max(0.3, mmScale * factor));
      updateVp();
    }, { passive: false });

    document.getElementById("mm-zoom-in").addEventListener("click", () => { mmScale = Math.min(2.2, mmScale * 1.18); updateVp(); });
    document.getElementById("mm-zoom-out").addEventListener("click", () => { mmScale = Math.max(0.3, mmScale * 0.85); updateVp(); });
    document.getElementById("mm-reset").addEventListener("click", () => { mmScale = 0.9; mmTx = 40; mmTy = 40; updateVp(); });
    document.getElementById("mm-expand-all").addEventListener("click", () => { collapsedIds.clear(); renderAll(); });
    document.getElementById("mm-collapse-l2").addEventListener("click", () => {
      collapsedIds.clear();
      (tree.children || []).forEach((c) => {
        (c.children || []).forEach((sc) => { if ((sc.children || []).length) collapsedIds.add(sc.id); });
      });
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
  }

  /* ---------- Render Outline Tree View ---------- */
  function renderOutlineView(viewRoot, container) {
    const cats = (viewRoot.children || []).filter((c) => activeCategory === "ALL" || c.id === activeCategory);
    if (!cats.length) {
      container.innerHTML = '<p class="note">当前搜索或分类下暂无工具条目。</p>';
      return;
    }

    function renderBranch(n) {
      const hasKids = (n.children || []).length > 0;
      const isCollapsed = collapsedIds.has(n.id);
      const label = n.url
        ? '<a href="' + esc(n.url) + '" target="_blank" rel="noopener">' + esc(n.title) + '</a>'
        : '<strong>' + esc(n.title) + '</strong>';
      return (
        '<li class="outline-node">' +
          '<div class="outline-row">' +
            (hasKids ? '<button type="button" class="outline-toggle" data-ol-toggle="' + esc(n.id) + '">' + (isCollapsed ? "+" : "−") + '</button>' : '<span style="display:inline-block;width:20px;text-align:center;color:var(--muted);">·</span>') +
            label +
            '<button type="button" class="wb-mini-btn" data-edit="' + esc(n.id) + '" title="编辑">✎</button>' +
            '<button type="button" class="wb-mini-btn" data-del="' + esc(n.id) + '" title="删除">×</button>' +
          '</div>' +
          (hasKids && !isCollapsed ? '<ul>' + n.children.map(renderBranch).join("") + '</ul>' : "") +
        '</li>'
      );
    }

    container.innerHTML = '<ul class="outline-tree">' + cats.map(renderBranch).join("") + '</ul>';
    container.querySelectorAll("[data-ol-toggle]").forEach((b) => {
      b.addEventListener("click", () => {
        const id = b.dataset.olToggle;
        if (collapsedIds.has(id)) collapsedIds.delete(id); else collapsedIds.add(id);
        renderAll();
      });
    });
    container.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => editNode(b.dataset.edit)));
    container.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => deleteNode(b.dataset.del)));
  }

  /* ---------- Main Render ---------- */
  function renderCategoryPills() {
    const el = document.getElementById("wb-cat-pills");
    if (!el || !tree) return;
    const allStats = countStats(tree);
    let html = '<button type="button" class="pill-btn ' + (activeCategory === "ALL" ? "is-active" : "") + '" data-cat="ALL">全部 <span class="cnt">' + allStats.links + '</span></button>';
    for (const c of tree.children || []) {
      const st = countStats(c);
      html += '<button type="button" class="pill-btn ' + (activeCategory === c.id ? "is-active" : "") + '" data-cat="' + esc(c.id) + '">' + esc(c.title) + ' <span class="cnt">' + st.links + '</span></button>';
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
    else if (currentView === "mindmap") renderMindMapView(viewRoot, mount);
    else renderOutlineView(viewRoot, mount);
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

    tree = loadStoredTree() || clone(defaultTree);
    // Start mindmap with level-3 branches collapsed so initial view is super readable
    (tree.children || []).forEach((c) => {
      (c.children || []).forEach((sc) => { if ((sc.children || []).length > 4) collapsedIds.add(sc.id); });
    });

    document.querySelectorAll("[data-wb-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentView = btn.dataset.wbView;
        document.querySelectorAll("[data-wb-view]").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderAll();
      });
    });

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
      try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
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
