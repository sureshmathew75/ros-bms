import { useState, useMemo, useRef, useEffect } from "react";

/* ─────────────────────────────────────────────────────────────────────────
   PRODUCT SALES REPORT  (opened from Sales → "📦 By Product")
   Pick a product → every sale of it: who bought, when, how many, value.
   Reads the sales already loaded on the Sales page; changes nothing.
   Part / Final payments carry no items of their own (the Advance holds them),
   so they are not counted again — an order is counted once, on its first sale.
   ───────────────────────────────────────────────────────────────────────── */

export const localISO = (dt) => dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
export function parseDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2})$/);      // day first, with / or - (same rule as the rest of the app)
  if (m) { const y = +m[3]; return new Date(y < 50 ? 2000 + y : 1900 + y, +m[2] - 1, +m[1]); }
  return null;
}
export const fmtD = (d) => d ? String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + String(d.getFullYear()).slice(-2) : "—";
const cleanName = (n) => String(n || "").replace(/\(\s*x\s*\d+\s*\)\s*$/i, "").replace(/\s+/g, " ").trim().toUpperCase();
export const last10 = (p) => String(p || "").replace(/\D/g, "").slice(-10);

/* The product lines of one sale: [{ name, qty, price }]  (price = unit price, 0 when unknown) */
export function linesOf(s) {
  if (Array.isArray(s.saleLines) && s.saleLines.length) {
    return s.saleLines.map(l => ({ name: cleanName(l.name), qty: Number(l.qty) || 1, price: Number(l.price) || 0 })).filter(l => l.name);
  }
  let txt = String(s.item || "");
  if (txt.startsWith("__LINES__:")) { const i = txt.indexOf("\n"); txt = i >= 0 ? txt.slice(i + 1) : ""; }
  txt = txt.trim();
  if (!txt || /^(sale|advance|part payment|final payment)$/i.test(txt)) return [];
  if (/\(x\d+\)/i.test(txt)) {
    return txt.split(/\)\s*,\s*/).map(t => {
      const m = t.match(/^(.*?)\s*\(x(\d+)\)?\s*$/i);
      return m ? { name: cleanName(m[1]), qty: parseInt(m[2], 10) || 1, price: 0 } : { name: cleanName(t.replace(/\)\s*$/, "")), qty: 1, price: 0 };
    }).filter(l => l.name);
  }
  return [{ name: cleanName(txt), qty: parseFloat(s.qty) || 1, price: 0 }];
}

/* ── Sale dates ──────────────────────────────────────────────────────────
   Some older sales have their date written month/day (e.g. 3/28/2026) instead of day/month, which a plain
   day-first reader pushes into 2027–2028. The invoice number carries the tax year (same rule as the dashboard:
   ROS34827 → last digit 7 → year 2026/27), so we read the date the way that lands INSIDE that tax year. */
const invoiceFY = (id) => {
  const m = String(id || "").match(/^[A-Z]{2,4}(\d{4})(\d)$/);
  if (!m) return null;
  const nowY = new Date().getFullYear();
  let endY = Math.floor(nowY / 10) * 10 + +m[2];
  if (endY - nowY > 5) endY -= 10;
  if (nowY - endY > 5) endY += 10;
  return endY - 1;                                   // tax year start, e.g. 2026 for 2026/27
};
const fyOfDate = (d) => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1);
const mkDate = (y, mo, d) => { const x = new Date(y, mo - 1, d); return x.getFullYear() === y && x.getMonth() === mo - 1 && x.getDate() === d ? x : null; };
function dateCandidates(raw) {
  const s = String(raw == null ? "" : raw).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) { const d = mkDate(+m[1], +m[2], +m[3]); return d ? [d] : []; }
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2}|\d{4})$/);
  if (!m) return [];
  const y = m[3].length === 2 ? (+m[3] < 50 ? 2000 + +m[3] : 1900 + +m[3]) : +m[3];
  const a = +m[1], b = +m[2], out = [];
  const dm = mkDate(y, b, a); if (dm) out.push(dm);                         // day / month  (the app's rule)
  const md = a !== b ? mkDate(y, a, b) : null; if (md) out.push(md);        // month / day
  return out;
}
/* → { d: Date|null, how: "ok" | "swapped" | "outside" | "none" } */
export function resolveSaleDateInfo(s) {
  const c = dateCandidates(s && s.date);
  if (!c.length) return { d: null, how: "none" };
  const fy = invoiceFY(s && s.id);
  if (fy == null) return { d: c[0], how: "ok" };
  const i = c.findIndex(x => fyOfDate(x) === fy);
  if (i === 0) return { d: c[0], how: "ok" };
  if (i > 0) return { d: c[i], how: "swapped" };
  return { d: c[0], how: "outside" };                                       // date is outside the invoice's tax year — kept as written
}
export const resolveSaleDate = (s) => resolveSaleDateInfo(s).d;

/* Every line of every order (counted once per order). Pure function — also used by the Compare-shops view. */
export function buildOrderLines(sales, returns, inferType, getGroup) {
  const out = [];
  const toOrder = {};                                  // any payment's id -> the sale that holds the order's items
  const ORDER_RET = ["RTRN REQSTD", "RETRN RCVD", "RETURN RQSTD", "RETURN RCVD", "REFUNDED", "EXCHANGED", "RETURN_RECEIVED", "EXCHANGE_REFUND"];
  (sales || []).forEach(s => {
    const type = inferType ? inferType(s) : "FULL";
    const grp = getGroup ? (getGroup(s) || [s]) : [s];
    if ((type === "PART" || type === "FINAL") && grp.some(x => x.id !== s.id && inferType && inferType(x) === "ADVANCE")) return;
    const lines = linesOf(s);
    if (!lines.length) return;
    grp.forEach(x => { toOrder[x.id] = s.id; });
    toOrder[s.id] = s.id;
  });
  const retsBy = {};
  (returns || []).forEach(r => {
    if (!r || !r.saleId || String(r.status || "").toUpperCase() === "RETURN_EXPIRED") return;
    const k = toOrder[r.saleId] || r.saleId;
    (retsBy[k] || (retsBy[k] = [])).push(r);
  });
  (sales || []).forEach(s => {
    const type = inferType ? inferType(s) : "FULL";
    const grp = getGroup ? (getGroup(s) || [s]) : [s];
    if ((type === "PART" || type === "FINAL") && grp.some(x => x.id !== s.id && inferType && inferType(x) === "ADVANCE")) return;
    const lines = linesOf(s);
    if (!lines.length) return;
    const received = grp.length > 1 ? grp.reduce((a, x) => a + (Number(x.amount) || 0), 0) : (Number(s.amount) || 0);
    const d = resolveSaleDate(s);
    // Despatch date: this sale's own, else any payment of the same order (the parcel goes out once for the whole order)
    const sentRaw = s.sentDate || (grp.find(x => x.sentDate) || {}).sentDate || "";
    const sent = parseDate(sentRaw);
    const status = String(s.ful || s.status || "PENDING").toUpperCase();
    // Order-level outcome (looks at every payment of the order and at any linked return case)
    const sts = grp.map(x => String(x.ful || x.status || "PENDING").toUpperCase());
    const rets = retsBy[s.id] || [];
    const refunded = sts.includes("REFUNDED") || rets.some(r => ["REFUNDED", "EXCHANGE_REFUND"].includes(r.status));
    const exchanged = !refunded && (sts.includes("EXCHANGED") || rets.some(r => r.status === "EXCHANGED"));
    const returned = refunded || exchanged || sts.some(x => ORDER_RET.includes(x)) || rets.length > 0;
    const refundValue = refunded
      ? (grp.reduce((a, x) => a + Math.max(Number(x.adjAmt) || 0, Number(x.refundAmt) || 0), 0) || rets.reduce((a, r) => a + (Number(r.refundAmount) || 0), 0))
      : 0;
    const despatched = !!(sent || grp.some(x => x.sentDate || x.trackingNo) || sts.some(x => x && x !== "PENDING"));
    lines.forEach(l => {
      const value = l.price > 0 ? l.price * l.qty : (lines.length === 1 ? received : 0);
      out.push({
        key: s.id + "|" + l.name, id: s.id, date: d, sent, customer: s.customer || "—", phone: s.phone || s.contact || "",
        product: l.name, qty: l.qty, value, known: value > 0, received, multi: lines.length > 1,
        kind: type, status, pay: s.pay || "",
        refunded, exchanged, returned, despatched, refundValue,
        // The state shown in the order-journey bar (one per line)
        stage: refunded ? "refunded" : exchanged ? "exchanged" : returned ? "returning" : despatched ? "despatched" : "awaiting",
      });
    });
  });
  return out;
}

const PERIODS = [["lifetime", "Lifetime"], ["year", "This year"], ["month", "This month"], ["custom", "Custom dates"]];

export default function ProductSalesReport({ sales = [], returns = [], shop, shopId, fmt, accent = "#059669", inferType, getGroup, onClose }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("");          // exact product chosen from the list ("" = use the typed text)
  const [period, setPeriod] = useState("lifetime");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [hideRefunded, setHideRefunded] = useState(false);
  const [newestFirst, setNewestFirst] = useState(true);
  const [open, setOpen] = useState(false);
  const [showDash, setShowDash] = useState(true);
  const [isAll, setIsAll] = useState(false);          // "All products" chosen
  const [patSort, setPatSort] = useState("sold");     // pattern table: "sold" | "rate"
  const boxRef = useRef(null);
  // Close the suggestion list when clicking anywhere else, or pressing Esc, so it never covers the report
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const money = (n) => (fmt ? fmt(shopId, Number(n) || 0) : (shop?.symbol || "") + (Number(n) || 0).toLocaleString());

  /* Every line of every order (counted once per order) */
  const allLines = useMemo(() => buildOrderLines(sales, returns, inferType, getGroup), [sales, returns]);

  /* Product list for the picker: name → qty sold, newest sale first when counts tie */
  const products = useMemo(() => {
    const m = {};
    allLines.forEach(l => { const p = m[l.product] || (m[l.product] = { name: l.product, qty: 0, orders: 0 }); p.qty += l.qty; p.orders += 1; });
    return Object.values(m).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  }, [allLines]);

  const q = isAll ? "ALL PRODUCTS" : (picked || query).trim().toUpperCase();
  const label = isAll ? "All products" : (picked || q);
  const suggestions = useMemo(
    () => (open ? products.filter(p => !q || p.name.includes(q)).slice(0, 12) : []),
    [products, q, open]
  );

  /* Period window */
  const win = useMemo(() => {
    const now = new Date();
    if (period === "month") return { a: new Date(now.getFullYear(), now.getMonth(), 1), b: new Date(now.getFullYear(), now.getMonth() + 1, 0) };
    if (period === "year") { const y = now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear(); return { a: new Date(y, 3, 1), b: new Date(y + 1, 2, 31) }; }
    if (period === "custom") return { a: from ? parseDate(from) : null, b: to ? parseDate(to) : null };
    return { a: null, b: null };
  }, [period, from, to]);

  const rows = useMemo(() => {
    if (!q) return [];
    let r = allLines.filter(l => (isAll || (picked ? l.product === picked : l.product.includes(q))));
    r = r.filter(l => !(hideRefunded && (l.refunded || l.exchanged)));
    r = r.filter(l => {
      if (win.a && (!l.date || l.date < win.a)) return false;
      if (win.b && (!l.date || l.date > win.b)) return false;
      return true;
    });
    const t = (l) => (l.date ? l.date.getTime() : 0);
    return r.sort((a, b) => (newestFirst ? t(b) - t(a) : t(a) - t(b)) || String(b.id).localeCompare(String(a.id)));
  }, [allLines, q, picked, hideRefunded, win, newestFirst]);

  const totals = useMemo(() => {
    const cust = new Set(rows.map(r => last10(r.phone) || r.customer.toLowerCase()));
    const dates = rows.map(r => r.date).filter(Boolean).sort((a, b) => a - b);
    return {
      qty: rows.reduce((a, r) => a + r.qty, 0), orders: new Set(rows.map(r => r.id)).size, customers: cust.size,
      value: rows.reduce((a, r) => a + r.value, 0), unknown: rows.filter(r => !r.known).length,
      first: dates[0] || null, last: dates[dates.length - 1] || null,
    };
  }, [rows]);
  /* Dashboard numbers (per order line of the chosen product) */
  const dash = useMemo(() => {
    const c = { sold: 0, despatched: 0, awaiting: 0, returned: 0, returnedQty: 0, refunded: 0, exchanged: 0, returning: 0, refundValue: 0, keptQty: 0 };
    const seenRefund = new Set();
    const months = {}, byProduct = {}, byCust = {};
    rows.forEach(r => {
      c.sold += r.qty;
      if (r.stage === "despatched" || r.stage === "returning" || r.stage === "refunded" || r.stage === "exchanged") { if (r.despatched) c.despatched += r.qty; }
      if (r.stage === "awaiting") c.awaiting += r.qty;
      if (r.returned) { c.returnedQty += r.qty; }
      if (r.refunded) { c.refunded += r.qty; if (!seenRefund.has(r.id)) { seenRefund.add(r.id); c.refundValue += r.refundValue; } }
      if (r.exchanged) c.exchanged += r.qty;
      if (r.stage === "returning") c.returning += r.qty;
      const mk = r.date ? r.date.getFullYear() + "-" + String(r.date.getMonth() + 1).padStart(2, "0") : "";
      if (mk) { const m = months[mk] || (months[mk] = { qty: 0, back: 0 }); m.qty += r.qty; if (r.refunded || r.exchanged) m.back += r.qty; }
      const pr = byProduct[r.product] || (byProduct[r.product] = { name: r.product, qty: 0, despatched: 0, awaiting: 0, returned: 0, refunded: 0, exchanged: 0 });
      pr.qty += r.qty; if (r.despatched) pr.despatched += r.qty; if (r.stage === "awaiting") pr.awaiting += r.qty; if (r.returned) pr.returned += r.qty; if (r.refunded) pr.refunded += r.qty; if (r.exchanged) pr.exchanged += r.qty;
      const ck = last10(r.phone) || r.customer.toLowerCase();
      const cu = byCust[ck] || (byCust[ck] = { name: r.customer, qty: 0, orders: new Set() }); cu.qty += r.qty; cu.orders.add(r.id);
    });
    c.keptQty = c.sold - c.refunded;
    const monthList = Object.keys(months).sort().slice(-12).map(k => {
      const [y, m] = k.split("-");
      return { key: k, label: ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][+m - 1] + " " + y.slice(2), ...months[k] };
    });
    const stages = ["despatched", "awaiting", "returning", "exchanged", "refunded"].map(k => ({ k, qty: rows.filter(r => r.stage === k).reduce((a, r) => a + r.qty, 0) }));
    return {
      ...c, monthList, stages,
      topProducts: Object.values(byProduct).sort((a, b) => b.qty - a.qty).slice(0, 6),
      allProducts: Object.values(byProduct),
      topCustomers: Object.values(byCust).sort((a, b) => b.qty - a.qty || b.orders.size - a.orders.size).slice(0, 6),
    };
  }, [rows]);

  const matchedNames = useMemo(() => Array.from(new Set(rows.map(r => r.product))), [rows]);

  const exportCsv = () => {
    const esc = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const head = ["Date", "Despatch date", "Invoice", "Customer", "Phone", "Product", "Qty", "Value", "Payment type", "Status", "Paid to"];
    const body = rows.map(r => [fmtD(r.date), r.sent ? fmtD(r.sent) : "", r.id, r.customer, r.phone, r.product, r.qty, r.known ? r.value : "", r.kind, r.status, r.pay]);
    const csv = "\uFEFF" + [head, ...body].map(l => l.map(esc).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "product-sales-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) + "-" + localISO(new Date()) + ".csv";
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  };

  const printPdf = () => {
    const h = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const periodTxt = period === "custom" ? ((from || "…") + " to " + (to || "…")) : (PERIODS.find(x => x[0] === period) || [0, ""])[1];
    const many = matchedNames.length > 1;
    const body = rows.map(r => "<tr>" +
      "<td>" + h(fmtD(r.date)) + "</td><td>" + (r.sent ? h(fmtD(r.sent)) : "—") + "</td>" +
      "<td class=m>" + h(r.id) + "</td><td class=b>" + h(r.customer) + "</td><td>" + h(r.phone || "—") + "</td>" +
      (many ? "<td>" + h(r.product) + "</td>" : "") +
      "<td class=r>" + h(r.qty) + "</td><td class=r>" + (r.known ? h(money(r.value)) : "—") + "</td>" +
      "<td>" + h((kindStyle[r.kind] || kindStyle.FULL)[1]) + "</td><td>" + h(r.status) + "</td></tr>").join("");
    const w = window.open("", "_blank", "width=1000,height=750");
    if (!w) { alert("Please allow pop-ups for this site to print the report."); return; }
    w.document.write("<!DOCTYPE html><html><head><meta charset='utf-8'><title>Sales by Product — " + h(label) + "</title><style>" +
      "@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;color:#1e293b;margin:0;padding:18px}" +
      "h1{margin:0;font-size:18px}p{margin:3px 0;font-size:12px;color:#64748b}" +
      ".st{display:flex;gap:10px;margin:14px 0}.st div{flex:1;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;background:#f8fafc}" +
      ".st b{display:block;font-size:9px;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em}.st span{font-size:16px;font-weight:800}.st i{display:block;font-size:10px;color:#64748b;font-style:normal;margin-top:1px}" +
      "table{width:100%;border-collapse:collapse;font-size:11px}th{background:#f1f5f9;text-align:left;padding:6px 8px;font-size:9.5px;text-transform:uppercase;letter-spacing:.04em;color:#475569;border-bottom:2px solid #cbd5e1}" +
      "td{padding:6px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top}tr{page-break-inside:avoid}.r{text-align:right}.m{font-family:monospace;font-weight:700}.b{font-weight:700;text-transform:uppercase}" +
      ".f{margin-top:12px;font-size:10px;color:#94a3b8;text-align:right}@media print{button{display:none}}</style></head><body>" +
      "<h1>Sales by Product — " + h(label) + "</h1>" +
      "<p>" + h(shop?.name || "") + " · " + h(periodTxt) + (hideRefunded ? " · refunded/exchanged hidden" : "") + " · printed " + h(fmtD(new Date())) + "</p>" +
      (many ? "<p>Products included: " + h(matchedNames.join(" · ")) + "</p>" : "") +
      "<div class=st><div><b>Quantity sold</b><span>" + totals.qty + "</span></div><div><b>Orders</b><span>" + totals.orders + "</span></div><div><b>Customers</b><span>" + totals.customers + "</span></div><div><b>Value</b><span>" + h(money(totals.value)) + "</span></div><div><b>First sale</b><span>" + h(fmtD(totals.first)) + "</span></div><div><b>Latest sale</b><span>" + h(fmtD(totals.last)) + "</span></div></div>" +
      "<div class=st><div><b>Despatched</b><span>" + dash.despatched + "</span><i>" + pctS(dash.despatched, dash.sold) + " of sold</i></div><div><b>Awaiting despatch</b><span>" + dash.awaiting + "</span><i>" + pctS(dash.awaiting, dash.sold) + " of sold</i></div><div><b>Returned</b><span>" + dash.returnedQty + "</span><i>" + pctS(dash.returnedQty, dash.sold) + " of sold</i></div><div><b>Refunded</b><span>" + dash.refunded + (dash.refunded ? " · " + h(money(dash.refundValue)) : "") + "</span><i>" + pctS(dash.refunded, dash.sold) + " of sold</i></div><div><b>Exchanged</b><span>" + dash.exchanged + "</span><i>" + pctS(dash.exchanged, dash.sold) + " of sold</i></div><div><b>Kept by customers</b><span>" + dash.keptQty + "</span><i>" + pctS(dash.keptQty, dash.sold) + " of sold</i></div></div>" +
      "<table><thead><tr><th>Date</th><th>Despatched</th><th>Invoice</th><th>Customer</th><th>Phone</th>" + (many ? "<th>Product</th>" : "") + "<th class=r>Qty</th><th class=r>Value</th><th>Payment</th><th>Status</th></tr></thead><tbody>" + body + "</tbody></table>" +
      "<div class=f>Each order counted once · value shown only where a price is on record</div>" +
      "<script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>");
    w.document.close();
  };

  const th = { padding: "10px 14px", fontSize: 11, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", background: "#f8fafc", borderBottom: "1px solid #e2e8f0", whiteSpace: "nowrap", textAlign: "left", position: "sticky", top: 0 };
  const td = { padding: "10px 14px", fontSize: 12.5, color: "#374151", borderBottom: "1px solid #f1f5f9", verticalAlign: "top" };
  const chip = (on) => ({ padding: "5px 12px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", border: "1px solid " + (on ? accent : "#e2e8f0"), background: on ? accent + "18" : "white", color: on ? accent : "#64748b" });
  const pct = (n, of) => (of > 0 ? Math.round((n / of) * 100) : 0);
  const pctS = (n, of) => (of > 0 && n > 0 && Math.round((n / of) * 100) === 0 ? "<1%" : pct(n, of) + "%");
  const card = (icon, label, value, sub, color, bg, pc) => (
    <div style={{ padding: "13px 15px", borderRadius: 14, background: "white", border: "1px solid #e2e8f0", borderTop: "4px solid " + color, boxShadow: "0 2px 10px rgba(15,23,42,0.05)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <span style={{ width: 28, height: 28, borderRadius: 8, background: bg, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 15 }}>{icon}</span>
        <span style={{ fontSize: 10.5, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</span>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 28, fontWeight: 900, color: "#0f172a", lineHeight: 1.05 }}>{value}</span>
        {pc && <span title={pc + " of units sold"} style={{ fontSize: 12.5, fontWeight: 800, color: color, background: bg, borderRadius: 999, padding: "2px 8px" }}>{pc}</span>}
      </div>
      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 5, minHeight: 16 }}>{sub}</div>
    </div>
  );
  const pcs = (n, of) => (n > 0 && of > 0 ? <span style={{ fontSize: 10.5, fontWeight: 700, color: "#94a3b8", marginLeft: 5 }}>{pctS(n, of)}</span> : null);
  const panel = (title, note, body) => (
    <div style={{ flex: "1 1 320px", minWidth: 300, padding: "14px 16px", borderRadius: 14, background: "white", border: "1px solid #e2e8f0", boxShadow: "0 2px 10px rgba(15,23,42,0.05)" }}>
      <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f172a" }}>{title}</div>
      {note && <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 10 }}>{note}</div>}
      {!note && <div style={{ height: 10 }} />}
      {body}
    </div>
  );
  const STAGE = { despatched: ["#16a34a", "Despatched"], awaiting: ["#f59e0b", "Awaiting despatch"], returning: ["#f97316", "Return in progress"], exchanged: ["#7c3aed", "Exchanged"], refunded: ["#dc2626", "Refunded"] };
  const maxM = Math.max(1, ...dash.monthList.map(m => m.qty));
  const maxP = Math.max(1, ...(matchedNames.length > 1 ? dash.topProducts : dash.topCustomers).map(x => x.qty));
  const dashboard = (
    <div style={{ padding: "16px 22px 6px", background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, fontWeight: 900, color: "#0f172a" }}>Dashboard</span>
        <span style={{ fontSize: 11.5, color: "#64748b" }}>
          {isAll ? "All " + matchedNames.length + " products" : matchedNames.length > 1 ? matchedNames.length + " products containing “" + q + "”" : (matchedNames[0] || q)} · {dash.sold} sold across {totals.orders} order{totals.orders !== 1 ? "s" : ""}
        </span>
        <span style={{ marginLeft: "auto" }} />
        <span style={{ fontSize: 11, color: "#94a3b8" }}>% = share of units sold</span>
        <span style={{ fontSize: 11.5, color: "#64748b" }}>
          {totals.customers} customer{totals.customers !== 1 ? "s" : ""} · {fmtD(totals.first)} → {fmtD(totals.last)}
        </span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginBottom: 12 }}>
        {card("🛒", "Sold", dash.sold, money(totals.value) + (totals.unknown > 0 ? " · some prices missing" : ""), accent, accent + "18")}
        {card("🚚", "Despatched", dash.despatched, "of units sold", "#16a34a", "#dcfce7", pctS(dash.despatched, dash.sold))}
        {card("⏳", "Awaiting despatch", dash.awaiting, dash.awaiting ? "paid, not sent yet" : "nothing waiting", "#f59e0b", "#fef3c7", pctS(dash.awaiting, dash.sold))}
        {card("↩️", "Returned", dash.returnedQty, dash.returning ? dash.returning + " still in progress" : (dash.returnedQty ? "all cases closed" : "no returns"), "#f97316", "#ffedd5", pctS(dash.returnedQty, dash.sold))}
        {card("💰", "Refunded", dash.refunded, dash.refunded ? money(dash.refundValue) + " paid back" + (totals.unknown === 0 && totals.value > 0 ? " · " + pctS(dash.refundValue, totals.value) + " of sales value" : "") : "no refunds", "#dc2626", "#fee2e2", pctS(dash.refunded, dash.sold))}
        {card("🔄", "Exchanged", dash.exchanged, dash.exchanged ? "replaced for the customer" : "no exchanges", "#7c3aed", "#ede9fe", pctS(dash.exchanged, dash.sold))}
        {card("✅", "Kept by customers", dash.keptQty, "sold − refunded", "#0ea5e9", "#e0f2fe", pctS(dash.keptQty, dash.sold))}
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        {panel("Order journey", "Where every unit sold ended up", (
          <div>
            <div style={{ display: "flex", height: 22, borderRadius: 999, overflow: "hidden", background: "#f1f5f9" }}>
              {dash.stages.filter(x => x.qty > 0).map(x => (
                <div key={x.k} title={STAGE[x.k][1] + ": " + x.qty} style={{ width: pct(x.qty, dash.sold) + "%", background: STAGE[x.k][0], minWidth: 4 }} />
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "7px 14px", marginTop: 12 }}>
              {dash.stages.map(x => (
                <div key={x.k} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: "#475569" }}>
                  <span style={{ width: 10, height: 10, borderRadius: 3, background: STAGE[x.k][0], flexShrink: 0 }} />
                  <span style={{ flex: 1 }}>{STAGE[x.k][1]}</span>
                  <b style={{ color: "#0f172a" }}>{x.qty}</b>
                  <span style={{ color: STAGE[x.k][0], fontWeight: 800, width: 38, textAlign: "right" }}>{pctS(x.qty, dash.sold)}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
        {panel("Sold per month", "Units sold each month and its % of total · red part = refunded / exchanged later", (
          dash.monthList.length === 0 ? <div style={{ fontSize: 12, color: "#94a3b8" }}>No dated sales.</div> : (
            <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 130, paddingTop: 16 }}>
              {dash.monthList.map(m => (
                <div key={m.key} title={m.label + ": " + m.qty + " sold (" + pctS(m.qty, dash.sold) + ")" + (m.back ? ", " + m.back + " refunded/exchanged (" + pctS(m.back, m.qty) + ")" : "")}
                  style={{ flex: 1, minWidth: 18, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
                  <span style={{ fontSize: 10.5, fontWeight: 800, color: "#0f172a", marginBottom: 3 }}>{m.qty}</span>
                  <div style={{ width: "100%", maxWidth: 34, height: Math.max(4, (m.qty / maxM) * 84) + "px", borderRadius: "5px 5px 2px 2px", overflow: "hidden", display: "flex", flexDirection: "column-reverse", background: accent }}>
                    {m.back > 0 && <div style={{ height: (m.back / m.qty) * 100 + "%", background: "#dc2626" }} />}
                  </div>
                  <span style={{ fontSize: 9.5, color: "#94a3b8", marginTop: 5, whiteSpace: "nowrap" }}>{m.label}</span>
                  <span title="share of all units sold" style={{ fontSize: 9.5, fontWeight: 800, color: accent, whiteSpace: "nowrap" }}>{pctS(m.qty, dash.sold)}</span>
                </div>
              ))}
            </div>
          )
        ))}
        {panel(matchedNames.length > 1 ? "Top products" : "Top customers", matchedNames.length > 1 ? "Units sold and % of all sales, highest first" : "Who bought the most, and % of all sales", (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {(matchedNames.length > 1 ? dash.topProducts : dash.topCustomers).map(x => (
              <div key={x.name}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#334155", marginBottom: 3, gap: 8 }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textTransform: "uppercase", fontWeight: 600 }}>{x.name}</span>
                  <span style={{ whiteSpace: "nowrap" }}><b style={{ color: "#0f172a" }}>{x.qty}</b> <span style={{ color: accent, fontWeight: 800, marginLeft: 4 }}>{pctS(x.qty, dash.sold)}</span></span>
                </div>
                <div style={{ height: 7, borderRadius: 999, background: "#f1f5f9" }}>
                  <div style={{ width: (x.qty / maxP) * 100 + "%", height: "100%", borderRadius: 999, background: accent }} />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      {matchedNames.length > 1 && (
        <div style={{ padding: "14px 16px", borderRadius: 14, background: "white", border: "1px solid #e2e8f0", boxShadow: "0 2px 10px rgba(15,23,42,0.05)", marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f172a" }}>Sales &amp; return pattern by product</div>
              <div style={{ fontSize: 11, color: "#94a3b8" }}>% in each column = share of that product’s units sold · Return rate = returned ÷ sold · click a product to open only that one</div>
            </div>
            <span style={{ marginLeft: "auto" }} />
            <button onClick={() => setPatSort("sold")} style={chip(patSort === "sold")}>Most sold first</button>
            <button onClick={() => setPatSort("rate")} style={chip(patSort === "rate")}>Highest return rate first</button>
          </div>
          <div style={{ maxHeight: 340, overflow: "auto", border: "1px solid #f1f5f9", borderRadius: 10 }}>
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: 900 }}>
              <thead><tr>
                {["Product", "Sold", "Share of sales", "Despatched", "Awaiting", "Returned", "Refunded", "Exchanged", "Return rate"].map((h2, i) => (
                  <th key={h2} style={{ ...th, textAlign: i === 0 ? "left" : "right", padding: "8px 12px", fontSize: 10.5 }}>{h2}</th>
                ))}
              </tr></thead>
              <tbody>
                {[...dash.allProducts].sort((a, b) => patSort === "rate"
                  ? (b.returned / b.qty) - (a.returned / a.qty) || b.qty - a.qty
                  : b.qty - a.qty || a.name.localeCompare(b.name)).map(pr => {
                  const rate = pct(pr.returned, pr.qty);
                  const rc = rate >= 30 ? "#dc2626" : rate >= 10 ? "#f97316" : "#16a34a";
                  const c2 = { ...td, textAlign: "right", padding: "8px 12px", fontWeight: 600 };
                  return (
                    <tr key={pr.name} onClick={() => { setIsAll(false); setPicked(pr.name); setQuery(pr.name); }} style={{ cursor: "pointer" }}
                      onMouseEnter={e => e.currentTarget.style.background = "#f8fafc"} onMouseLeave={e => e.currentTarget.style.background = "white"}>
                      <td style={{ ...td, padding: "8px 12px", fontWeight: 700, color: "#0f172a", textTransform: "uppercase" }}>{pr.name}</td>
                      <td style={{ ...c2, fontWeight: 800, color: "#0f172a" }}>{pr.qty}</td>
                      <td style={{ ...c2, color: accent, fontWeight: 800 }}>{pctS(pr.qty, dash.sold)}</td>
                      <td style={{ ...c2, color: "#16a34a" }}>{pr.despatched}{pcs(pr.despatched, pr.qty)}</td>
                      <td style={{ ...c2, color: pr.awaiting ? "#d97706" : "#cbd5e1" }}>{pr.awaiting || "—"}{pcs(pr.awaiting, pr.qty)}</td>
                      <td style={{ ...c2, color: pr.returned ? "#ea580c" : "#cbd5e1" }}>{pr.returned || "—"}{pcs(pr.returned, pr.qty)}</td>
                      <td style={{ ...c2, color: pr.refunded ? "#dc2626" : "#cbd5e1" }}>{pr.refunded || "—"}{pcs(pr.refunded, pr.qty)}</td>
                      <td style={{ ...c2, color: pr.exchanged ? "#7c3aed" : "#cbd5e1" }}>{pr.exchanged || "—"}{pcs(pr.exchanged, pr.qty)}</td>
                      <td style={{ ...c2, minWidth: 130 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end" }}>
                          <div style={{ width: 60, height: 6, borderRadius: 999, background: "#f1f5f9" }}><div style={{ width: Math.min(100, rate) + "%", height: "100%", borderRadius: 999, background: rc }} /></div>
                          <b style={{ color: rc, width: 34, textAlign: "right" }}>{rate}%</b>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {(() => {
                  const T = dash.allProducts.reduce((a, x) => ({ qty: a.qty + x.qty, d: a.d + x.despatched, w: a.w + x.awaiting, r: a.r + x.returned, f: a.f + x.refunded, e: a.e + x.exchanged }), { qty: 0, d: 0, w: 0, r: 0, f: 0, e: 0 });
                  const rate = pct(T.r, T.qty);
                  const rc = rate >= 30 ? "#dc2626" : rate >= 10 ? "#f97316" : "#16a34a";
                  const c3 = { ...td, textAlign: "right", padding: "9px 12px", fontWeight: 800, background: "#f8fafc", borderTop: "2px solid #e2e8f0", color: "#0f172a" };
                  return (
                    <tr>
                      <td style={{ ...c3, textAlign: "left" }}>ALL PRODUCTS</td>
                      <td style={c3}>{T.qty}</td>
                      <td style={c3}>100%</td>
                      <td style={c3}>{T.d}{pcs(T.d, T.qty)}</td>
                      <td style={c3}>{T.w || "—"}{pcs(T.w, T.qty)}</td>
                      <td style={c3}>{T.r || "—"}{pcs(T.r, T.qty)}</td>
                      <td style={c3}>{T.f || "—"}{pcs(T.f, T.qty)}</td>
                      <td style={c3}>{T.e || "—"}{pcs(T.e, T.qty)}</td>
                      <td style={{ ...c3, color: rc }}>{rate}%</td>
                    </tr>
                  );
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );

  const kindStyle = { FULL: ["#16a34a", "Full"], ADVANCE: ["#2563eb", "Advance"], PART: ["#f97316", "Part"], FINAL: ["#ec4899", "Final"] };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 95, display: "flex", flexDirection: "column", background: "white", fontFamily: "DM Sans,sans-serif" }}>
      {/* header */}
      <div style={{ padding: "14px 22px", borderBottom: "1px solid #e2e8f0", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", flexShrink: 0 }}>
        <div style={{ width: 40, height: 40, borderRadius: 10, background: accent, color: "white", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19 }}>📦</div>
        <div style={{ flex: 1, minWidth: 180 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900, color: "#0f172a" }}>Sales by Product</h2>
          <p style={{ margin: 0, fontSize: 11.5, color: "#64748b" }}>{shop?.name || ""} · who bought it, when, how many</p>
        </div>
        <button onClick={printPdf} disabled={!rows.length} title="Opens the print window — choose 'Save as PDF' as the printer"
          style={{ padding: "8px 14px", borderRadius: 9, border: "1px solid #e2e8f0", background: "white", color: rows.length ? "#374151" : "#cbd5e1", fontWeight: 700, fontSize: 13, cursor: rows.length ? "pointer" : "not-allowed", fontFamily: "inherit" }}>
          🖨️ Print / PDF
        </button>
        <button onClick={exportCsv} disabled={!rows.length}
          style={{ padding: "8px 14px", borderRadius: 9, border: "1px solid #e2e8f0", background: "white", color: rows.length ? "#374151" : "#cbd5e1", fontWeight: 700, fontSize: 13, cursor: rows.length ? "pointer" : "not-allowed", fontFamily: "inherit" }}>
          ⬆ Export CSV
        </button>
        <button onClick={onClose} style={{ padding: "8px 14px", borderRadius: 9, border: "1px solid #e2e8f0", background: "white", color: "#374151", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>✕ Close</button>
      </div>

      {/* controls */}
      <div style={{ padding: "14px 22px 10px", display: "flex", flexDirection: "column", gap: 10, flexShrink: 0 }}>
        <div ref={boxRef} style={{ position: "relative", maxWidth: 560 }}>
          <input autoFocus value={isAll ? "All products" : (picked || query)}
            onChange={e => { setIsAll(false); setPicked(""); setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={e => { if (e.key === "Enter") setOpen(false); }}
            placeholder="🔍 Type a product name — e.g. Ladies Topper, Side Bangs…"
            style={{ width: "100%", boxSizing: "border-box", padding: "11px 14px", borderRadius: 10, border: "1.5px solid " + accent, fontSize: 14, fontFamily: "inherit", outline: "none" }} />
          {(isAll || picked || query) && (
            <button onClick={() => { setIsAll(false); setPicked(""); setQuery(""); setOpen(true); }} title="Clear"
              style={{ position: "absolute", right: 10, top: 9, border: "none", background: "transparent", fontSize: 18, color: "#94a3b8", cursor: "pointer" }}>×</button>
          )}
          {open && (
            <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 10, background: "white", border: "1px solid #e2e8f0", borderRadius: 10, boxShadow: "0 10px 28px rgba(15,23,42,0.16)", maxHeight: 300, overflowY: "auto" }}>
              <div onClick={() => { setIsAll(true); setPicked(""); setQuery(""); setOpen(false); }}
                style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "10px 14px", fontSize: 13, cursor: "pointer", borderBottom: "2px solid #e2e8f0", background: accent + "10" }}>
                <span style={{ fontWeight: 800, color: accent }}>📦 All products</span>
                <span style={{ color: "#64748b", fontSize: 11.5, whiteSpace: "nowrap" }}>{products.length} products · see the whole sales &amp; return pattern</span>
              </div>
              {suggestions.map(p => (
                <div key={p.name} onClick={() => { setIsAll(false); setPicked(p.name); setQuery(p.name); setOpen(false); }}
                  style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "9px 14px", fontSize: 13, cursor: "pointer", borderBottom: "1px solid #f1f5f9" }}
                  onMouseEnter={e => e.currentTarget.style.background = "#f8fafc"} onMouseLeave={e => e.currentTarget.style.background = "white"}>
                  <span style={{ fontWeight: 700, color: "#0f172a" }}>{p.name}</span>
                  <span style={{ color: "#94a3b8", fontSize: 11.5, whiteSpace: "nowrap" }}>{p.qty} sold · {p.orders} order{p.orders !== 1 ? "s" : ""}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {PERIODS.map(([k, l]) => (<button key={k} onClick={() => setPeriod(k)} style={chip(period === k)}>{l}</button>))}
          {period === "custom" && (<>
            <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid #e2e8f0", fontSize: 12, fontFamily: "inherit" }} />
            <span style={{ color: "#94a3b8", fontSize: 12 }}>to</span>
            <input type="date" value={to} onChange={e => setTo(e.target.value)} style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid #e2e8f0", fontSize: 12, fontFamily: "inherit" }} />
          </>)}
          <span style={{ width: 1, height: 20, background: "#e2e8f0", margin: "0 4px" }} />
          <button onClick={() => setHideRefunded(v => !v)} style={chip(hideRefunded)}>Hide refunded / exchanged</button>
          <button onClick={() => setShowDash(v => !v)} style={chip(showDash)}>{showDash ? "Dashboard on" : "Dashboard off"}</button>
        </div>
      </div>

      {q && matchedNames.length > 1 && !isAll && (
        <div style={{ padding: "0 22px 8px", fontSize: 11.5, color: "#64748b", flexShrink: 0 }}>
          Showing {matchedNames.length} products that contain “{q}”: {matchedNames.slice(0, 6).join(" · ")}{matchedNames.length > 6 ? " …" : ""}
        </div>
      )}

      {/* table */}
      <div style={{ flex: 1, overflow: "auto", borderTop: "1px solid #f1f5f9" }}>
        {!q ? (
          <div style={{ padding: "70px 20px", textAlign: "center", color: "#94a3b8" }}>
            <div style={{ fontSize: 40, marginBottom: 10 }}>📦</div>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Choose a product to see its sales</p>
            <p style={{ margin: "6px 0 0", fontSize: 12.5 }}>Start typing above and pick it from the list. {products.length} products found in this shop.</p>
            <button onClick={() => setIsAll(true)} style={{ marginTop: 16, padding: "10px 20px", borderRadius: 10, border: "none", background: accent, color: "white", fontWeight: 800, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit", boxShadow: "0 4px 14px " + accent + "55" }}>📦 Show all products</button>
          </div>
        ) : rows.length === 0 ? (
          <div style={{ padding: "70px 20px", textAlign: "center", color: "#94a3b8" }}>
            <div style={{ fontSize: 40, marginBottom: 10 }}>🔎</div>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>No sales found for this product in the chosen period</p>
          </div>
        ) : (<>
          {showDash && dashboard}
          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: 860 }}>
            <thead>
              <tr>
                <th style={{ ...th, cursor: "pointer" }} onClick={() => setNewestFirst(v => !v)} title="Click to reverse the order">Date {newestFirst ? "↓" : "↑"}</th>
                <th style={th}>Despatched</th>
                <th style={th}>Invoice</th><th style={th}>Customer</th><th style={th}>Phone</th>
                {matchedNames.length > 1 && <th style={th}>Product</th>}
                <th style={{ ...th, textAlign: "right" }}>Qty</th><th style={{ ...th, textAlign: "right" }}>Value</th>
                <th style={th}>Payment</th><th style={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const [kc, kl] = kindStyle[r.kind] || kindStyle.FULL;
                return (
                  <tr key={r.key} style={{ background: (r.refunded || r.exchanged) ? "#faf5ff" : "white" }}>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtD(r.date)}</td>
                    <td style={{ ...td, whiteSpace: "nowrap", color: r.sent ? "#166534" : "#cbd5e1", fontWeight: r.sent ? 700 : 400 }}>{r.sent ? fmtD(r.sent) : "—"}</td>
                    <td style={{ ...td, fontFamily: "DM Mono,monospace", fontWeight: 700, color: accent, whiteSpace: "nowrap" }}>{r.id}</td>
                    <td style={{ ...td, fontWeight: 700, color: "#0f172a", textTransform: "uppercase" }}>{r.customer}</td>
                    <td style={{ ...td, color: "#64748b", whiteSpace: "nowrap" }}>{r.phone || "—"}</td>
                    {matchedNames.length > 1 && <td style={td}>{r.product}</td>}
                    <td style={{ ...td, textAlign: "right", fontWeight: 800 }}>{r.qty}</td>
                    <td style={{ ...td, textAlign: "right", fontFamily: "DM Mono,monospace", whiteSpace: "nowrap" }}>
                      {r.known ? money(r.value) : <span style={{ color: "#cbd5e1" }}>—</span>}
                      {r.multi && r.known && <div style={{ fontSize: 9.5, color: "#94a3b8" }}>of {money(r.received)} order</div>}
                    </td>
                    <td style={td}><span style={{ fontSize: 10, fontWeight: 800, padding: "2px 8px", borderRadius: 999, background: kc + "1f", color: kc, border: "1px solid " + kc + "55" }}>{kl}</span></td>
                    <td style={{ ...td, fontSize: 11.5, fontWeight: 700, color: (r.refunded || r.exchanged) ? "#7e22ce" : "#475569" }}>{r.status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>)}
      </div>
      {rows.length > 0 && (
        <div style={{ padding: "9px 22px", borderTop: "1px solid #f1f5f9", background: "#f8fafc", fontSize: 11.5, color: "#64748b", display: "flex", justifyContent: "space-between", flexShrink: 0 }}>
          <span>{rows.length} line{rows.length !== 1 ? "s" : ""} · each order counted once (Part / Final payments are included in their order)</span>
          <span>Value shown only where a price is on record</span>
        </div>
      )}
    </div>
  );
}
