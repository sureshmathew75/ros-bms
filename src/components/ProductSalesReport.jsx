import { useState, useMemo, useRef, useEffect } from "react";

/* ─────────────────────────────────────────────────────────────────────────
   PRODUCT SALES REPORT  (opened from Sales → "📦 By Product")
   Pick a product → every sale of it: who bought, when, how many, value.
   Reads the sales already loaded on the Sales page; changes nothing.
   Part / Final payments carry no items of their own (the Advance holds them),
   so they are not counted again — an order is counted once, on its first sale.
   ───────────────────────────────────────────────────────────────────────── */

const localISO = (dt) => dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
function parseDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if (m) { const y = +m[3]; return new Date(y < 50 ? 2000 + y : 1900 + y, +m[2] - 1, +m[1]); }
  m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{2})$/);
  if (m) { const y = +m[3]; return new Date(y < 50 ? 2000 + y : 1900 + y, +m[1] - 1, +m[2]); }
  return null;
}
const fmtD = (d) => d ? String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + String(d.getFullYear()).slice(-2) : "—";
const cleanName = (n) => String(n || "").replace(/\(\s*x\s*\d+\s*\)\s*$/i, "").replace(/\s+/g, " ").trim().toUpperCase();
const last10 = (p) => String(p || "").replace(/\D/g, "").slice(-10);

/* The product lines of one sale: [{ name, qty, price }]  (price = unit price, 0 when unknown) */
function linesOf(s) {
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

const PERIODS = [["lifetime", "Lifetime"], ["year", "This year"], ["month", "This month"], ["custom", "Custom dates"]];

export default function ProductSalesReport({ sales = [], shop, shopId, fmt, accent = "#059669", inferType, getGroup, onClose }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("");          // exact product chosen from the list ("" = use the typed text)
  const [period, setPeriod] = useState("lifetime");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [hideRefunded, setHideRefunded] = useState(false);
  const [newestFirst, setNewestFirst] = useState(true);
  const [open, setOpen] = useState(false);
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
  const allLines = useMemo(() => {
    const out = [];
    (sales || []).forEach(s => {
      const type = inferType ? inferType(s) : "FULL";
      const grp = getGroup ? (getGroup(s) || [s]) : [s];
      if ((type === "PART" || type === "FINAL") && grp.some(x => x.id !== s.id && inferType && inferType(x) === "ADVANCE")) return;
      const lines = linesOf(s);
      if (!lines.length) return;
      const received = grp.length > 1 ? grp.reduce((a, x) => a + (Number(x.amount) || 0), 0) : (Number(s.amount) || 0);
      const d = parseDate(s.date);
      // Despatch date: this sale's own, else any payment of the same order (the parcel goes out once for the whole order)
      const sentRaw = s.sentDate || (grp.find(x => x.sentDate) || {}).sentDate || "";
      const sent = parseDate(sentRaw);
      const status = String(s.ful || s.status || "PENDING").toUpperCase();
      lines.forEach(l => {
        const value = l.price > 0 ? l.price * l.qty : (lines.length === 1 ? received : 0);
        out.push({
          key: s.id + "|" + l.name, id: s.id, date: d, sent, customer: s.customer || "—", phone: s.phone || s.contact || "",
          product: l.name, qty: l.qty, value, known: value > 0, received, multi: lines.length > 1,
          kind: type, status, refunded: status === "REFUNDED" || status === "EXCHANGED", pay: s.pay || "",
        });
      });
    });
    return out;
  }, [sales]);

  /* Product list for the picker: name → qty sold, newest sale first when counts tie */
  const products = useMemo(() => {
    const m = {};
    allLines.forEach(l => { const p = m[l.product] || (m[l.product] = { name: l.product, qty: 0, orders: 0 }); p.qty += l.qty; p.orders += 1; });
    return Object.values(m).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  }, [allLines]);

  const q = (picked || query).trim().toUpperCase();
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
    let r = allLines.filter(l => (picked ? l.product === picked : l.product.includes(q)));
    r = r.filter(l => !(hideRefunded && l.refunded));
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
  const matchedNames = useMemo(() => Array.from(new Set(rows.map(r => r.product))), [rows]);

  const exportCsv = () => {
    const esc = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const head = ["Date", "Despatch date", "Invoice", "Customer", "Phone", "Product", "Qty", "Value", "Payment type", "Status", "Paid to"];
    const body = rows.map(r => [fmtD(r.date), r.sent ? fmtD(r.sent) : "", r.id, r.customer, r.phone, r.product, r.qty, r.known ? r.value : "", r.kind, r.status, r.pay]);
    const csv = "\uFEFF" + [head, ...body].map(l => l.map(esc).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "product-sales-" + (picked || q).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) + "-" + localISO(new Date()) + ".csv";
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
    w.document.write("<!DOCTYPE html><html><head><meta charset='utf-8'><title>Sales by Product — " + h(picked || q) + "</title><style>" +
      "@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;color:#1e293b;margin:0;padding:18px}" +
      "h1{margin:0;font-size:18px}p{margin:3px 0;font-size:12px;color:#64748b}" +
      ".st{display:flex;gap:10px;margin:14px 0}.st div{flex:1;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;background:#f8fafc}" +
      ".st b{display:block;font-size:9px;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em}.st span{font-size:16px;font-weight:800}" +
      "table{width:100%;border-collapse:collapse;font-size:11px}th{background:#f1f5f9;text-align:left;padding:6px 8px;font-size:9.5px;text-transform:uppercase;letter-spacing:.04em;color:#475569;border-bottom:2px solid #cbd5e1}" +
      "td{padding:6px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top}tr{page-break-inside:avoid}.r{text-align:right}.m{font-family:monospace;font-weight:700}.b{font-weight:700;text-transform:uppercase}" +
      ".f{margin-top:12px;font-size:10px;color:#94a3b8;text-align:right}@media print{button{display:none}}</style></head><body>" +
      "<h1>Sales by Product — " + h(picked || q) + "</h1>" +
      "<p>" + h(shop?.name || "") + " · " + h(periodTxt) + (hideRefunded ? " · refunded/exchanged hidden" : "") + " · printed " + h(fmtD(new Date())) + "</p>" +
      (many ? "<p>Products included: " + h(matchedNames.join(" · ")) + "</p>" : "") +
      "<div class=st><div><b>Quantity sold</b><span>" + totals.qty + "</span></div><div><b>Orders</b><span>" + totals.orders + "</span></div><div><b>Customers</b><span>" + totals.customers + "</span></div><div><b>Value</b><span>" + h(money(totals.value)) + "</span></div><div><b>First sale</b><span>" + h(fmtD(totals.first)) + "</span></div><div><b>Latest sale</b><span>" + h(fmtD(totals.last)) + "</span></div></div>" +
      "<table><thead><tr><th>Date</th><th>Despatched</th><th>Invoice</th><th>Customer</th><th>Phone</th>" + (many ? "<th>Product</th>" : "") + "<th class=r>Qty</th><th class=r>Value</th><th>Payment</th><th>Status</th></tr></thead><tbody>" + body + "</tbody></table>" +
      "<div class=f>Each order counted once · value shown only where a price is on record</div>" +
      "<script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>");
    w.document.close();
  };

  const th = { padding: "10px 14px", fontSize: 11, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", background: "#f8fafc", borderBottom: "1px solid #e2e8f0", whiteSpace: "nowrap", textAlign: "left", position: "sticky", top: 0 };
  const td = { padding: "10px 14px", fontSize: 12.5, color: "#374151", borderBottom: "1px solid #f1f5f9", verticalAlign: "top" };
  const chip = (on) => ({ padding: "5px 12px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", border: "1px solid " + (on ? accent : "#e2e8f0"), background: on ? accent + "18" : "white", color: on ? accent : "#64748b" });
  const stat = (label, val, sub) => (
    <div style={{ flex: "1 1 140px", padding: "11px 14px", borderRadius: 12, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
      <div style={{ fontSize: 10, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 900, color: "#0f172a", marginTop: 2 }}>{val}</div>
      {sub && <div style={{ fontSize: 10.5, color: "#94a3b8", marginTop: 1 }}>{sub}</div>}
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
          <input autoFocus value={picked || query}
            onChange={e => { setPicked(""); setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={e => { if (e.key === "Enter") setOpen(false); }}
            placeholder="🔍 Type a product name — e.g. Ladies Topper, Side Bangs…"
            style={{ width: "100%", boxSizing: "border-box", padding: "11px 14px", borderRadius: 10, border: "1.5px solid " + accent, fontSize: 14, fontFamily: "inherit", outline: "none" }} />
          {(picked || query) && (
            <button onClick={() => { setPicked(""); setQuery(""); setOpen(true); }} title="Clear"
              style={{ position: "absolute", right: 10, top: 9, border: "none", background: "transparent", fontSize: 18, color: "#94a3b8", cursor: "pointer" }}>×</button>
          )}
          {open && suggestions.length > 0 && (
            <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 10, background: "white", border: "1px solid #e2e8f0", borderRadius: 10, boxShadow: "0 10px 28px rgba(15,23,42,0.16)", maxHeight: 300, overflowY: "auto" }}>
              {suggestions.map(p => (
                <div key={p.name} onClick={() => { setPicked(p.name); setQuery(p.name); setOpen(false); }}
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
        </div>
      </div>

      {/* totals */}
      {q && rows.length > 0 && (
        <div style={{ padding: "4px 22px 12px", display: "flex", gap: 10, flexWrap: "wrap", flexShrink: 0 }}>
          {stat("Quantity sold", totals.qty)}
          {stat("Orders", totals.orders)}
          {stat("Customers", totals.customers)}
          {stat("Value", money(totals.value), totals.unknown > 0 ? totals.unknown + (totals.unknown !== 1 ? " lines have" : " line has") + " no price on record" : "")}
          {stat("First sale", fmtD(totals.first))}
          {stat("Latest sale", fmtD(totals.last))}
        </div>
      )}
      {q && matchedNames.length > 1 && (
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
          </div>
        ) : rows.length === 0 ? (
          <div style={{ padding: "70px 20px", textAlign: "center", color: "#94a3b8" }}>
            <div style={{ fontSize: 40, marginBottom: 10 }}>🔎</div>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>No sales found for this product in the chosen period</p>
          </div>
        ) : (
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
                  <tr key={r.key} style={{ background: r.refunded ? "#faf5ff" : "white" }}>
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
                    <td style={{ ...td, fontSize: 11.5, fontWeight: 700, color: r.refunded ? "#7e22ce" : "#475569" }}>{r.status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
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
