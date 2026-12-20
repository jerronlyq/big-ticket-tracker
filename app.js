(() => {
  "use strict";

  const CFG = window.TRACKER_CONFIG;
  const DAY_MS = 86400000;
  const AVG_MONTH_DAYS = 30.4375;

  const state = {
    items: [],
    status: "all",
    category: "all",
    query: "",
    view: "table",
    sortKey: "purchaseDate",
    sortDir: -1,
  };

  const $ = (sel) => document.querySelector(sel);

  // ---------------------------------------------------------------- formatting
  const moneyFmt = new Intl.NumberFormat(CFG.locale, {
    style: "currency", currency: CFG.currency, maximumFractionDigits: 0,
  });
  const moneyFmtCents = new Intl.NumberFormat(CFG.locale, {
    style: "currency", currency: CFG.currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  const money = (v) => (v == null || isNaN(v) ? "—" : (Math.abs(v % 1) > 0.001 ? moneyFmtCents : moneyFmt).format(v));
  const moneyShort = (v) => moneyFmt.format(Math.round(v));
  const pct = (v) => (v == null || isNaN(v) ? "—" : `${Math.round(v)}%`);
  const dateFmt = new Intl.DateTimeFormat(CFG.locale, { day: "numeric", month: "short", year: "numeric" });
  const fmtDate = (d) => (d ? dateFmt.format(d) : "—");

  function fmtDuration(days) {
    if (days == null || isNaN(days)) return "—";
    if (days < 60) return `${days} day${days === 1 ? "" : "s"}`;
    const months = Math.floor(days / AVG_MONTH_DAYS);
    const y = Math.floor(months / 12);
    const m = months % 12;
    if (!y) return `${m} mo`;
    return m ? `${y}y ${m}m` : `${y}y`;
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------------------------------------------------------------- parsing
  function parseCSV(text) {
    const rows = [];
    let row = [], field = "", inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function parseDate(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
    if (m) {
      let [a, b, y] = [+m[1], +m[2], +m[3]];
      if (y < 100) y += 2000;
      const [d, mo] = CFG.dateOrder === "MDY" ? [b, a] : [a, b];
      return new Date(y, mo - 1, d);
    }
    const t = Date.parse(s);
    if (isNaN(t)) return null;
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function parseMoney(raw) {
    const s = String(raw || "").replace(/[^0-9.\-]/g, "");
    if (!s) return null;
    const v = parseFloat(s);
    return isNaN(v) ? null : v;
  }

  // Map header names to fields, so columns can be reordered or added freely.
  // Order matters: specific matchers first, the generic "product" last.
  const FIELD_MATCHERS = [
    ["purchaseDate", (h) => /(date|bought).*(purchase|bought)|purchase.*date|^date$/.test(h)],
    ["soldDate", (h) => /date.*sold|sold.*date|sale date/.test(h)],
    ["purchasePrice", (h) => /price.*purchase|purchase.*price|price paid|^cost/.test(h)],
    ["soldPrice", (h) => /price.*sold|sold.*price|sale price|resale/.test(h)],
    ["category", (h) => /categor/.test(h)],
    ["image", (h) => /image|photo|picture|img/.test(h)],
    ["description", (h) => /description|detail|spec/.test(h)],
    ["notes", (h) => /note|remark|comment/.test(h)],
    ["product", (h) => /product|item|name/.test(h)],
  ];
  const POSITIONAL = ["purchaseDate", "category", "product", "purchasePrice", "soldDate", "soldPrice", "image"];

  function mapHeaders(headers) {
    const norm = headers.map((h) => h.trim().toLowerCase());
    const map = {};
    const used = new Set();
    for (const [field, test] of FIELD_MATCHERS) {
      const idx = norm.findIndex((h, i) => !used.has(i) && h && test(h));
      if (idx >= 0) { map[field] = idx; used.add(idx); }
    }
    // Fall back to the original A–G layout for anything not recognised.
    POSITIONAL.forEach((field, i) => {
      if (map[field] == null && i < headers.length && !used.has(i)) { map[field] = i; used.add(i); }
    });
    return map;
  }

  // Turn a Google Drive share link into a direct, embeddable thumbnail URL.
  function imageUrl(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    const m = s.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=|thumbnail\?id=)([\w-]{20,})/);
    if (m) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w800`;
    return /^https?:\/\//i.test(s) ? s : null;
  }

  function buildItems(rows) {
    if (!rows.length) return [];
    const map = mapHeaders(rows[0]);
    const get = (r, f) => (map[f] != null ? (r[map[f]] ?? "").trim() : "");
    const today = new Date(); today.setHours(0, 0, 0, 0);

    return rows.slice(1)
      .filter((r) => get(r, "product") || get(r, "purchasePrice"))
      .map((r, i) => {
        const purchaseDate = parseDate(get(r, "purchaseDate"));
        const soldDate = parseDate(get(r, "soldDate"));
        const purchasePrice = parseMoney(get(r, "purchasePrice"));
        const soldPrice = parseMoney(get(r, "soldPrice"));
        const sold = soldDate != null || soldPrice != null;
        const end = sold ? soldDate : today;
        const daysOwned = purchaseDate && end ? Math.max(0, Math.round((end - purchaseDate) / DAY_MS)) : null;
        const recovery = sold && soldPrice != null && purchasePrice ? (soldPrice / purchasePrice) * 100 : null;
        const netCost = sold && soldPrice != null && purchasePrice != null ? purchasePrice - soldPrice : null;
        const months = daysOwned != null ? daysOwned / AVG_MONTH_DAYS : null;
        const costPerMonth = netCost != null && months ? netCost / Math.max(months, 1) : null;
        return {
          id: i,
          product: get(r, "product") || "(unnamed)",
          category: get(r, "category") || "Uncategorised",
          purchaseDate, soldDate, purchasePrice, soldPrice,
          image: imageUrl(get(r, "image")),
          imageLink: get(r, "image"),
          description: get(r, "description"),
          notes: get(r, "notes"),
          sold, status: sold ? "sold" : "active",
          daysOwned, recovery, netCost, costPerMonth,
        };
      });
  }

  // ---------------------------------------------------------------- connection
  // The sheet ID is never part of the deployed site. Each visitor enters their
  // own, and it is kept only in their browser (localStorage, or sessionStorage
  // when "Remember on this device" is unticked).
  const STORE_KEY = "bigTicketTracker.connection";

  function getConn() {
    for (const store of [localStorage, sessionStorage]) {
      try {
        const c = JSON.parse(store.getItem(STORE_KEY) || "null");
        if (c && c.sheetId) return c;
      } catch { /* ignore corrupt value */ }
    }
    return CFG.sheetId ? { sheetId: CFG.sheetId, sheetName: CFG.sheetName } : null;
  }
  function saveConn(conn, remember) {
    forgetConn();
    (remember ? localStorage : sessionStorage).setItem(STORE_KEY, JSON.stringify(conn));
  }
  function forgetConn() {
    localStorage.removeItem(STORE_KEY);
    sessionStorage.removeItem(STORE_KEY);
  }

  // Accept a full Google Sheets link or a bare ID.
  function extractSheetId(input) {
    const s = String(input || "").trim();
    const m = s.match(/\/spreadsheets\/d\/([\w-]{20,})/);
    if (m) return m[1];
    return /^[\w-]{20,}$/.test(s) ? s : null;
  }

  async function fetchItems({ sheetId, sheetName }) {
    const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(sheetName)}&_=${Date.now()}`;
    let res, text;
    try {
      res = await fetch(url);
      text = await res.text();
    } catch {
      // Private sheets redirect to a Google sign-in page, which the browser blocks.
      throw new Error("The sheet couldn't be reached. Make sure it is shared as “Anyone with the link → Viewer”.");
    }
    if (!res.ok || /^\s*<(!doctype|html)/i.test(text)) {
      throw new Error(`Google returned an error (HTTP ${res.status}). Check the sheet ID and that it is shared as “Anyone with the link → Viewer”.`);
    }
    const rows = parseCSV(text);
    // An unknown tab name silently falls back to the first tab, so check the headers look right.
    const headers = (rows[0] || []).join(" ").toLowerCase();
    if (!/purchase|price|product/.test(headers)) {
      throw new Error(`Connected, but the tab “${sheetName}” doesn't look like a tracker (no Product / Price columns found). Check the tab name.`);
    }
    return buildItems(rows);
  }

  function showSetup({ error = "", cancellable = false } = {}) {
    const conn = getConn();
    $("#dashboard").hidden = true;
    $("#setup").hidden = false;
    $("#sheet-link").hidden = true;
    $("#refresh").hidden = true;
    $("#settings").hidden = true;
    $("#subtitle").textContent = "Connect a Google Sheet to get started";
    $("#foot").textContent = "";
    $("#setup-id").value = conn?.sheetId || "";
    $("#setup-tab").value = conn?.sheetName || CFG.sheetName;
    $("#setup-cancel").hidden = !cancellable;
    $("#setup-forget").hidden = !conn;
    const errEl = $("#setup-error");
    errEl.hidden = !error;
    errEl.textContent = error;
    $("#setup-id").focus();
  }

  function showDashboard(conn) {
    $("#setup").hidden = true;
    $("#dashboard").hidden = false;
    $("#sheet-link").hidden = false;
    $("#refresh").hidden = false;
    $("#settings").hidden = false;
    $("#sheet-link").href = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(conn.sheetId)}/edit`;
  }

  // ---------------------------------------------------------------- data load
  async function load() {
    const conn = getConn();
    if (!conn) { showSetup(); return; }
    const btn = $("#refresh");
    btn.disabled = true;
    $("#error").hidden = true;
    try {
      state.items = await fetchItems(conn);
      showDashboard(conn);
      $("#foot").textContent = `Data from Google Sheets · loaded ${new Date().toLocaleTimeString(CFG.locale, { hour: "2-digit", minute: "2-digit" })}`;
      render();
    } catch (err) {
      showSetup({ error: err.message, cancellable: false });
    } finally {
      btn.disabled = false;
    }
  }

  async function onSetupSubmit(e) {
    e.preventDefault();
    const errEl = $("#setup-error");
    const sheetId = extractSheetId($("#setup-id").value);
    const sheetName = $("#setup-tab").value.trim() || CFG.sheetName;
    if (!sheetId) {
      errEl.hidden = false;
      errEl.textContent = "That doesn't look like a Google Sheets link or ID. Paste the full link from your browser's address bar.";
      return;
    }
    const submit = $("#setup-submit");
    submit.disabled = true;
    submit.textContent = "Connecting…";
    errEl.hidden = true;
    try {
      state.items = await fetchItems({ sheetId, sheetName }); // test before saving
      saveConn({ sheetId, sheetName }, $("#setup-remember").checked);
      await load();
    } catch (err) {
      errEl.hidden = false;
      errEl.textContent = err.message;
    } finally {
      submit.disabled = false;
      submit.textContent = "Connect";
    }
  }

  // ---------------------------------------------------------------- tooltip
  const tip = $("#tooltip");
  function bindTip(el, html) {
    el.addEventListener("mousemove", (e) => {
      tip.innerHTML = html;
      tip.hidden = false;
      const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
      let x = e.clientX + pad, y = e.clientY + pad;
      if (x + w > window.innerWidth - 8) x = e.clientX - w - pad;
      if (y + h > window.innerHeight - 8) y = e.clientY - h - pad;
      tip.style.left = `${x}px`; tip.style.top = `${y}px`;
    });
    el.addEventListener("mouseleave", () => { tip.hidden = true; });
  }
  const tipRow = (k, v) => `<div class="row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;

  // ---------------------------------------------------------------- summary
  const sum = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);

  function renderKpis(items) {
    const active = items.filter((i) => !i.sold);
    const sold = items.filter((i) => i.sold);
    const soldPriced = sold.filter((i) => i.soldPrice != null && i.purchasePrice);
    const spent = sum(items, (i) => i.purchasePrice);
    const recovered = sum(soldPriced, (i) => i.soldPrice);
    const soldCost = sum(soldPriced, (i) => i.purchasePrice);
    const soldDays = sold.filter((i) => i.daysOwned != null);
    const avgDays = soldDays.length ? Math.round(sum(soldDays, (i) => i.daysOwned) / soldDays.length) : null;
    const netCost = soldCost - recovered;
    const totalMonths = sum(soldPriced.filter((i) => i.daysOwned != null), (i) => Math.max(i.daysOwned / AVG_MONTH_DAYS, 1));
    const firstYear = items.reduce((y, i) => (i.purchaseDate && (!y || i.purchaseDate.getFullYear() < y) ? i.purchaseDate.getFullYear() : y), null);
    const activeDays = active.filter((i) => i.daysOwned != null);
    const avgActiveDays = activeDays.length ? Math.round(sum(activeDays, (i) => i.daysOwned) / activeDays.length) : null;

    const tiles = [
      { label: "Total spent", value: moneyShort(spent), sub: `${items.length} item${items.length === 1 ? "" : "s"}${firstYear ? ` since ${firstYear}` : ""}` },
      { label: "Owned now", value: active.length, sub: `${moneyShort(sum(active, (i) => i.purchasePrice))} at purchase price` },
      { label: "Sold", value: sold.length, sub: sold.length ? `${moneyShort(recovered)} recovered` : "Nothing sold yet" },
      { label: "Money recovered", value: soldPriced.length ? pct((recovered / soldCost) * 100) : "—", sub: soldPriced.length ? `of ${moneyShort(soldCost)} paid for items sold` : "Shown once you sell an item" },
      { label: "Avg time owned before selling", value: avgDays != null ? fmtDuration(avgDays) : "—", sub: avgActiveDays != null ? `Owned items so far: ${fmtDuration(avgActiveDays)} avg` : "" },
      { label: "Net cost of items sold", value: soldPriced.length ? moneyShort(netCost) : "—", sub: soldPriced.length && totalMonths ? `≈ ${money(Math.round(netCost / totalMonths))} per month owned` : "Paid minus sale price" },
    ];
    $("#kpis").innerHTML = tiles.map((t) => `
      <div class="kpi"><div class="label">${esc(t.label)}</div><div class="value">${esc(t.value)}</div><div class="sub">${esc(t.sub)}</div></div>`).join("");

    $("#subtitle").textContent = `${active.length} owned · ${sold.length} sold · ${moneyShort(spent)} spent in total`;
  }

  // ---------------------------------------------------------------- charts
  function hBars(container, data, { fmt, max, ref } = {}) {
    if (!data.length) { container.innerHTML = `<div class="empty">No data yet</div>`; return; }
    const top = Math.max(max ?? 0, ...data.map((d) => d.value), ref?.value ?? 0) || 1;
    container.innerHTML = "";
    const grid = document.createElement("div");
    grid.className = "hbars" + (ref ? " has-ref" : "");
    data.forEach((d, idx) => {
      const row = document.createElement("div");
      row.className = "hbar-row";
      const w = Math.max(0, (d.value / top) * 82); // leave room for the value label
      row.innerHTML = `
        <div class="hbar-label" title="${esc(d.label)}">${esc(d.label)}</div>
        <div class="hbar-track">
          <div class="hbar-fill" style="width:${w}%"></div>
          <span class="hbar-value">${esc(fmt(d.value))}</span>
          ${ref && idx === 0 ? `<div class="ref-line" style="left:${(ref.value / top) * 82}%"><span class="ref-label">${esc(ref.label)}</span></div>` : ""}
          ${ref && idx > 0 ? `<div class="ref-line" style="left:${(ref.value / top) * 82}%"></div>` : ""}
        </div>`;
      grid.appendChild(row);
      row.querySelectorAll(".hbar-label, .hbar-track").forEach((el) => bindTip(el, d.tip));
    });
    container.appendChild(grid);
  }

  function vBars(container, data, { fmt }) {
    if (!data.length) { container.innerHTML = `<div class="empty">No data yet</div>`; return; }
    const top = Math.max(...data.map((d) => d.value)) || 1;
    container.innerHTML = `
      <div class="vbars">${data.map((d) => `
        <div class="vbar-col">
          <span class="vbar-value">${esc(fmt(d.value))}</span>
          <div class="vbar-fill" style="height:${(d.value / top) * 85}%"></div>
        </div>`).join("")}
      </div>
      <div class="vbar-labels">${data.map((d) => `<span>${esc(d.label)}</span>`).join("")}</div>`;
    container.querySelectorAll(".vbar-col").forEach((el, i) => bindTip(el, data[i].tip));
  }

  function renderCharts(items) {
    // Spend by category
    const byCat = new Map();
    items.forEach((i) => {
      const c = byCat.get(i.category) || { spent: 0, n: 0, active: 0, sold: 0, recovered: 0 };
      c.spent += i.purchasePrice || 0; c.n++;
      i.sold ? c.sold++ : c.active++;
      c.recovered += i.soldPrice || 0;
      byCat.set(i.category, c);
    });
    const catData = [...byCat.entries()].sort((a, b) => b[1].spent - a[1].spent).map(([label, c]) => ({
      label, value: c.spent,
      tip: `<strong>${esc(label)}</strong>${tipRow("Spent", money(c.spent))}${tipRow("Items", `${c.n} (${c.active} owned, ${c.sold} sold)`)}${c.sold ? tipRow("Recovered", money(c.recovered)) : ""}`,
    }));
    hBars($("#chart-category"), catData, { fmt: moneyShort });

    // Spend by year (continuous — include empty years in between)
    const byYear = new Map();
    items.forEach((i) => {
      if (!i.purchaseDate) return;
      const y = i.purchaseDate.getFullYear();
      const e = byYear.get(y) || { spent: 0, items: [] };
      e.spent += i.purchasePrice || 0; e.items.push(i);
      byYear.set(y, e);
    });
    const years = [...byYear.keys()].sort();
    const yearData = [];
    if (years.length) {
      for (let y = years[0]; y <= years[years.length - 1]; y++) {
        const e = byYear.get(y) || { spent: 0, items: [] };
        const top = [...e.items].sort((a, b) => (b.purchasePrice || 0) - (a.purchasePrice || 0)).slice(0, 4);
        yearData.push({
          label: String(y), value: e.spent,
          tip: `<strong>${y}</strong>${tipRow("Spent", money(e.spent))}${tipRow("Items", e.items.length)}${top.map((i) => tipRow(i.product, money(i.purchasePrice))).join("")}${e.items.length > 4 ? `<div class="row"><span>+${e.items.length - 4} more</span></div>` : ""}`,
        });
      }
    }
    vBars($("#chart-year"), yearData, { fmt: moneyShort });

    // Recovery per sold item
    const sold = items.filter((i) => i.recovery != null).sort((a, b) => b.recovery - a.recovery);
    const soldCost = sum(sold, (i) => i.purchasePrice);
    const recovered = sum(sold, (i) => i.soldPrice);
    const overall = soldCost ? (recovered / soldCost) * 100 : null;
    $("#recovery-avg").textContent = overall != null ? `overall ${pct(overall)}` : "nothing sold yet";
    const recData = sold.map((i) => ({
      label: i.product, value: i.recovery,
      tip: `<strong>${esc(i.product)}</strong>${tipRow("Paid", money(i.purchasePrice))}${tipRow("Sold for", money(i.soldPrice))}${tipRow("Recovered", pct(i.recovery))}${tipRow("Owned for", fmtDuration(i.daysOwned))}${i.costPerMonth != null ? tipRow("Net cost / month", money(Math.round(i.costPerMonth))) : ""}`,
    }));
    const recEl = $("#chart-recovery");
    if (!recData.length) recEl.innerHTML = `<div class="empty">No items sold yet. Fill in <b>Date Sold</b> and <b>Price Sold</b> in the sheet to see how much you got back.</div>`;
    else hBars(recEl, recData, { fmt: pct, max: 100, ref: overall != null ? { value: overall, label: `overall ${pct(overall)}` } : null });
  }

  // ---------------------------------------------------------------- items list
  const COLUMNS = [
    { key: "image", label: "", sortable: false },
    { key: "product", label: "Product" },
    { key: "category", label: "Category" },
    { key: "purchaseDate", label: "Bought" },
    { key: "purchasePrice", label: "Paid", num: true },
    { key: "status", label: "Status" },
    { key: "soldDate", label: "Sold" },
    { key: "soldPrice", label: "Sold for", num: true },
    { key: "daysOwned", label: "Owned for", num: true },
    { key: "recovery", label: "Recovered", num: true },
    { key: "costPerMonth", label: "Net cost / mo", num: true },
    { key: "open", label: "", sortable: false },
  ];

  function thumb(i, cls = "thumb") {
    const initial = esc((i.product || "?").trim()[0]?.toUpperCase() || "?");
    if (!i.image) return `<div class="${cls}-ph">${initial}</div>`;
    return `<img class="${cls}" src="${esc(i.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"
      onerror="this.outerHTML='<div class=&quot;${cls}-ph&quot;>${initial}</div>'">`;
  }

  function filtered() {
    const q = state.query.trim().toLowerCase();
    return state.items.filter((i) =>
      (state.status === "all" || i.status === state.status) &&
      (state.category === "all" || i.category === state.category) &&
      (!q || `${i.product} ${i.category} ${i.description} ${i.notes}`.toLowerCase().includes(q)));
  }

  function sorted(list) {
    const { sortKey: k, sortDir: dir } = state;
    return [...list].sort((a, b) => {
      const av = a[k], bv = b[k];
      if (av == null && bv == null) return 0;
      if (av == null) return 1; // blanks always last
      if (bv == null) return -1;
      if (av instanceof Date) return (av - bv) * dir;
      if (typeof av === "number") return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }

  function renderItems() {
    const list = sorted(filtered());
    $("#items-count").textContent = `${list.length} of ${state.items.length} items`;
    const el = $("#items");
    if (!list.length) { el.innerHTML = `<div class="empty">No items match these filters</div>`; return; }

    if (state.view === "gallery") {
      el.innerHTML = `<div class="gallery">${list.map((i) => `
        <div class="gcard clickable" data-id="${i.id}" tabindex="0" role="button" aria-label="View details for ${esc(i.product)}">
          <div class="img">${i.image
            ? `<img src="${esc(i.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode('${esc(i.product[0]?.toUpperCase() || "?")}'))">`
            : esc(i.product[0]?.toUpperCase() || "?")}</div>
          <div class="body">
            <div class="name">${esc(i.product)}</div>
            <div class="meta">${esc(i.category)} · <span class="pill ${i.status}">${i.sold ? "Sold" : "Owned"}</span></div>            <dl>
              <dt>Paid</dt><dd>${money(i.purchasePrice)}</dd>
              <dt>Bought</dt><dd>${fmtDate(i.purchaseDate)}</dd>
              ${i.sold ? `<dt>Sold for</dt><dd>${money(i.soldPrice)}</dd><dt>Recovered</dt><dd>${pct(i.recovery)}</dd>` : ""}
              <dt>Owned for</dt><dd>${fmtDuration(i.daysOwned)}${i.sold ? "" : " so far"}</dd>
            </dl>
          </div>
        </div>`).join("")}</div>`;
      return;
    }

    const head = COLUMNS.map((c) => {
      const arrow = state.sortKey === c.key ? `<span class="arrow">${state.sortDir > 0 ? "▲" : "▼"}</span>` : "";
      const aria = state.sortKey === c.key ? ` aria-sort="${state.sortDir > 0 ? "ascending" : "descending"}"` : "";
      return `<th class="${c.num ? "num" : ""}"${c.sortable === false ? "" : ` data-sort="${c.key}"`}${aria}>${c.label}${arrow}</th>`;
    }).join("");
    const body = list.map((i) => `
      <tr class="clickable" data-id="${i.id}" tabindex="0" aria-label="View details for ${esc(i.product)}">
        <td>${thumb(i)}</td>
        <td class="product">${esc(i.product)}</td>
        <td>${esc(i.category)}</td>
        <td>${fmtDate(i.purchaseDate)}</td>
        <td class="num">${money(i.purchasePrice)}</td>
        <td><span class="pill ${i.status}">${i.sold ? "Sold" : "Owned"}</span></td>
        <td>${i.sold ? fmtDate(i.soldDate) : '<span class="muted">—</span>'}</td>
        <td class="num">${i.sold ? money(i.soldPrice) : '<span class="muted">—</span>'}</td>
        <td class="num">${fmtDuration(i.daysOwned)}${i.sold ? "" : '<span class="muted"> so far</span>'}</td>
        <td class="num">${pct(i.recovery)}</td>
        <td class="num">${i.costPerMonth != null ? money(Math.round(i.costPerMonth)) : '<span class="muted">—</span>'}</td>
        <td class="chev" aria-hidden="true">›</td>
      </tr>`).join("");
    el.innerHTML = `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
    el.querySelectorAll("th[data-sort]").forEach((th) => th.addEventListener("click", () => {
      const k = th.dataset.sort;
      if (state.sortKey === k) state.sortDir *= -1;
      else { state.sortKey = k; state.sortDir = ["product", "category", "status"].includes(k) ? 1 : -1; }
      renderItems();
    }));
  }

  // ---------------------------------------------------------------- detail panel
  const dlg = $("#detail");

  function openDetail(id) {
    const i = state.items.find((x) => x.id === id);
    if (!i) return;
    const initial = esc(i.product.trim()[0]?.toUpperCase() || "?");
    const stat = (label, value, extra = "") => `<div class="stat"><dt>${esc(label)}</dt><dd>${value}${extra}</dd></div>`;
    const soldStats = i.sold ? [
      stat("Sold on", fmtDate(i.soldDate)),
      stat("Sold for", money(i.soldPrice)),
      stat("Recovered", pct(i.recovery)),
      stat("Net cost", money(i.netCost)),
      stat("Net cost / month", i.costPerMonth != null ? money(Math.round(i.costPerMonth)) : "—"),
    ].join("") : "";

    dlg.innerHTML = `
      <div class="detail">
        <button class="detail-close" type="button" aria-label="Close" data-close>×</button>
        <div class="detail-img">${i.image
          ? `<img src="${esc(i.image)}" alt="${esc(i.product)}" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode('${initial}'))">`
          : initial}</div>
        <div class="detail-body">
          <div class="detail-meta">${esc(i.category)} · <span class="pill ${i.status}">${i.sold ? "Sold" : "Owned"}</span></div>
          <h3 id="detail-title">${esc(i.product)}</h3>

          <section>
            <h4>Description</h4>
            ${i.description
              ? `<p class="detail-desc">${esc(i.description)}</p>`
              : `<p class="muted">No description yet. Add one in the <b>Product Description</b> column of the sheet.</p>`}
          </section>
          ${i.notes ? `<section><h4>Notes</h4><p class="detail-desc">${esc(i.notes)}</p></section>` : ""}

          <section>
            <h4>${i.sold ? "Purchase &amp; sale" : "Purchase"}</h4>
            <dl class="stats">
              ${stat("Bought on", fmtDate(i.purchaseDate))}
              ${stat("Paid", money(i.purchasePrice))}
              ${stat("Owned for", fmtDuration(i.daysOwned), i.sold ? "" : '<span class="muted"> so far</span>')}
              ${soldStats}
            </dl>
          </section>
          ${i.image && i.imageLink ? `<a class="detail-link" href="${esc(i.imageLink)}" target="_blank" rel="noopener">Open full image ↗</a>` : ""}
        </div>
      </div>`;
    dlg.setAttribute("aria-labelledby", "detail-title");
    dlg.showModal();
    dlg.querySelector("[data-close]").focus();
  }

  dlg.addEventListener("click", (e) => {
    // Close on the × button or a click on the backdrop (outside the panel).
    if (e.target.closest("[data-close]") || e.target === dlg) dlg.close();
  });

  const itemsEl = $("#items");
  itemsEl.addEventListener("click", (e) => {
    const el = e.target.closest(".clickable[data-id]");
    if (el) openDetail(+el.dataset.id);
  });
  itemsEl.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const el = e.target.closest(".clickable[data-id]");
    if (el) { e.preventDefault(); openDetail(+el.dataset.id); }
  });

  function renderCategoryFilter() {
    const cats = [...new Set(state.items.map((i) => i.category))].sort();
    if (!cats.includes(state.category)) state.category = "all";
    $("#category-filter").innerHTML = `<option value="all">All categories</option>` +
      cats.map((c) => `<option ${c === state.category ? "selected" : ""}>${esc(c)}</option>`).join("");
  }

  function render() {
    renderKpis(state.items);
    renderCharts(state.items);
    renderCategoryFilter();
    renderItems();
  }

  // ---------------------------------------------------------------- wiring
  function segmented(groupSel, attr, key) {
    const group = $(groupSel);
    group.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      state[key] = b.dataset[attr];
      group.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      renderItems();
    });
  }

  document.title = CFG.title;
  $("#title").textContent = CFG.title;
  $("#refresh").addEventListener("click", load);
  $("#settings").addEventListener("click", () => showSetup({ cancellable: true }));
  $("#setup-form").addEventListener("submit", onSetupSubmit);
  $("#setup-cancel").addEventListener("click", () => { $("#setup").hidden = true; showDashboard(getConn()); $("#subtitle").textContent = ""; render(); });
  $("#setup-forget").addEventListener("click", () => {
    forgetConn();
    state.items = [];
    showSetup();
  });
  segmented("#status-filter", "status", "status");
  segmented("#view-toggle", "view", "view");
  $("#category-filter").addEventListener("change", (e) => { state.category = e.target.value; renderItems(); });
  $("#search").addEventListener("input", (e) => { state.query = e.target.value; renderItems(); });

  load();
})();
