/* 会员与合作：由 data/membership-config.json 驱动 */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const form = $("mem-form");
  if (!form) return;

  let cfg = { channels: {}, contact: {}, pricing: {} };
  const str = (v) => typeof v === "string" ? v.trim() : "";
  const obj = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};

  function safeUrl(v) {
    const s = str(v);
    if (!s) return "";
    try {
      const u = new URL(s);
      return (u.protocol === "https:" || u.protocol === "http:") ? u.href : "";
    } catch (_) { return ""; }
  }
  function validEmail(v) {
    const s = str(v);
    return /^[^\s@<>?&#,;:]+@[^\s@<>?&#,;:]+\.[^\s@<>?&#,;:]+$/.test(s) ? s : "";
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function price(k) {
    if (str(cfg.pricing[k])) return str(cfg.pricing[k]);
    const n = document.querySelector('[data-price="' + k + '"]');
    return n ? n.textContent : "";
  }
  function selected(name) {
    const n = form.querySelector('input[name="' + name + '"]:checked');
    return n ? n.value : "";
  }
  const features = Array.from(form.querySelectorAll('input[name="mem-feature"]'));

  function content() {
    const role = selected("mem-role");
    const plan = selected("mem-plan") || "pro";
    const plans = {
      pro: ["个人 Pro 情报与效率版（年订）", price("proYearly")],
      student: ["个人 Pro 情报与效率版（在读硕博）", price("proStudent")],
      monthly: ["个人 Pro 情报与效率版（月订）", price("proMonthly")],
      team: ["课题组授权 & 政企定制", price("teamYearly") + " 或协商横向合作"]
    };
    const fs = features.filter(f => f.checked).map(f => f.value);
    const note = $("mem-note").value.trim();
    return [
      "【赵鹏飞科研科普 · " + (plan === "team" ? "课题组与机构合作意向单" : "订阅与需求意向单") + "】",
      "身份：" + (role || "未选择"),
      "意向方案：" + plans[plan][0],
      "参考价格：" + plans[plan][1],
      "希望使用的功能：" + (fs.length ? "" : "未选择"),
      ...fs.map((f, i) => (i + 1) + ". " + f),
      "补充说明：" + (note || "无"),
      "来源：https://pfzhao1991.github.io/membership.html",
      "（此意向单仅用于沟通需求，不构成付款或订阅。）"
    ].join("\n");
  }

  function update() {
    const count = features.filter(f => f.checked).length;
    $("mem-feature-count").textContent = "已选 " + count + " / 3";
    features.forEach(f => { f.disabled = count >= 3 && !f.checked; });
    $("mem-limit").textContent = count >= 3 ? "最多选择 3 项；如需更换，请先取消已选项。" : "";
    const text = content();
    $("mem-output").value = text;
    const email = validEmail(cfg.contact.email);
    const mail = $("mem-email");
    mail.hidden = !email;
    if (email) {
      mail.href = "mailto:" + email + "?subject=" + encodeURIComponent("科研平台订阅与合作意向") + "&body=" + encodeURIComponent(text);
    } else {
      mail.removeAttribute("href");
    }
    $("mem-github").href = "https://github.com/pfzhao1991/pfzhao1991.github.io/issues/new?title=" +
      encodeURIComponent("科研平台订阅与合作意向") + "&body=" + encodeURIComponent(text);
    $("mem-feedback").textContent = "";
  }

  function valid() {
    if (!selected("mem-role")) {
      $("mem-feedback").textContent = "请先选择您的身份。";
      form.querySelector('input[name="mem-role"]').focus();
      return false;
    }
    if (!features.some(f => f.checked)) {
      $("mem-feedback").textContent = "请至少选择 1 项希望使用的功能。";
      features[0].focus();
      return false;
    }
    return true;
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    const out = $("mem-output");
    const prev = document.activeElement;
    out.focus({preventScroll:true});
    out.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (_) {}
    if (ok && prev && prev.focus) prev.focus({preventScroll:true});
    return ok;
  }

  function renderConfig() {
    document.querySelectorAll("[data-price]").forEach(n => {
      const v = str(cfg.pricing[n.dataset.price]);
      if (v) n.textContent = v;
    });
    if (str(cfg.contact.institutionNote)) $("mem-institution").textContent = str(cfg.contact.institutionNote);

    const box = $("mem-channels");
    box.replaceChildren();
    let active = 0;
    ["xiaobot", "zsxq", "afdian", "customUrl"].forEach(key => {
      const c = obj(cfg.channels[key]);
      const url = safeUrl(c.url);
      if (!url) return;
      active++;
      const a = el("a", "mem-channel");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      const head = el("span", "mem-channel__head");
      head.appendChild(el("strong", "", str(c.label) || "订阅入口"));
      if (str(c.badge)) head.appendChild(el("span", "mem-tag", str(c.badge)));
      a.appendChild(head);
      if (str(c.note)) a.appendChild(el("span", "mem-channel__note", str(c.note)));
      a.appendChild(el("span", "mem-channel__go", "前往外部平台 ↗"));
      box.appendChild(a);
    });
    box.hidden = active === 0;
    if (active) {
      $("mem-status").textContent = "订阅渠道已开放";
      $("mem-status-note").textContent = "您可以通过外部平台订阅，也可以填写下方意向单，沟通课题组或机构合作需求。";
      $("inquiry-title").textContent = "订阅入口 / 需求与课题组合作意向生成";
      $("mem-faq-purchase").textContent = "您可以通过本页列出的外部订阅平台开通相应服务，具体权益与价格以外部平台说明为准。生成或复制意向单不会产生费用。";
      document.querySelector('[data-intent="pro"]').textContent = "查看订阅与登记意向 →";
    }

    const contact = $("mem-contact");
    contact.replaceChildren();
    const email = validEmail(cfg.contact.email);
    const wechat = str(cfg.contact.wechatId);
    if (email) {
      const p = el("p", "");
      p.appendChild(document.createTextNode("联系邮箱："));
      const a = el("a", "", email);
      a.href = "mailto:" + email;
      p.appendChild(a);
      contact.appendChild(p);
    }
    if (wechat) contact.appendChild(el("p", "", "联系微信：" + wechat));
    if (!email && !wechat) {
      const p = el("p", "");
      p.appendChild(document.createTextNode("暂未在本页公布直接联系方式。您也可以通过 "));
      const a = el("a", "", "北京建筑大学学者主页");
      a.href = "https://faculty.bucea.edu.cn/zhaopengfei/zh_CN/index.htm";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      p.appendChild(a);
      p.appendChild(document.createTextNode(" 了解维护者信息。"));
      contact.appendChild(p);
    }
    update();
  }

  form.addEventListener("change", (e) => {
    if (e.target.name === "mem-role" && e.target.value === "硕博研究生" && selected("mem-plan") === "pro") {
      form.querySelector('input[name="mem-plan"][value="student"]').checked = true;
    }
    update();
  });
  form.addEventListener("input", update);
  form.addEventListener("submit", e => e.preventDefault());

  document.querySelectorAll("[data-intent]").forEach(a => {
    a.addEventListener("click", () => {
      let plan = a.dataset.intent;
      if (plan === "pro" && selected("mem-role") === "硕博研究生") plan = "student";
      form.querySelector('input[name="mem-plan"][value="' + plan + '"]').checked = true;
      if (plan === "team") {
        const teamFeature = features.find(f => f.value === "课题组专属部署与定制");
        if (teamFeature && !teamFeature.checked && features.filter(f => f.checked).length < 3) teamFeature.checked = true;
      }
      update();
    });
  });

  $("mem-copy").addEventListener("click", async () => {
    if (!valid()) return;
    update();
    const ok = await copyText($("mem-output").value);
    $("mem-feedback").textContent = ok ? "意向单已复制，可粘贴到微信或邮件中发送。" : "自动复制未成功，已选中意向单文字，请手动复制。";
  });
  $("mem-email").addEventListener("click", e => { if (!valid()) e.preventDefault(); });
  $("mem-github").addEventListener("click", e => { if (!valid()) e.preventDefault(); });

  renderConfig();
  fetch("data/membership-config.json", {cache:"no-store"})
    .then(r => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(data => {
      data = obj(data);
      cfg = {channels:obj(data.channels), contact:obj(data.contact), pricing:obj(data.pricing)};
      renderConfig();
    })
    .catch(() => {
      $("mem-status-note").textContent = "订阅配置暂时无法读取。您仍可以生成并复制意向单，或稍后刷新页面重试。";
    })
    .finally(() => {
      document.body.dataset.membershipReady = "true";
    });
})();
