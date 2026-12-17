import { useState, useMemo, useEffect } from "react";
import { buildOrderLines, parseDate, fmtD, last10, localISO } from "./ProductSalesReport";

/* ─────────────────────────────────────────────────────────────────────────
   COMPARE SHOPS  (opened from the home screen → "📊 Compare shops")
   Puts all shops side by side: sales volume, despatch speed, returns / refunds,
   monthly trend and the same product in every shop.
   Read-only: uses the sales already loaded for every shop plus each shop's
   Returns (fetched once when this opens). Changes nothing.
   Uses the SAME order/outcome calculation as Sales → "By Product" (buildOrderLines),
   so a number here always agrees with that report.
   Money is shown in each shop's own currency and is never added across shops.
   ───────────────────────────────────────────────────────────────────────── */

const normName = (name) => (name || "").toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();

/* Same Advance → Part → Final grouping the Sales page uses (kept in step with SalesPanel's inferPaymentType / instalmentGroups) */
function makeGrouping(sales) {
  const inferType = (sale) => {
    if (sale.paymentType) return sale.paymentType;
    const tags = (sale.tag || "").split(",").map(t => t.trim());
    if (tags.includes("Advance Sale")) return "ADVANCE";
    if (tags.includes("Final Payment Sale")) return "FINAL";
    if (tags.includes("Part Payment")) return "PART";
    return "FULL";
  };
  const prio = (s) => { const pt = inferType(s); return pt === "ADVANCE" ? 0 : pt === "FINAL" ? 2 : 1; };
  const raw = {};
  (sales || []).forEach(s => {
    if (inferType(s) === "FULL") return;
    const phone = (s.phone || s.contact || "").replace(/\D/g, "").slice(-10);
    const name = normName(s.customer);
    if (!phone && !name) return;
    (raw[name + "__" + phone] || (raw[name + "__" + phone] = [])).push(s);
  });
  const result = {};
  Object.entries(raw).forEach(([custKey, list]) => {
    const sorted = [...list].sort((a, b) => {
      const d = (a.date || "").localeCompare(b.date || "");
      if (d !== 0) return d;
      const p = prio(a) - prio(b);
      if (p !== 0) return p;
      return (a.invoiceNo || a.id || "").localeCompare(b.invoiceNo || b.id || "");
    });
    let idx = 0, cur = null, open = false;
    sorted.forEach(s => {
      const pt = inferType(s);
      if (!open || pt === "ADVANCE") { idx++; cur = custKey + "__grp" + idx; result[cur] = []; open = true; }
      result[cur].push(s);
      if (pt === "FINAL") open = false;
    });
  });
  const byManual = {};
  (sales || []).forEach(s => { if (s.manualLinkGroup) (byManual[s.manualLinkGroup] || (byManual[s.manualLinkGroup] = [])).push(s); });
  Object.values(byManual).forEach(linked => {
    if (linked.length < 2) return;
    const ids = new Set(linked.map(s => s.id));
    const touched = Object.keys(result).filter(k => result[k].some(s => ids.has(s.id)));
    const union = {};
    touched.forEach(k => result[k].forEach(s => { union[s.id] = s; }));
    linked.forEach(s => { union[s.id] = s; });
    touched.forEach(k => delete result[k]);
    result["manual__" + Array.from(ids).sort().join("_")] = Object.values(union);
  });
  const keyOf = {};
  Object.keys(result).forEach(k => result[k].forEach(s => { keyOf[s.id] = k; }));
  const getGroup = (s) => { const k = keyOf[s.id]; return k ? (result[k] || [s]) : [s]; };
  return { inferType, getGroup };
}

const PALETTE = ["#059669", "#2563eb", "#e95597", "#f59e0b"];
const PERIODS = [["lifetime", "Lifetime"], ["year", "This year"], ["month", "This month"], ["custom", "Custom dates"]];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STAGE = { despatched: ["#16a34a", "Despatched"], awaiting: ["#f59e0b", "Awaiting despatch"], returning: ["#f97316", "Return in progress"], exchanged: ["#7c3aed", "Exchanged"], refunded: ["#dc2626", "Refunded"] };
const pct = (n, of) => (of > 0 ? Math.round((n / of) * 100) : 0);
const pctS = (n, of) => (of > 0 && n > 0 && Math.round((n / of) * 100) === 0 ? "<1%" : pct(n, of) + "%");

/* All numbers for one shop from its order lines */
function statsOf(lines) {
  const c = { sold: 0, despatched: 0, awaiting: 0, returned: 0, refunded: 0, exchanged: 0, returning: 0, refundValue: 0, value: 0, unknown: 0, awaitingOld: 0 };
  const orders = new Set(), custs = new Set(), seenRefund = new Set(), seenAw = new Set(), seenDesp = new Set();
  const months = {}, products = {}, stages = { despatched: 0, awaiting: 0, returning: 0, exchanged: 0, refunded: 0 };
  let dayTotal = 0, dayN = 0;
  const now = new Date();
  lines.forEach(r => {
    c.sold += r.qty; orders.add(r.id);
    custs.add(last10(r.phone) || String(r.customer).toLowerCase());
    c.value += r.value; if (!r.known) c.unknown += 1;
    if ((r.stage === "despatched" || r.stage === "returning" || r.stage === "refunded" || r.stage === "exchanged") && r.despatched) c.despatched += r.qty;
    if (r.stage === "awaiting") c.awaiting += r.qty;
    if (r.returned) c.returned += r.qty;
    if (r.refunded) { c.refunded += r.qty; if (!seenRefund.has(r.id)) { seenRefund.add(r.id); c.refundValue += r.refundValue; } }
    if (r.exchanged) c.exchanged += r.qty;
    if (r.stage === "returning") c.returning += r.qty;
    stages[r.stage] = (stages[r.stage] || 0) + r.qty;
    if (r.stage === "awaiting" && r.date && !seenAw.has(r.id)) {
      seenAw.add(r.id);
      if ((now - r.date) / 86400000 > 3) c.awaitingOld += 1;
    }
    if (r.sent && r.date && !seenDesp.has(r.id)) {
      seenDesp.add(r.id);
      const d = Math.round((r.sent - r.date) / 86400000);
      if (d >= 0 && d < 120) { dayTotal += d; dayN += 1; }
    }
    if (r.date) {
      const mk = r.date.getFullYear() + "-" + String(r.date.getMonth() + 1).padStart(2, "0");
      months[mk] = (months[mk] || 0) + r.qty;
    }
    const p = products[r.product] || (products[r.product] = { name: r.product, qty: 0, returned: 0 });
    p.qty += r.qty; if (r.returned) p.returned += r.qty;
  });
  c.orders = orders.size; c.customers = custs.size; c.kept = c.sold - c.refunded;
  c.avgDays = dayN ? dayTotal / dayN : null; c.dayN = dayN;
  c.stages = stages; c.months = months; c.products = products;
  return c;
}

export default function CompareShops({ shops = [], salesData = {}, loadReturns, fmt, onClose }) {
  const [retsBy, setRetsBy] = useState({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState([]);
  const [period, setPeriod] = useState("lifetime");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [query, setQuery] = useState("");
  const [showAllProducts, setShowAllProducts] = useState(false);
  const [prodSort, setProdSort] = useState("sold");

  /* Fetch every shop's returns once (read only) */
  useEffect(() => {
    let dead = false;
    setLoading(true);
    Promise.all(shops.map(sh => {
      if (!loadReturns) return Promise.resolve([sh.id, [], false]);
      return Promise.resolve().then(() => loadReturns(sh.id)).then(d => [sh.id, d || [], false]).catch(() => [sh.id, [], true]);
    })).then(res => {
      if (dead) return;
      const m = {}; const bad = [];
      res.forEach(([id, d, err]) => { m[id] = d; if (err) bad.push(id); });
      setRetsBy(m); setFailed(bad); setLoading(false);
    });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const win = useMemo(() => {
    const now = new Date();
    if (period === "month") return { a: new Date(now.getFullYear(), now.getMonth(), 1), b: new Date(now.getFullYear(), now.getMonth() + 1, 0) };
    if (period === "year") { const y = now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear(); return { a: new Date(y, 3, 1), b: new Date(y + 1, 2, 31) }; }
    if (period === "custom") return { a: from ? parseDate(from) : null, b: to ? parseDate(to) : null };
    return { a: null, b: null };
  }, [period, from, to]);

  /* Order lines per shop (same engine as the By Product report) */
  const linesByShop = useMemo(() => {
    const out = {};
    shops.forEach(sh => {
      const sales = salesData[sh.id] || [];
      const g = makeGrouping(sales);
      out[sh.id] = buildOrderLines(sales, retsBy[sh.id] || [], g.inferType, g.getGroup);
    });
    return out;
  }, [shops, salesData, retsBy]);

  const productNames = useMemo(() => {
    const m = {};
    shops.forEach(sh => (linesByShop[sh.id] || []).forEach(l => { m[l.product] = (m[l.product] || 0) + l.qty; }));
    return Object.keys(m).sort((a, b) => m[b] - m[a] || a.localeCompare(b));
  }, [shops, linesByShop]);

  const q = query.trim().toUpperCase();
  const stats = useMemo(() => {
    const out = {};
    shops.forEach(sh => {
      const ls = (linesByShop[sh.id] || []).filter(l => {
        if (q && !l.product.includes(q)) return false;
        if (win.a && (!l.date || l.date < win.a)) return false;
        if (win.b && (!l.date || l.date > win.b)) return false;
        return true;
      });
      out[sh.id] = statsOf(ls);
    });
    return out;
  }, [shops, linesByShop, q, win]);

  /* "All shops" column — counts only (money is never added across currencies) */
  const all = useMemo(() => {
    const t = { sold: 0, despatched: 0, awaiting: 0, returned: 0, refunded: 0, exchanged: 0, orders: 0, awaitingOld: 0, dayT: 0, dayN: 0, stages: { despatched: 0, awaiting: 0, returning: 0, exchanged: 0, refunded: 0 } };
    shops.forEach(sh => {
      const s = stats[sh.id]; if (!s) return;
      ["sold", "despatched", "awaiting", "returned", "refunded", "exchanged", "orders", "awaitingOld"].forEach(k => { t[k] += s[k]; });
      if (s.avgDays != null) { t.dayT += s.avgDays * s.dayN; t.dayN += s.dayN; }
      Object.keys(t.stages).forEach(k => { t.stages[k] += s.stages[k] || 0; });
    });
    t.avgDays = t.dayN ? t.dayT / t.dayN : null; t.kept = t.sold - t.refunded;
    return t;
  }, [shops, stats]);

  const money = (sh, n) => (fmt ? fmt(sh.id, Number(n) || 0) : (sh.symbol || "") + (Number(n) || 0).toLocaleString());
  const days = (v) => (v == null ? "—" : (Math.round(v * 10) / 10) + " d");

  /* Metric rows. cmp = number used for best/worst; dir: "high" better, "low" better, or null */
  const metrics = [
    { sec: "Sales volume" },
    { k: "orders", label: "Orders", val: (s) => s.orders, show: (s) => String(s.orders), all: (a) => String(a.orders) },
    { k: "sold", label: "Units sold", val: (s) => s.sold, show: (s) => String(s.sold), all: (a) => String(a.sold), strong: true },
    { k: "share", label: "Share of all units sold", val: (s) => pct(s.sold, all.sold), show: (s) => (all.sold ? pctS(s.sold, all.sold) : "—"), all: () => "100%" },
    { k: "avg", label: "Average units per order", val: (s) => (s.orders ? s.sold / s.orders : 0), show: (s) => (s.orders ? (Math.round((s.sold / s.orders) * 10) / 10).toString() : "—"), all: (a) => (a.orders ? (Math.round((a.sold / a.orders) * 10) / 10).toString() : "—") },
    { k: "cust", label: "Customers", val: (s) => s.customers, show: (s) => String(s.customers), all: () => "—" },
    { k: "value", label: "Sales value (own currency)", val: null, show: (s, sh) => money(sh, s.value) + (s.unknown > 0 ? " *" : ""), all: () => "—", note: true },
    { sec: "Despatch" },
    { k: "desp", label: "Despatched", dir: "high", val: (s) => pct(s.despatched, s.sold), show: (s) => s.despatched + " · " + pctS(s.despatched, s.sold), all: (a) => a.despatched + " · " + pctS(a.despatched, a.sold) },
    { k: "await", label: "Awaiting despatch", dir: "low", val: (s) => pct(s.awaiting, s.sold), show: (s) => (s.awaiting ? s.awaiting + " · " + pctS(s.awaiting, s.sold) : "—"), all: (a) => (a.awaiting ? a.awaiting + " · " + pctS(a.awaiting, a.sold) : "—") },
    { k: "old", label: "Orders waiting over 3 days", dir: "low", val: (s) => s.awaitingOld, show: (s) => (s.awaitingOld ? String(s.awaitingOld) : "—"), all: (a) => (a.awaitingOld ? String(a.awaitingOld) : "—") },
    { k: "days", label: "Average days: sale → despatch", dir: "low", val: (s) => s.avgDays, show: (s) => days(s.avgDays), all: (a) => days(a.avgDays) },
    { sec: "Returns & refunds" },
    { k: "ret", label: "Returned (return rate)", dir: "low", val: (s) => pct(s.returned, s.sold), show: (s) => (s.returned ? s.returned + " · " + pctS(s.returned, s.sold) : "—"), all: (a) => (a.returned ? a.returned + " · " + pctS(a.returned, a.sold) : "—") },
    { k: "ref", label: "Refunded", dir: "low", val: (s) => pct(s.refunded, s.sold), show: (s) => (s.refunded ? s.refunded + " · " + pctS(s.refunded, s.sold) : "—"), all: (a) => (a.refunded ? a.refunded + " · " + pctS(a.refunded, a.sold) : "—") },
    { k: "exc", label: "Exchanged", val: (s) => pct(s.exchanged, s.sold), show: (s) => (s.exchanged ? s.exchanged + " · " + pctS(s.exchanged, s.sold) : "—"), all: (a) => (a.exchanged ? a.exchanged + " · " + pctS(a.exchanged, a.sold) : "—") },
    { k: "refv", label: "Money refunded (own currency)", val: null, show: (s, sh) => (s.refundValue ? money(sh, s.refundValue) + (s.unknown === 0 && s.value > 0 ? " · " + pctS(s.refundValue, s.value) : "") : "—"), all: () => "—" },
    { k: "kept", label: "Kept by customers", dir: "high", val: (s) => pct(s.kept, s.sold), show: (s) => s.kept + " · " + pctS(s.kept, s.sold), all: (a) => a.kept + " · " + pctS(a.kept, a.sold) },
  ];
  /* best / worst per row (only shops that actually sold something, only when the values differ) */
  const rank = (m) => {
    if (!m.dir || !m.val) return {};
    const live = shops.filter(sh => stats[sh.id] && stats[sh.id].sold > 0 && m.val(stats[sh.id]) != null);
    if (live.length < 2) return {};
    const vals = live.map(sh => m.val(stats[sh.id]));
    const lo = Math.min(...vals), hi = Math.max(...vals);
    if (lo === hi) return {};
    const good = m.dir === "high" ? hi : lo, bad = m.dir === "high" ? lo : hi;
    const r = {};
    live.forEach(sh => { const v = m.val(stats[sh.id]); if (v === good) r[sh.id] = "best"; else if (v === bad) r[sh.id] = "worst"; });
    return r;
  };

  /* Monthly units for the last 12 months present in any shop */
  const monthKeys = useMemo(() => {
    const ks = new Set();
    shops.forEach(sh => Object.keys((stats[sh.id] || {}).months || {}).forEach(k => ks.add(k)));
    return Array.from(ks).sort().slice(-12);
  }, [shops, stats]);
  const maxMonth = Math.max(1, ...monthKeys.flatMap(k => shops.map(sh => ((stats[sh.id] || {}).months || {})[k] || 0)));

  /* Product × shop table */
  const productRows = useMemo(() => {
    const m = {};
    shops.forEach(sh => Object.values((stats[sh.id] || {}).products || {}).forEach(p => {
      const r = m[p.name] || (m[p.name] = { name: p.name, total: 0, by: {} });
      r.total += p.qty; r.by[sh.id] = p;
    }));
    const list = Object.values(m);
    const rate = (r) => { const ret = shops.reduce((a, sh) => a + ((r.by[sh.id] || {}).returned || 0), 0); return r.total ? ret / r.total : 0; };
    return list.sort((a, b) => prodSort === "rate" ? rate(b) - rate(a) || b.total - a.total : b.total - a.total || a.name.localeCompare(b.name));
  }, [shops, stats, prodSort]);
  const shownProducts = showAllProducts ? productRows : productRows.slice(0, 15);

  const periodTxt = period === "custom" ? ((from || "…") + " to " + (to || "…")) : (PERIODS.find(x => x[0] === period) || [0, ""])[1];
  const colorOf = (i) => PALETTE[i % PALETTE.length];

  /* ── styles ── */
  const accent = "#4f46e5";
  const chip = (on) => ({ padding: "5px 12px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", border: "1px solid " + (on ? accent : "#e2e8f0"), background: on ? accent + "18" : "white", color: on ? accent : "#64748b" });
  const card = { padding: "14px 16px", borderRadius: 14, background: "white", border: "1px solid #e2e8f0", boxShadow: "0 2px 10px rgba(15,23,42,0.05)" };
  const th = { padding: "10px 14px", fontSize: 11, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", background: "#f8fafc", borderBottom: "1px solid #e2e8f0", whiteSpace: "nowrap", textAlign: "right" };
  const td = { padding: "9px 14px", fontSize: 12.5, color: "#374151", borderBottom: "1px solid #f1f5f9", textAlign: "right", whiteSpace: "nowrap" };

  /* ── export / print ── */
  const exportCsv = () => {
    const esc = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const rows = [["Compare shops", q ? "Product: " + q : "All products", periodTxt], []];
    rows.push(["Metric", ...shops.map(s => s.name), "All shops (counts)"]);
    metrics.filter(m => !m.sec).forEach(m => rows.push([m.label, ...shops.map(sh => m.show(stats[sh.id], sh)), m.all(all)]));
    rows.push([], ["Product", "Total sold", ...shops.flatMap(s => [s.short + " sold", s.short + " returned"])]);
    productRows.forEach(r => rows.push([r.name, r.total, ...shops.flatMap(sh => [(r.by[sh.id] || {}).qty || 0, (r.by[sh.id] || {}).returned || 0])]));
    const csv = "\uFEFF" + rows.map(l => l.map(esc).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "compare-shops-" + localISO(new Date()) + ".csv";
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  };
  const printPdf = () => {
    const h = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const mrows = metrics.map(m => {
      if (m.sec) return "<tr><td class=sec colspan=" + (shops.length + 2) + ">" + h(m.sec) + "</td></tr>";
      const rk = rank(m);
      return "<tr><td class=l>" + h(m.label) + "</td>" + shops.map(sh => "<td class='r " + (rk[sh.id] || "") + "'>" + h(m.show(stats[sh.id], sh)) + "</td>").join("") + "<td class='r tot'>" + h(m.all(all)) + "</td></tr>";
    }).join("");
    const prow = productRows.slice(0, 30).map(r => "<tr><td class=l>" + h(r.name) + "</td><td class=r>" + r.total + "</td>" + shops.map(sh => { const p = r.by[sh.id]; return "<td class=r>" + (p ? p.qty + (p.returned ? " · " + pctS(p.returned, p.qty) + " ret" : "") : "—") + "</td>"; }).join("") + "</tr>").join("");
    const w = window.open("", "_blank", "width=1000,height=750");
    if (!w) { alert("Please allow pop-ups for this site to print the report."); return; }
    w.document.write("<!DOCTYPE html><html><head><meta charset='utf-8'><title>Compare shops</title><style>" +
      "@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;color:#1e293b;margin:0;padding:18px}h1{margin:0;font-size:18px}h2{font-size:13px;margin:18px 0 6px}p{margin:3px 0;font-size:12px;color:#64748b}" +
      "table{width:100%;border-collapse:collapse;font-size:11px}th{background:#f1f5f9;text-align:right;padding:6px 8px;font-size:9.5px;text-transform:uppercase;color:#475569;border-bottom:2px solid #cbd5e1}th:first-child{text-align:left}" +
      "td{padding:5px 8px;border-bottom:1px solid #e2e8f0}.l{text-align:left;font-weight:600}.r{text-align:right}.sec{background:#eef2ff;font-weight:800;font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#3730a3}.tot{background:#f8fafc;font-weight:700}.best{background:#dcfce7;font-weight:700}.worst{background:#fee2e2;font-weight:700}tr{page-break-inside:avoid}" +
      ".f{margin-top:12px;font-size:10px;color:#94a3b8}</style></head><body>" +
      "<h1>Compare shops — " + h(q ? q : "All products") + "</h1><p>" + h(periodTxt) + " · printed " + h(fmtD(new Date())) + " · green = best, red = weakest · money is in each shop's own currency and is never added together</p>" +
      "<table><thead><tr><th>Metric</th>" + shops.map(s => "<th>" + h(s.flag + " " + s.short) + "</th>").join("") + "<th>All shops</th></tr></thead><tbody>" + mrows + "</tbody></table>" +
      "<h2>Same product in every shop (top 30)</h2><table><thead><tr><th>Product</th><th>Total sold</th>" + shops.map(s => "<th>" + h(s.short) + "</th>").join("") + "</tr></thead><tbody>" + prow + "</tbody></table>" +
      "<div class=f>Each order counted once · * some sales have no price on record, so value is understated</div>" +
      "<script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>");
    w.document.close();
  };

  const hasAny = shops.some(sh => stats[sh.id] && stats[sh.id].sold > 0);

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 95, display: "flex", flexDirection: "column", background: "#f8fafc", fontFamily: "DM Sans,sans-serif" }}>
      {/* header */}
      <div style={{ padding: "14px 22px", borderBottom: "1px solid #e2e8f0", background: "white", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", flexShrink: 0 }}>
        <div style={{ width: 40, height: 40, borderRadius: 10, background: accent, color: "white", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19 }}>📊</div>
        <div style={{ flex: 1, minWidth: 180 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900, color: "#0f172a" }}>Compare shops</h2>
          <p style={{ margin: 0, fontSize: 11.5, color: "#64748b" }}>{shops.map(s => s.flag + " " + s.short).join("  ·  ")} · sales, despatch and returns side by side</p>
        </div>
        <button onClick={printPdf} disabled={!hasAny} style={{ ...chip(false), padding: "8px 14px", fontSize: 12.5 }}>🖨️ Print / PDF</button>
        <button onClick={exportCsv} disabled={!hasAny} style={{ ...chip(false), padding: "8px 14px", fontSize: 12.5 }}>⬆ Export CSV</button>
        <button onClick={onClose} style={{ ...chip(false), padding: "8px 14px", fontSize: 12.5 }}>✕ Close</button>
      </div>

      <div style={{ flex: 1, overflow: "auto", padding: "16px 22px 30px" }}>
        {/* filters */}
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
          {PERIODS.map(([k, l]) => <button key={k} onClick={() => setPeriod(k)} style={chip(period === k)}>{l}</button>)}
          {period === "custom" && (
            <>
              <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={{ padding: "4px 8px", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: 12, fontFamily: "inherit" }} />
              <span style={{ color: "#94a3b8", fontSize: 12 }}>to</span>
              <input type="date" value={to} onChange={e => setTo(e.target.value)} style={{ padding: "4px 8px", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: 12, fontFamily: "inherit" }} />
            </>
          )}
          <span style={{ width: 1, height: 20, background: "#e2e8f0", margin: "0 4px" }} />
          <div style={{ position: "relative" }}>
            <input list="cmp-products" value={query} onChange={e => setQuery(e.target.value)} placeholder="All products — or type / pick one"
              style={{ padding: "7px 28px 7px 12px", border: "1px solid " + (q ? accent : "#e2e8f0"), borderRadius: 10, fontSize: 12.5, fontFamily: "inherit", minWidth: 260, outline: "none" }} />
            {query && <span onClick={() => setQuery("")} style={{ position: "absolute", right: 9, top: 6, cursor: "pointer", color: "#94a3b8", fontSize: 14 }}>✕</span>}
            <datalist id="cmp-products">{productNames.slice(0, 200).map(n => <option key={n} value={n} />)}</datalist>
          </div>
        </div>

        {loading && <div style={{ ...card, marginBottom: 12, fontSize: 12.5, color: "#64748b" }}>⏳ Loading returns for every shop…</div>}
        {!loading && failed.length > 0 && (
          <div style={{ ...card, marginBottom: 12, fontSize: 12.5, color: "#b45309", background: "#fffbeb", borderColor: "#fde68a" }}>
            ⚠️ Returns could not be loaded for {failed.map(id => (shops.find(s => s.id === id) || {}).short || id).join(", ")} — return / refund figures for those shops may be incomplete.
          </div>
        )}
        <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 10 }}>
          % = share of that shop's units sold · money is shown in each shop's own currency and is never added across shops · green = best, red = weakest on that row
        </div>

        {!hasAny && !loading ? (
          <div style={{ ...card, textAlign: "center", padding: "50px 20px", color: "#64748b", fontSize: 13.5 }}>
            No sales found for {q ? "“" + query + "”" : "this period"} in any shop.
          </div>
        ) : (
          <>
            {/* shop headline cards */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 12, marginBottom: 14 }}>
              {shops.map((sh, i) => {
                const s = stats[sh.id] || {};
                return (
                  <div key={sh.id} style={{ ...card, borderTop: "4px solid " + colorOf(i) }}>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f172a" }}>{sh.flag} {sh.name}</div>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 6 }}>
                      <span style={{ fontSize: 30, fontWeight: 900, color: "#0f172a", lineHeight: 1 }}>{s.sold || 0}</span>
                      <span style={{ fontSize: 12, color: "#64748b" }}>units · {s.orders || 0} orders</span>
                      <span style={{ marginLeft: "auto", fontSize: 12, fontWeight: 800, color: colorOf(i), background: colorOf(i) + "18", borderRadius: 999, padding: "2px 9px" }}>{all.sold ? pctS(s.sold, all.sold) : "—"}</span>
                    </div>
                    <div style={{ display: "flex", gap: 12, marginTop: 10, fontSize: 11.5, color: "#475569", flexWrap: "wrap" }}>
                      <span>🚚 <b style={{ color: "#16a34a" }}>{pctS(s.despatched || 0, s.sold)}</b> despatched</span>
                      <span>↩️ <b style={{ color: pct(s.returned, s.sold) >= 30 ? "#dc2626" : pct(s.returned, s.sold) >= 10 ? "#f97316" : "#16a34a" }}>{pctS(s.returned || 0, s.sold)}</b> returned</span>
                      <span>💰 <b style={{ color: "#dc2626" }}>{pctS(s.refunded || 0, s.sold)}</b> refunded</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 6 }}>{money(sh, s.value || 0)}{s.unknown > 0 ? " · some prices missing" : ""}</div>
                  </div>
                );
              })}
            </div>

            {/* comparison table */}
            <div style={{ ...card, padding: 0, overflow: "hidden", marginBottom: 14 }}>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: 560 }}>
                  <thead>
                    <tr>
                      <th style={{ ...th, textAlign: "left" }}>Metric</th>
                      {shops.map((sh, i) => (
                        <th key={sh.id} style={{ ...th, borderBottom: "3px solid " + colorOf(i), color: "#0f172a" }}>{sh.flag} {sh.short}</th>
                      ))}
                      <th style={{ ...th, color: "#0f172a" }}>All shops</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.map((m, mi) => {
                      if (m.sec) return <tr key={mi}><td colSpan={shops.length + 2} style={{ padding: "7px 14px", fontSize: 10.5, fontWeight: 900, color: "#3730a3", background: "#eef2ff", textTransform: "uppercase", letterSpacing: "0.06em" }}>{m.sec}</td></tr>;
                      const rk = rank(m);
                      return (
                        <tr key={m.k}>
                          <td style={{ ...td, textAlign: "left", fontWeight: m.strong ? 800 : 600, color: "#0f172a" }}>{m.label}</td>
                          {shops.map(sh => {
                            const st = rk[sh.id];
                            return (
                              <td key={sh.id} style={{ ...td, fontWeight: m.strong || st ? 800 : 600, background: st === "best" ? "#dcfce7" : st === "worst" ? "#fee2e2" : "white", color: st === "best" ? "#166534" : st === "worst" ? "#991b1b" : "#374151" }}>
                                {m.show(stats[sh.id] || statsOf([]), sh)}
                              </td>
                            );
                          })}
                          <td style={{ ...td, background: "#f8fafc", fontWeight: 800, color: "#0f172a" }}>{m.all(all)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {shops.some(sh => (stats[sh.id] || {}).unknown > 0) && <div style={{ padding: "6px 14px", fontSize: 11, color: "#94a3b8" }}>* some sales have no price on record, so that shop's value is understated</div>}
            </div>

            {/* charts */}
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
              <div style={{ ...card, flex: "1 1 340px", minWidth: 300 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f172a" }}>Share of units sold</div>
                <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 10 }}>Which shop sold how much of the total</div>
                <div style={{ display: "flex", height: 22, borderRadius: 999, overflow: "hidden", background: "#f1f5f9" }}>
                  {shops.map((sh, i) => (stats[sh.id] || {}).sold > 0 ? <div key={sh.id} title={sh.short + ": " + stats[sh.id].sold + " (" + pctS(stats[sh.id].sold, all.sold) + ")"} style={{ width: pct(stats[sh.id].sold, all.sold) + "%", background: colorOf(i), minWidth: 4 }} /> : null)}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 12 }}>
                  {shops.map((sh, i) => (
                    <div key={sh.id} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: "#475569" }}>
                      <span style={{ width: 10, height: 10, borderRadius: 3, background: colorOf(i), flexShrink: 0 }} />
                      <span style={{ flex: 1 }}>{sh.flag} {sh.short}</span>
                      <b style={{ color: "#0f172a" }}>{(stats[sh.id] || {}).sold || 0}</b>
                      <b style={{ color: colorOf(i), width: 40, textAlign: "right" }}>{all.sold ? pctS((stats[sh.id] || {}).sold || 0, all.sold) : "—"}</b>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ ...card, flex: "2 1 420px", minWidth: 320 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f172a" }}>Where the orders ended up</div>
                <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 10 }}>Each bar = 100% of that shop's units sold</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {shops.map(sh => {
                    const s = stats[sh.id] || statsOf([]);
                    return (
                      <div key={sh.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span style={{ width: 90, fontSize: 12, fontWeight: 700, color: "#334155", flexShrink: 0 }}>{sh.flag} {sh.short}</span>
                        <div style={{ flex: 1, display: "flex", height: 20, borderRadius: 999, overflow: "hidden", background: "#f1f5f9" }}>
                          {Object.keys(STAGE).filter(k => (s.stages[k] || 0) > 0).map(k => (
                            <div key={k} title={STAGE[k][1] + ": " + s.stages[k] + " (" + pctS(s.stages[k], s.sold) + ")"} style={{ width: pct(s.stages[k], s.sold) + "%", background: STAGE[k][0], minWidth: 4 }} />
                          ))}
                        </div>
                        <span style={{ width: 70, textAlign: "right", fontSize: 11.5, color: "#64748b" }}>{s.sold} units</span>
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 12 }}>
                  {Object.keys(STAGE).map(k => (
                    <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "#475569" }}>
                      <span style={{ width: 10, height: 10, borderRadius: 3, background: STAGE[k][0] }} />{STAGE[k][1]}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div style={{ ...card, marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f172a" }}>Units sold per month</div>
                  <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 8 }}>Last 12 months with sales · one bar per shop</div>
                </div>
                <span style={{ marginLeft: "auto", display: "flex", gap: 12, flexWrap: "wrap" }}>
                  {shops.map((sh, i) => <span key={sh.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "#475569" }}><span style={{ width: 10, height: 10, borderRadius: 3, background: colorOf(i) }} />{sh.short}</span>)}
                </span>
              </div>
              {monthKeys.length === 0 ? <div style={{ fontSize: 12, color: "#94a3b8" }}>No dated sales.</div> : (
                <div style={{ overflowX: "auto" }}>
                  <div style={{ display: "flex", alignItems: "flex-end", gap: 14, height: 170, paddingTop: 18, minWidth: monthKeys.length * 70 }}>
                    {monthKeys.map(k => {
                      const [y, mo] = k.split("-");
                      return (
                        <div key={k} style={{ flex: 1, minWidth: 54, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
                          <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 130 }}>
                            {shops.map((sh, i) => {
                              const v = ((stats[sh.id] || {}).months || {})[k] || 0;
                              return (
                                <div key={sh.id} title={sh.short + " · " + MONTHS[+mo - 1] + " " + y + ": " + v + " units"} style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
                                  <span style={{ fontSize: 9.5, fontWeight: 800, color: "#0f172a", marginBottom: 2 }}>{v || ""}</span>
                                  <div style={{ width: 14, height: v ? Math.max(3, (v / maxMonth) * 104) : 0, background: colorOf(i), borderRadius: "4px 4px 1px 1px" }} />
                                </div>
                              );
                            })}
                          </div>
                          <span style={{ fontSize: 10, color: "#94a3b8", marginTop: 6, whiteSpace: "nowrap" }}>{MONTHS[+mo - 1]} {y.slice(2)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* product x shop */}
            <div style={{ ...card }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f172a" }}>Same product in every shop</div>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>Units sold · return rate (returned ÷ sold) in each shop · click a product to compare just that one</div>
                </div>
                <span style={{ marginLeft: "auto" }} />
                <button onClick={() => setProdSort("sold")} style={chip(prodSort === "sold")}>Most sold first</button>
                <button onClick={() => setProdSort("rate")} style={chip(prodSort === "rate")}>Highest return rate first</button>
              </div>
              <div style={{ overflowX: "auto", border: "1px solid #f1f5f9", borderRadius: 10 }}>
                <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: 560 }}>
                  <thead>
                    <tr>
                      <th style={{ ...th, textAlign: "left", padding: "8px 12px", fontSize: 10.5 }}>Product</th>
                      <th style={{ ...th, padding: "8px 12px", fontSize: 10.5 }}>Total</th>
                      {shops.map((sh, i) => <th key={sh.id} style={{ ...th, padding: "8px 12px", fontSize: 10.5, borderBottom: "3px solid " + colorOf(i), color: "#0f172a" }}>{sh.flag} {sh.short}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {shownProducts.map(r => (
                      <tr key={r.name} onClick={() => setQuery(r.name)} style={{ cursor: "pointer" }}
                        onMouseEnter={e => e.currentTarget.style.background = "#f8fafc"} onMouseLeave={e => e.currentTarget.style.background = "white"}>
                        <td style={{ ...td, textAlign: "left", padding: "8px 12px", fontWeight: 700, color: "#0f172a", textTransform: "uppercase", whiteSpace: "normal" }}>{r.name}</td>
                        <td style={{ ...td, padding: "8px 12px", fontWeight: 800, color: "#0f172a" }}>{r.total}</td>
                        {shops.map(sh => {
                          const p = r.by[sh.id];
                          if (!p) return <td key={sh.id} style={{ ...td, padding: "8px 12px", color: "#cbd5e1" }}>—</td>;
                          const rate = pct(p.returned, p.qty);
                          const rc = rate >= 30 ? "#dc2626" : rate >= 10 ? "#f97316" : "#16a34a";
                          return (
                            <td key={sh.id} style={{ ...td, padding: "8px 12px", fontWeight: 700 }}>
                              {p.qty}
                              <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 800, color: p.returned ? rc : "#cbd5e1" }}>{p.returned ? pctS(p.returned, p.qty) + " ret" : "0 ret"}</span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {productRows.length > 15 && (
                <div style={{ marginTop: 10, textAlign: "center" }}>
                  <button onClick={() => setShowAllProducts(v => !v)} style={chip(false)}>{showAllProducts ? "Show top 15 only" : "Show all " + productRows.length + " products"}</button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
