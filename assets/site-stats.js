/* 全站访问统计：按页面浏览计数，日期统一使用 UTC+8。 */
(function () {
  "use strict";
  if (window.__pfzSiteStatsLoaded) return;
  window.__pfzSiteStatsLoaded = true;

  const API = "https://abacus.jasoncameron.dev";
  const PRODUCTION = location.hostname === "pfzhao1991.github.io";
  const NAMESPACE = PRODUCTION ? "pfzhao1991-github-io-v1" : "pfzhao-test-probe-local-preview";
  const STATS_START_DATE = "2027-01-02";
  const CACHE_KEY = "pfz_site_stats_day_cache_v1";
  const RATE_KEY = "pfz_site_stats_rate_v1";
  const DAY_MS = 86400000;
  const PANEL = document.getElementById("site-stats");

  function storageGet(area, key) {
    try { return JSON.parse(window[area].getItem(key) || "null"); } catch (_) { return null; }
  }
  function storageSet(area, key, value) {
    try { window[area].setItem(key, JSON.stringify(value)); } catch (_) {}
  }
  function valid(n) {
    return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  }
  function dateInSingapore(now) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit"
      }).formatToParts(new Date(now));
      const get = type => parts.find(p => p.type === type).value;
      return get("year") + "-" + get("month") + "-" + get("day");
    } catch (_) {
      return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
    }
  }
  function dayStart(day) {
    return Date.parse(day + "T00:00:00+08:00");
  }
  function previousDay(day, offset) {
    return new Date(dayStart(day) - offset * DAY_MS + 8 * 3600000).toISOString().slice(0, 10);
  }
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  // Abacus allows 30 requests per IP, replenishing 3 per second.
  // Share a conservative budget across tabs and page navigations.
  let memoryBucket = { tokens: 18, at: Date.now() };
  function takeToken(force) {
    const now = Date.now();
    const saved = storageGet("localStorage", RATE_KEY);
    let bucket = saved && typeof saved.tokens === "number" && typeof saved.at === "number"
      ? saved : memoryBucket;
    const elapsed = Math.max(0, now - bucket.at);
    bucket = { tokens: Math.min(18, bucket.tokens + elapsed * 2.5 / 1000), at: now };
    let allowed = bucket.tokens >= 1;
    if (allowed || force) {
      bucket.tokens -= 1;
      allowed = true;
    }
    memoryBucket = bucket;
    storageSet("localStorage", RATE_KEY, bucket);
    return allowed;
  }
  async function waitForBudget() {
    while (!takeToken(false)) await sleep(200);
  }

  async function request(action, key, attempt) {
    attempt = attempt || 0;
    // Send the current visit immediately so quick navigation does not lose it.
    if (attempt === 0 && initialRequests < 2) {
      initialRequests++;
      takeToken(true);
    } else {
      await waitForBudget();
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
      const response = await fetch(API + "/" + action + "/" + NAMESPACE + "/" + encodeURIComponent(key), {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        keepalive: action === "hit",
        signal: controller ? controller.signal : undefined
      });
      if (action === "get" && response.status === 404) return 0;
      if (action === "get" && response.status === 429 && attempt < 2) {
        clearTimeout(timer);
        await sleep(1500 * (attempt + 1));
        return request(action, key, attempt + 1);
      }
      if (!response.ok) return null;
      const data = await response.json();
      return data && valid(data.value) ? data.value : null;
    } catch (_) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  let initialRequests = 0;

  function readCache() {
    const data = storageGet("localStorage", CACHE_KEY);
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  }
  function saveCache(day, value, today) {
    // Just after midnight, let in-flight requests from the previous day settle.
    if (Date.now() < dayStart(day) + DAY_MS + 15000) return;
    const cache = readCache();
    const oldest = previousDay(today, 29);
    Object.keys(cache).forEach(k => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || k < oldest || k < STATS_START_DATE) delete cache[k];
    });
    cache[day] = value;
    storageSet("localStorage", CACHE_KEY, cache);
  }

  function render(values) {
    if (!PANEL) return;
    Object.keys(values).forEach(name => {
      const el = PANEL.querySelector('[data-site-stat="' + name + '"]');
      if (!el) return;
      const n = values[name];
      el.textContent = valid(n) ? n.toLocaleString("en-US") : "—";
    });
  }
  function setStatus(status) {
    if (!PANEL) return;
    PANEL.dataset.state = status;
    PANEL.setAttribute("aria-busy", status === "loading" ? "true" : "false");
    const note = PANEL.querySelector("[data-site-stats-note]");
    if (note) {
      const base = "全站实时统计（UTC+8 · 自 2027-01-02 起计）· 由第三方计数服务 abacus.jasoncameron.dev 提供，仅供粗略参考";
      note.textContent = status === "unavailable" ? base + " · 部分统计暂时无法加载" : base;
    }
  }

  async function collect(countVisit) {
    const today = dateInSingapore(Date.now());
    renderedDay = today;
    setStatus("loading");

    const action = countVisit ? "hit" : "get";
    const current = await Promise.all([
      request(action, "total"),
      today >= STATS_START_DATE ? request(action, "d-" + today) : Promise.resolve(0)
    ]);
    let total = current[0];
    const todayCount = current[1];
    if (!PANEL) return;

    render({ today: todayCount, total: total });

    const days = [];
    for (let i = 1; i < 30; i++) {
      const day = previousDay(today, i);
      if (day >= STATS_START_DATE) days.push(day);
    }
    const values = new Map();
    const cache = readCache();
    const missing = [];
    days.forEach(day => {
      if (Object.prototype.hasOwnProperty.call(cache, day) && valid(cache[day])) values.set(day, cache[day]);
      else missing.push(day);
    });

    // Recent days are first, so the weekly figure can be displayed sooner.
    let active = 0;
    const stopped = total === null && todayCount === null;

    async function fetchSome(limitDays) {
      const queue = missing.filter(day => limitDays.indexOf(day) !== -1 && !values.has(day));
      let cursor = 0;
      async function worker() {
        while (cursor < queue.length) {
          const day = queue[cursor++];
          if (stopped) { values.set(day, null); continue; }
          active++;
          try {
            const value = await request("get", "d-" + day);
            values.set(day, value);
            if (valid(value)) saveCache(day, value, today);
          } finally {
            active--;
          }
        }
      }
      const count = Math.min(4 - active, queue.length);
      await Promise.all(Array.from({ length: Math.max(0, count) }, worker));
    }

    function sum(windowDays) {
      if (!valid(todayCount)) return null;
      let result = todayCount;
      for (const day of windowDays) {
        const value = values.get(day);
        if (!valid(value)) return null;
        result += value;
      }
      return result;
    }

    const weekDays = days.slice(0, 6);
    await fetchSome(weekDays);
    let week = sum(weekDays);
    render({ week: week });
    await fetchSome(days.slice(6));
    let month = sum(days);

    // Concurrent visits or cached counters can differ slightly between requests.
    // Read the current totals once more only if the displayed periods disagree.
    function inconsistent() {
      return (valid(week) && valid(todayCount) && week < todayCount) ||
        (valid(month) && valid(week) && month < week) ||
        (valid(total) && valid(month) && total < month) ||
        (valid(total) && valid(todayCount) && total < todayCount) ||
        (valid(total) && valid(week) && total < week);
    }
    let finalToday = todayCount;
    if (inconsistent()) {
      const freshTotal = await request("get", "total");
      if (valid(freshTotal)) total = freshTotal;
      // Do not manufacture counts. Hide any aggregate that remains inconsistent.
      if (valid(total)) {
        if (valid(month) && total < month) month = null;
        if (valid(week) && total < week) week = null;
        if (valid(finalToday) && total < finalToday) finalToday = null;
      }
    }

    const result = { today: finalToday, week: week, month: month, total: total };
    render(result);
    setStatus(Object.values(result).every(valid) ? "ready" : "unavailable");
  }

  let renderedDay = "";
  let busy = false;

  async function run(countVisit) {
    busy = true;
    try {
      await collect(countVisit);
    } catch (_) {
      render({ today: null, week: null, month: null, total: null });
      setStatus("unavailable");
    } finally {
      busy = false;
    }
  }

  if (!/^https?:$/.test(location.protocol)) return;

  const ua = navigator.userAgent || "";
  const isBot = /HeadlessChrome|PhantomJS|Googlebot|Bingbot|Baiduspider|YandexBot|DuckDuckBot|Bytespider|Sogou|360Spider|Applebot|Slurp|facebookexternalhit|Twitterbot|LinkedInBot|Lighthouse|Chrome-Lighthouse|crawler|spider/i.test(ua)
    || /\bbot\b/i.test(ua);

  // Suppress only accidental repeated reloads of the same page within 3 seconds.
  // Navigating to a different page always counts as a new visit.
  let duplicate = false;
  try {
    const key = "pfz_site_stats_last_view_v1";
    const now = Date.now();
    const last = storageGet("sessionStorage", key);
    const nav = performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
    if (last && nav && nav.type === "reload" && last.path === location.pathname &&
        now >= last.at && now - last.at < 3000) {
      duplicate = true;
    }
    if (!duplicate && !isBot) storageSet("sessionStorage", key, { path: location.pathname, at: now });
  } catch (_) {}

  const countVisit = !isBot && !duplicate;

  function startCounting() {
    if (countVisit || PANEL) run(countVisit);
  }
  if (document.prerendering) {
    document.addEventListener("prerenderingchange", startCounting, { once: true });
  } else {
    startCounting();
  }

  if (PANEL) {
    const refreshIfNewDay = () => {
      if (!busy && document.visibilityState === "visible" && renderedDay &&
          renderedDay !== dateInSingapore(Date.now())) {
        initialRequests = 0;
        run(false);
      }
    };
    document.addEventListener("visibilitychange", refreshIfNewDay);
    window.addEventListener("pageshow", event => {
      if (event.persisted) refreshIfNewDay();
    });
    setInterval(refreshIfNewDay, 60000);
  }
})();
