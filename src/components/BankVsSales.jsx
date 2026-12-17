import { useState, useMemo, useEffect, useRef } from "react";
import { parseDate, fmtD, resolveSaleDateInfo } from "./ProductSalesReport";
import { loadBankMonths, saveBankMonths } from "../bankMonthly";

/* ─────────────────────────────────────────────────────────────────────────
   BANK vs SALES  (Bank Reconciliation tab → "Sales vs Bank")
   Our sales are counted on the order date; the bank counts the day money lands.
   This puts the two side by side month by month (UK tax year Apr–Mar), shows the
   running difference (= money still in transit / fees / refunds) and proves each
   imported statement month is complete with its opening / closing balance.

   Import a Starling CSV once a month. Only MONTHLY TOTALS per category are saved
   (no payer names, no individual transactions, no account numbers).
   Read-only for sales — changes no business logic.
   ───────────────────────────────────────────────────────────────────────── */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad2 = (n) => String(n).padStart(2, "0");
const monthLabel = (k) => { const [y, m] = k.split("-"); return MONTHS[+m - 1] + " " + y; };
const fyLabel = (y) => y + "/" + String(y + 1).slice(2);
const fyOfMonthKey = (k) => { const [y, m] = k.split("-").map(Number); return m >= 4 ? y : y - 1; };
const fyMonths = (y) => Array.from({ length: 12 }, (_, i) => { const m = ((i + 3) % 12) + 1; const yy = m >= 4 ? y : y + 1; return yy + "-" + pad2(m); });
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/* ── Starling CSV ─────────────────────────────────────────────── */
function parseCsvText(text) {
  const out = []; let row = [], cur = "", q = false;
  const s = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cur); cur = ""; out.push(row); row = []; }
    else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); out.push(row); }
  return out;
}

/* Same categories as the existing Bank Statement tab (kept identical on purpose) */
const SHOPIFY_NAMES = ["SHOPIFY INC", "SHOPIFY"];
const POSTAGE_NAMES = ["ROYAL MAIL", "PARCEL2GO", "PARCEL FORCE", "EVRI", "DPD", "HERMES", "COLLECT+"];
const STOCK_NAMES = ["REMITLY", "WESTERN UNION", "MONEY GRAM", "TRANSFERWISE", "WISE"];
const SOFTWARE_NAMES = ["ANTHROPIC", "CLAUDE", "GOOGLE", "MICROSOFT", "ADOBE", "DROPBOX", "ZOOM", "SLACK", "CANVA", "VERCEL", "NETLIFY"];
const SUPPLIES_NAMES = ["AMAZON", "ARGOS", "EBAY", "IKEA", "STAPLES", "CURRYS", "TESCO", "NEXT", "JOHN LEWIS"];
const REVIEW_NAMES = ["LIDL", "ASDA", "TESCO", "SAINSBURY", "MORRISONS", "ALDI", "WAITROSE", "BOOTS", "KLARNA", "CONTACTLESS", "PIZZA", "SUMUP"];
function categorise(row) {
  const cp = (row.counterParty || "").toUpperCase();
  const ref = (row.reference || "").toUpperCase();
  const type = (row.type || "").toUpperCase();
  const amt = Number(row.amount) || 0;
  if (SHOPIFY_NAMES.some(n => cp.includes(n))) return "SHOPIFY_PAYOUT";
  if (type === "CONTACTLESS") return "MANUAL_REVIEW";
  if (REVIEW_NAMES.some(n => cp.includes(n) || ref.includes(n))) return "MANUAL_REVIEW";
  if (POSTAGE_NAMES.some(n => cp.includes(n))) return "POSTAGE";
  if (STOCK_NAMES.some(n => cp.includes(n))) return "STOCK_PURCHASE";
  if (SOFTWARE_NAMES.some(n => cp.includes(n))) return "SOFTWARE";
  if (SUPPLIES_NAMES.some(n => cp.includes(n))) return "SUPPLIES";
  if (type === "DIRECT DEBIT") return "DIRECT_DEBIT";
  if (type === "FASTER PAYMENT" && amt > 0) return "WHATSAPP_SALE";
  if (type === "FASTER PAYMENT" && amt < 0) return "STAFF";
  if (type === "CARD SUBSCRIPTION") return "SOFTWARE";
  if (type === "ONLINE PAYMENT" && amt < 0) return "SUPPLIES";
  return "OTHER";
}
const OUT_CATS = ["STOCK_PURCHASE", "POSTAGE", "STAFF", "SUPPLIES", "SOFTWARE", "DIRECT_DEBIT", "MANUAL_REVIEW", "OTHER"];
const CAT_LABEL = { SHOPIFY_PAYOUT: "Shopify payouts", WHATSAPP_SALE: "Customer transfers", MANUAL_REVIEW: "To review", POSTAGE: "Postage", STAFF: "Staff / transfers out", STOCK_PURCHASE: "Stock purchase", SOFTWARE: "Software", SUPPLIES: "Supplies", DIRECT_DEBIT: "Direct debits", OTHER: "Other" };

function parseStarling(text) {
  const rows = parseCsvText(text).filter(r => r.some(c => String(c).trim()));
  if (rows.length < 2) throw new Error("The file is empty.");
  const head = rows[0].map(h => String(h).trim().toLowerCase());
  const idx = (names) => head.findIndex(h => names.some(n => h.startsWith(n)));
  const iDate = idx(["date"]), iCp = idx(["counter party", "counterparty"]), iRef = idx(["reference"]), iType = idx(["type"]), iAmt = idx(["amount"]), iBal = idx(["balance"]);
  if (iDate < 0 || iAmt < 0) throw new Error("This doesn't look like a Starling statement CSV (no Date / Amount column found).");
  const num = (v) => { const n = parseFloat(String(v == null ? "" : v).replace(/,/g, "")); return Number.isFinite(n) ? n : null; };
  let txns = [], skipped = 0;
  rows.slice(1).forEach(c => {
    const raw = String(c[iDate] || "").trim();
    let m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/), iso = null;
    if (m) iso = m[3] + "-" + pad2(+m[2]) + "-" + pad2(+m[1]);
    else if ((m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/))) iso = m[1] + "-" + m[2] + "-" + m[3];
    const amount = num(c[iAmt]);
    if (!iso || amount === null) { skipped++; return; }
    const t = { iso, month: iso.slice(0, 7), counterParty: String(c[iCp] || ""), reference: String(c[iRef] || ""), type: String(c[iType] || ""), amount, balance: iBal >= 0 ? num(c[iBal]) : null };
    t.category = categorise(t);
    txns.push(t);
  });
  if (!txns.length) throw new Error("No transactions could be read from this file.");
  if (txns[0].iso > txns[txns.length - 1].iso) txns = txns.reverse();      // make it oldest → newest
  const byMonth = {};
  txns.forEach(t => (byMonth[t.month] || (byMonth[t.month] = [])).push(t));
  const months = Object.keys(byMonth).sort().map(k => {
    const list = byMonth[k];
    const cats = {};
    let inn = 0, out = 0;
    list.forEach(t => {
      const c = cats[t.category] || (cats[t.category] = { in: 0, out: 0, count: 0 });
      if (t.amount > 0) { c.in += t.amount; inn += t.amount; } else { c.out += -t.amount; out += -t.amount; }
      c.count += 1;
    });
    Object.values(cats).forEach(c => { c.in = r2(c.in); c.out = r2(c.out); });
    const first = list[0], last = list[list.length - 1];
    const opening = first.balance != null ? r2(first.balance - first.amount) : null;
    const closing = last.balance != null ? r2(last.balance) : null;
    const ok = opening != null && closing != null ? Math.abs(opening + inn - out - closing) < 0.02 : null;
    return { month: k, count: list.length, first: first.iso, last: last.iso, in: r2(inn), out: r2(out), cats, opening, closing, ok };
  });
  return { months, total: txns.length, skipped };
}

/* The first / last month of a file may be cut off (e.g. file starts on the 20th) — flag it and leave it unticked */
function partialNote(months, m) {
  const [y, mo] = m.month.split("-").map(Number);
  const daysIn = new Date(y, mo, 0).getDate();
  if (m === months[0] && +m.first.slice(8) > 3) return "file starts on " + fmtD(parseDate(m.first)) + " — earlier days of the month missing?";
  if (m === months[months.length - 1] && +m.last.slice(8) < daysIn - 3) return "file ends on " + fmtD(parseDate(m.last)) + " — month not finished?";
  return "";
}

/* ── component ───────────────────────────────────────────────── */
export default function BankTab({ shop, shopId, fmt, sales = [], user, statementView }) {
  const [view, setView] = useState("bridge");
  if (shopId !== "ros-selections") return statementView || null;
  return (
    <div>
      <div style={{ display: "flex", gap: 8, padding: "12px 20px 0", flexWrap: "wrap" }}>
        {[["bridge", "📈 Sales vs Bank"], ["statement", "📄 Bank Statement"]].map(([k, l]) => (
          <button key={k} onClick={() => setView(k)}
            style={{ padding: "7px 16px", borderRadius: 999, fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit",
              border: "1px solid " + (view === k ? shop.accent : "#e2e8f0"), background: view === k ? shop.accent + "14" : "white", color: view === k ? shop.accent : "#64748b" }}>{l}</button>
        ))}
      </div>
      {view === "bridge" ? <BridgeView shop={shop} shopId={shopId} fmt={fmt} sales={sales} user={user} /> : statementView}
    </div>
  );
}

function BridgeView({ shop, shopId, fmt, sales, user }) {
  const accent = shop.accent || "#059669";
  const money = (n) => (fmt ? fmt(shopId, Number(n) || 0) : "£" + (Number(n) || 0).toFixed(2));
  const moneyS = (n) => (Number(n) < 0 ? "−" + money(-Number(n)) : money(n));   // signed: −£1,234.00
  const [saved, setSaved] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState("");
  const [preview, setPreview] = useState(null);   // {file, months, total, skipped, pick:{month:true}}
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [fy, setFy] = useState(null);
  const [detail, setDetail] = useState(false);
  const [showDates, setShowDates] = useState(false);
  const fileRef = useRef(null);

  const reload = () => {
    setLoading(true);
    return loadBankMonths(shopId).then(d => { setSaved(d || []); setLoadErr(""); }).catch(e => setLoadErr(String(e.message || e))).finally(() => setLoading(false));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [shopId]);

  /* saved bank rows → one object per month */
  const bankBy = useMemo(() => {
    const m = {};
    (saved || []).forEach(r => {
      const o = m[r.month] || (m[r.month] = { month: r.month, cats: {}, in: 0, out: 0, count: 0, opening: null, closing: null, file: r.source_file, at: r.uploaded_at });
      o.cats[r.category] = { in: Number(r.in_amt) || 0, out: Number(r.out_amt) || 0, count: r.txn_count || 0 };
      o.in += Number(r.in_amt) || 0; o.out += Number(r.out_amt) || 0; o.count += r.txn_count || 0;
      if (r.opening != null) o.opening = Number(r.opening);
      if (r.closing != null) o.closing = Number(r.closing);
    });
    Object.values(m).forEach(o => { o.ok = o.opening != null && o.closing != null ? Math.abs(o.opening + o.in - o.out - o.closing) < 0.02 : null; });
    return m;
  }, [saved]);

  /* our sales per month — SAME definition as the dashboard: amount − adjustment, refunded sales excluded */
  const oursBy = useMemo(() => {
    const m = {};
    const today = new Date(); today.setHours(23, 59, 59, 999);
    (sales || []).forEach(s => {
      const { d, how } = resolveSaleDateInfo(s);
      if (!d) { (m.__undated || (m.__undated = [])).push({ id: s.id, raw: s.date }); return; }
      if (how === "swapped") (m.__swapped || (m.__swapped = [])).push({ id: s.id, raw: s.date, used: d });
      if (how === "outside") (m.__outside || (m.__outside = [])).push({ id: s.id, raw: s.date, used: d });
      if (d > today) (m.__future || (m.__future = [])).push({ id: s.id, raw: s.date, used: d });
      const k = d.getFullYear() + "-" + pad2(d.getMonth() + 1);
      const o = m[k] || (m[k] = { net: 0, refunded: 0, paidShop: 0, paidDirect: 0 });
      const refunded = (s.ful || s.status) === "REFUNDED";
      const amt = Number(s.amount) || 0;
      const net = refunded ? 0 : amt - (Number(s.adjAmt) || 0);
      const paid = refunded ? amt : net;
      o.net += net; if (refunded) o.refunded += amt;
      if (s.shopifyOrderId) o.paidShop += paid; else o.paidDirect += paid;
    });
    return m;
  }, [sales]);

  const fyList = useMemo(() => {
    const set = new Set();
    Object.keys(oursBy).filter(k => !k.startsWith("__")).forEach(k => set.add(fyOfMonthKey(k)));
    Object.keys(bankBy).forEach(k => set.add(fyOfMonthKey(k)));
    const now = new Date(); set.add(now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear());
    return Array.from(set).sort((a, b) => b - a);
  }, [oursBy, bankBy]);
  const curFy = fy != null ? fy : (bankBy && Object.keys(bankBy).length ? fyOfMonthKey(Object.keys(bankBy).sort().pop()) : fyList[0]);

  const rows = useMemo(() => {
    let run = 0;
    return fyMonths(curFy).map(k => {
      const o = oursBy[k] || { net: 0, refunded: 0, paidShop: 0, paidDirect: 0 };
      const b = bankBy[k];
      const paid = o.net + o.refunded;
      const shopify = b && b.cats.SHOPIFY_PAYOUT ? b.cats.SHOPIFY_PAYOUT.in : 0;
      const transfers = b && b.cats.WHATSAPP_SALE ? b.cats.WHATSAPP_SALE.in : 0;
      const otherInRaw = b ? b.in - shopify - transfers : 0;
      const otherIn = Math.abs(otherInRaw) < 0.005 ? 0 : r2(otherInRaw);
      const bankSales = shopify + transfers;
      const diff = b ? paid - bankSales : null;
      if (b) run += diff;
      const [py, pm] = k.split("-").map(Number);
      const pk = pm === 1 ? (py - 1) + "-12" : py + "-" + pad2(pm - 1);
      const pb = bankBy[pk];
      const cont = b && pb && b.opening != null && pb.closing != null ? Math.abs(b.opening - pb.closing) < 0.02 : null;
      return { k, o, b, cont, paid, totalIn: b ? b.in : 0, totalOut: b ? b.out : 0, shopify, transfers, otherIn, bankSales, diff, run: b ? run : null,
        dShop: b ? o.paidShop - shopify : null, dDirect: b ? o.paidDirect - transfers : null };
    });
  }, [curFy, oursBy, bankBy]);

  const tot = useMemo(() => {
    const t = { net: 0, refunded: 0, paid: 0, shopify: 0, transfers: 0, otherIn: 0, bankSales: 0, diff: 0, paidShop: 0, paidDirect: 0, dShop: 0, dDirect: 0, n: 0, unmatchedSales: 0, totalIn: 0, totalOut: 0 };
    rows.forEach(r => {
      if (!r.b) { t.unmatchedSales += r.o.net; return; }
      t.n += 1; t.net += r.o.net; t.refunded += r.o.refunded; t.paid += r.paid; t.shopify += r.shopify; t.transfers += r.transfers;
      t.otherIn += r.otherIn; t.totalIn += r.totalIn; t.totalOut += r.totalOut; t.bankSales += r.bankSales; t.diff += r.diff; t.paidShop += r.o.paidShop; t.paidDirect += r.o.paidDirect; t.dShop += r.dShop; t.dDirect += r.dDirect;
    });
    return t;
  }, [rows]);
  const fyDash = rows.reduce((a, r) => a + r.o.net, 0);
  const monthsBad = rows.filter(r => r.b && (r.b.ok === false || r.cont === false)).length;

  /* ── import ── */
  const readText = (file) => new Promise((resolve, reject) => { const rd = new FileReader(); rd.onload = (e) => resolve(e.target.result); rd.onerror = () => reject(new Error("Could not read " + file.name)); rd.readAsText(file); });
  const onFiles = async (list) => {
    const files = Array.from(list || []);
    if (!files.length) return;
    setErr(""); setMsg("");
    try {
      const merged = {}; let total = 0, skipped = 0;
      for (const f of files) {
        let res;
        try { res = parseStarling(await readText(f)); } catch (ex) { throw new Error(f.name + ": " + (ex.message || ex)); }
        total += res.total; skipped += res.skipped;
        res.months.forEach(m => { if (!merged[m.month] || m.count > merged[m.month].count) merged[m.month] = m; });   // same month in two files → keep the fuller one
      }
      const months = Object.keys(merged).sort().map(k => merged[k]);
      const pick = {};
      months.forEach(m => { const ex = bankBy[m.month]; pick[m.month] = !(ex && ex.count > m.count) && !partialNote(months, m); });
      setPreview({ file: files.length === 1 ? files[0].name : files.length + " files", months, total, skipped, pick });
    } catch (ex) { setPreview(null); setErr(String(ex.message || ex)); }
    if (fileRef.current) fileRef.current.value = "";
  };
  const doSave = async () => {
    if (!preview) return;
    const chosen = preview.months.filter(m => preview.pick[m.month]);
    if (!chosen.length) { setErr("Tick at least one month to save."); return; }
    const out = [];
    chosen.forEach(m => Object.entries(m.cats).forEach(([cat, c]) => out.push({
      shop_id: shopId, account: "Starling", month: m.month, category: cat, in_amt: c.in, out_amt: c.out, txn_count: c.count,
      opening: m.opening, closing: m.closing, first_date: m.first, last_date: m.last, source_file: preview.file, uploaded_by: (user && (user.name || user.id)) || null,
    })));
    setBusy(true); setErr("");
    try {
      await saveBankMonths(out);
      await reload();
      setFy(fyOfMonthKey(chosen[chosen.length - 1].month));
      setMsg("✓ Saved " + chosen.length + " month" + (chosen.length > 1 ? "s" : "") + " from " + preview.file);
      setPreview(null);
    } catch (ex) { setErr("Could not save: " + String(ex.message || ex) + " — has the bank_monthly SQL been run in Supabase?"); }
    setBusy(false);
  };

  /* ── export / print ── */
  const exportCsv = () => {
    const esc = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const head = ["Month", "Our sales (dashboard)", "Sales later refunded", "Customers paid (our records)", "Bank: Shopify payouts", "Bank: customer transfers", "Bank: other money in", "Bank: total money in", "Bank: total money out", "Difference (paid - Shopify - transfers)", "Running difference", "Statement opening", "Statement closing", "Statement check"];
    const body = rows.map(r => [monthLabel(r.k), r2(r.o.net), r2(r.o.refunded), r2(r.paid), r.b ? r2(r.shopify) : "", r.b ? r2(r.transfers) : "", r.b ? r2(r.otherIn) : "", r.b ? r2(r.totalIn) : "", r.b ? r2(r.totalOut) : "", r.b ? r2(r.diff) : "", r.b ? r2(r.run) : "", r.b && r.b.opening != null ? r.b.opening : "", r.b && r.b.closing != null ? r.b.closing : "", r.b ? (r.b.ok === false ? "CHECK" : r.cont === false ? "GAP BEFORE" : r.b.ok === true ? "OK" : "n/a") : "no statement"]);
    const csv = "\uFEFF" + [head, ...body].map(l => l.map(esc).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "sales-vs-bank-" + fyLabel(curFy).replace("/", "-") + ".csv";
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  };
  const printPdf = () => {
    const h = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const tr = rows.map(r => "<tr><td class=l>" + monthLabel(r.k) + "</td><td>" + h(money(r.o.net)) + "</td><td>" + h(money(r.o.refunded)) + "</td><td>" + h(money(r.paid)) + "</td>" +
      (r.b ? "<td>" + h(money(r.shopify)) + "</td><td>" + h(money(r.transfers)) + "</td><td>" + h(money(r.otherIn)) + "</td><td>" + h(money(r.totalIn)) + "</td><td>" + h(money(r.totalOut)) + "</td><td>" + (r.b.closing != null ? h(money(r.b.closing)) : "—") + "</td><td class=d>" + h(moneyS(r.diff)) + "</td><td>" + h(moneyS(r.run)) + "</td><td>" + (r.b.ok === false ? "⚠ check" : r.cont === false ? "⚠ gap" : r.b.ok === true ? "✓" : "—") + "</td>" : "<td colspan=9 class=n>no statement imported</td>") + "</tr>").join("");
    const w = window.open("", "_blank", "width=1000,height=750");
    if (!w) { alert("Please allow pop-ups for this site to print the report."); return; }
    w.document.write("<!DOCTYPE html><html><head><meta charset='utf-8'><title>Sales vs Bank " + fyLabel(curFy) + "</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;color:#1e293b;padding:18px}h1{margin:0;font-size:18px}p{font-size:12px;color:#64748b;margin:4px 0}" +
      "table{width:100%;border-collapse:collapse;font-size:11px;margin-top:12px}th{background:#f1f5f9;text-align:right;padding:6px 8px;font-size:9.5px;text-transform:uppercase;color:#475569;border-bottom:2px solid #cbd5e1}th:first-child{text-align:left}td{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right}.l{text-align:left;font-weight:700}.d{font-weight:700}.n{text-align:center;color:#94a3b8}tfoot td{font-weight:800;background:#f8fafc;border-top:2px solid #cbd5e1}.f{font-size:10px;color:#94a3b8;margin-top:12px}</style></head><body>" +
      "<h1>" + h(shop.name) + " — Sales vs Bank, " + fyLabel(curFy) + "</h1><p>Our sales are counted on the order date; the bank on the day money lands. Difference = timing, Shopify fees and refunds. Printed " + h(fmtD(new Date())) + ".</p>" +
      "<table><thead><tr><th>Month</th><th>Our sales</th><th>+ Later refunded</th><th>Customers paid</th><th>Bank: Shopify</th><th>Bank: transfers</th><th>Bank: other in</th><th>Bank: total in</th><th>Bank: total out</th><th>Closing balance</th><th>Difference</th><th>Running</th><th>Statement</th></tr></thead><tbody>" + tr + "</tbody>" +
      "<tfoot><tr><td class=l>Total (" + tot.n + " month" + (tot.n === 1 ? "" : "s") + " with statement)</td><td>" + h(money(tot.net)) + "</td><td>" + h(money(tot.refunded)) + "</td><td>" + h(money(tot.paid)) + "</td><td>" + h(money(tot.shopify)) + "</td><td>" + h(money(tot.transfers)) + "</td><td>" + h(money(tot.otherIn)) + "</td><td>" + h(money(tot.totalIn)) + "</td><td>" + h(money(tot.totalOut)) + "</td><td></td><td>" + h(moneyS(tot.diff)) + "</td><td></td><td></td></tr></tfoot></table>" +
      "<div class=f>Sales in months without a statement: " + h(money(tot.unmatchedSales)) + " · Bank figures are monthly totals from the imported Starling statements.</div>" +
      "<script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>");
    w.document.close();
  };

  /* ── styles ── */
  const card = { padding: "14px 16px", borderRadius: 14, background: "white", border: "1px solid #e2e8f0", boxShadow: "0 2px 10px rgba(15,23,42,0.05)" };
  const btn = (primary) => ({ padding: "8px 16px", borderRadius: 9, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", border: primary ? "none" : "1px solid " + accent, background: primary ? accent : accent + "10", color: primary ? "white" : accent });
  const chip = (on) => ({ padding: "5px 12px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", border: "1px solid " + (on ? accent : "#e2e8f0"), background: on ? accent + "18" : "white", color: on ? accent : "#64748b" });
  const th = { padding: "10px 12px", fontSize: 10.5, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.05em", background: "#f8fafc", borderBottom: "1px solid #e2e8f0", whiteSpace: "nowrap", textAlign: "right" };
  const td = { padding: "9px 12px", fontSize: 12.5, color: "#374151", borderBottom: "1px solid #f1f5f9", textAlign: "right", whiteSpace: "nowrap" };
  const diffColor = (v) => (Math.abs(v) < 0.5 ? "#64748b" : v > 0 ? "#b45309" : "#2563eb");
  const kpi = (label, value, sub, color) => (
    <div style={{ ...card, flex: "1 1 200px", borderTop: "4px solid " + color }}>
      <div style={{ fontSize: 10.5, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 900, color: "#0f172a", marginTop: 4, lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 4 }}>{sub}</div>
    </div>
  );

  return (
    <div style={{ padding: "14px 20px 28px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: "#0f172a" }}>📈 Sales vs Bank</h2>
          <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>Our sales are counted on the order date, the bank on the day money lands — this lines them up month by month.</p>
        </div>
        <input ref={fileRef} type="file" accept=".csv" multiple style={{ display: "none" }} onChange={e => onFiles(e.target.files)} />
        <button onClick={() => fileRef.current && fileRef.current.click()} style={btn(false)}>⬆ Import Starling CSV(s)</button>
        <button onClick={printPdf} style={btn(false)}>🖨️ Print / PDF</button>
        <button onClick={exportCsv} style={btn(false)}>⬇ Export CSV</button>
      </div>

      {msg && <div style={{ ...card, marginBottom: 12, background: "#f0fdf4", borderColor: "#86efac", color: "#166534", fontSize: 12.5, fontWeight: 700 }}>{msg}</div>}
      {err && <div style={{ ...card, marginBottom: 12, background: "#fef2f2", borderColor: "#fca5a5", color: "#991b1b", fontSize: 12.5 }}>⚠️ {err}</div>}
      {loadErr && <div style={{ ...card, marginBottom: 12, background: "#fffbeb", borderColor: "#fde68a", color: "#92400e", fontSize: 12.5 }}>Saved bank months could not be loaded ({loadErr}). If this is the first time, run <b>bank_monthly.sql</b> in the Supabase SQL Editor.</div>}

      {/* import preview */}
      {preview && (
        <div style={{ ...card, marginBottom: 14, borderColor: accent }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>Check before saving — {preview.file}</div>
              <div style={{ fontSize: 11.5, color: "#64748b" }}>{preview.total} transactions read{preview.skipped ? " · " + preview.skipped + " line(s) skipped" : ""}. Only monthly totals are saved — no names or individual transactions.</div>
            </div>
            <span style={{ marginLeft: "auto" }} />
            <button onClick={() => setPreview(null)} style={btn(false)}>Cancel</button>
            <button onClick={doSave} disabled={busy} style={btn(true)}>{busy ? "Saving…" : "💾 Save selected months"}</button>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: 700 }}>
              <thead><tr>
                {["Save", "Month", "Transactions", "From – to", "Money in", "Money out", "Opening", "Closing", "Balance check"].map((h2, i) => <th key={h2} style={{ ...th, textAlign: i < 2 ? "left" : "right" }}>{h2}</th>)}
              </tr></thead>
              <tbody>
                {preview.months.map(m => {
                  const ex = bankBy[m.month];
                  return (
                    <tr key={m.month}>
                      <td style={{ ...td, textAlign: "left" }}><input type="checkbox" checked={!!preview.pick[m.month]} onChange={e => setPreview(p => ({ ...p, pick: { ...p.pick, [m.month]: e.target.checked } }))} /></td>
                      <td style={{ ...td, textAlign: "left", fontWeight: 800, color: "#0f172a" }}>{monthLabel(m.month)}{partialNote(preview.months, m) && <div style={{ fontSize: 10.5, fontWeight: 700, color: "#b45309" }}>⚠ {partialNote(preview.months, m)}</div>}
                        {ex && <div style={{ fontSize: 10.5, fontWeight: 700, color: ex.count > m.count ? "#b45309" : "#64748b" }}>{ex.count > m.count ? "⚠ saved copy has " + ex.count + " transactions" : "will replace saved copy"}</div>}</td>
                      <td style={td}>{m.count}</td>
                      <td style={td}>{fmtD(parseDate(m.first))} – {fmtD(parseDate(m.last))}</td>
                      <td style={td}>{money(m.in)}</td>
                      <td style={td}>{money(m.out)}</td>
                      <td style={td}>{m.opening != null ? money(m.opening) : "—"}</td>
                      <td style={td}>{m.closing != null ? money(m.closing) : "—"}</td>
                      <td style={{ ...td, fontWeight: 800, color: m.ok === true ? "#16a34a" : m.ok === false ? "#dc2626" : "#94a3b8" }}>{m.ok === true ? "✓ adds up" : m.ok === false ? "⚠ does not add up" : "n/a"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 8 }}>"Adds up" means opening balance + money in − money out = closing balance. If a month does not add up, the file is probably missing days — download the full month and import again. Months that look cut off are left unticked — tick them only if the file really covers the whole month.</div>
        </div>
      )}

      {(oursBy.__future || oursBy.__undated || oursBy.__swapped || oursBy.__outside) && (
        <div style={{ ...card, marginBottom: 12, background: "#fffbeb", borderColor: "#fde68a", color: "#92400e", fontSize: 12.5 }}>
          {oursBy.__swapped && <div>ℹ️ {oursBy.__swapped.length} sale(s) had the date written month/day — read using the invoice's tax year so they land in the right month.</div>}
          {oursBy.__outside && <div>⚠️ {oursBy.__outside.length} sale(s) have a date outside their invoice's tax year — counted on the date as written.</div>}
          {oursBy.__future && <div>⚠️ {oursBy.__future.length} sale(s) are still dated in the future — check the date on those sales.</div>}
          {oursBy.__undated && <div>⚠️ {oursBy.__undated.length} sale(s) have no readable date and are not in any month.</div>}
          {(oursBy.__future || oursBy.__undated || oursBy.__outside) && (
            <>
              <button onClick={() => setShowDates(v => !v)} style={{ marginTop: 6, padding: "3px 10px", borderRadius: 999, border: "1px solid #fcd34d", background: "white", color: "#92400e", fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{showDates ? "Hide" : "Show"} the sales to check</button>
              {showDates && (
                <div style={{ marginTop: 8, maxHeight: 220, overflow: "auto", background: "white", borderRadius: 8, border: "1px solid #fde68a" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                    <thead><tr><th style={{ textAlign: "left", padding: "5px 8px" }}>Invoice</th><th style={{ textAlign: "left", padding: "5px 8px" }}>Date as stored</th><th style={{ textAlign: "left", padding: "5px 8px" }}>Counted as</th><th style={{ textAlign: "left", padding: "5px 8px" }}>Issue</th></tr></thead>
                    <tbody>
                      {[["future", "in the future"], ["outside", "outside invoice year"], ["undated", "no readable date"]].flatMap(([k, label]) => (oursBy["__" + k] || []).slice(0, 40).map(x => (
                        <tr key={k + x.id}><td style={{ padding: "4px 8px", fontWeight: 700 }}>{x.id}</td><td style={{ padding: "4px 8px", fontFamily: "monospace" }}>{String(x.raw == null || x.raw === "" ? "(empty)" : x.raw)}</td><td style={{ padding: "4px 8px" }}>{x.used ? fmtD(x.used) : "—"}</td><td style={{ padding: "4px 8px" }}>{label}</td></tr>
                      )))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* year selector */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <span style={{ fontSize: 11.5, fontWeight: 700, color: "#64748b" }}>Tax year (Apr–Mar):</span>
        {fyList.map(y => <button key={y} onClick={() => setFy(y)} style={chip(curFy === y)}>{fyLabel(y)}</button>)}
        <span style={{ width: 1, height: 20, background: "#e2e8f0", margin: "0 4px" }} />
        <button onClick={() => setDetail(v => !v)} style={chip(detail)}>{detail ? "Hide" : "Show"} channel detail</button>
        {loading && <span style={{ fontSize: 11.5, color: "#94a3b8" }}>loading…</span>}
      </div>

      {/* KPIs */}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        {kpi("Our sales " + fyLabel(curFy), money(fyDash), "Same figure as the dashboard (all 12 months)", accent)}
        {kpi("Customers paid (months with statement)", money(tot.paid), tot.n ? "Our records, " + tot.n + " month" + (tot.n === 1 ? "" : "s") : "Import a statement to compare", "#0ea5e9")}
        {kpi("Bank: total money in", money(tot.totalIn), "Shopify " + money(tot.shopify) + " · transfers " + money(tot.transfers) + (tot.otherIn ? " · other " + money(tot.otherIn) : ""), "#16a34a")}
        {kpi("Difference", moneyS(tot.diff), tot.n && tot.paid ? (Math.round((Math.abs(tot.diff) / tot.paid) * 1000) / 10) + "% of what customers paid · " + (tot.diff > 0 ? "still in transit / fees / refunds" : tot.diff < 0 ? "bank is ahead of our records" : "matches") : "—", "#f59e0b")}
        {kpi("Statements imported", tot.n + " of 12", monthsBad ? "⚠ " + monthsBad + " month(s) do not add up" : tot.n ? "all balances add up ✓" : "none yet", monthsBad ? "#dc2626" : "#7c3aed")}
      </div>

      {/* bridge table */}
      <div style={{ ...card, padding: 0, overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: detail ? 1560 : 1180 }}>
            <thead>
              <tr>
                <th style={{ ...th, textAlign: "left" }}>Month</th>
                <th style={th}>Our sales<br /><span style={{ fontWeight: 600, textTransform: "none" }}>(dashboard)</span></th>
                <th style={th}>+ Later<br />refunded</th>
                <th style={th}>= Customers<br />paid</th>
                <th style={{ ...th, borderLeft: "2px solid #e2e8f0" }}>Bank:<br />Shopify</th>
                <th style={th}>Bank:<br />transfers</th>
                <th style={th}>Bank:<br />other in</th>
                <th style={th}>= Bank total<br />money in</th>
                <th style={{ ...th, color: "#b45309" }}>Difference<br /><span style={{ fontWeight: 600, textTransform: "none" }}>(paid − Shopify − transfers)</span></th>
                <th style={th}>Running<br />difference</th>
                {detail && <>
                  <th style={{ ...th, borderLeft: "2px solid #e2e8f0" }}>Ours:<br />Shopify orders</th>
                  <th style={th}>Shopify<br />diff</th>
                  <th style={th}>Ours:<br />direct</th>
                  <th style={th}>Transfers<br />diff</th>
                </>}
                <th style={{ ...th, borderLeft: "2px solid #e2e8f0" }}>Statement<br />check</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.k} style={{ background: r.b ? "white" : "#fcfcfd" }}>
                  <td style={{ ...td, textAlign: "left", fontWeight: 800, color: "#0f172a" }}>{monthLabel(r.k)}</td>
                  <td style={{ ...td, fontWeight: 700, color: r.o.net ? "#0f172a" : "#cbd5e1" }}>{r.o.net ? money(r.o.net) : "—"}</td>
                  <td style={{ ...td, color: r.o.refunded ? "#dc2626" : "#cbd5e1" }}>{r.o.refunded ? money(r.o.refunded) : "—"}</td>
                  <td style={{ ...td, fontWeight: 700 }}>{r.paid ? money(r.paid) : "—"}</td>
                  {r.b ? <>
                    <td style={{ ...td, borderLeft: "2px solid #e2e8f0" }}>{r.shopify ? money(r.shopify) : "—"}</td>
                    <td style={td}>{r.transfers ? money(r.transfers) : "—"}</td>
                    <td style={{ ...td, color: r.otherIn ? "#64748b" : "#cbd5e1" }}>{r.otherIn ? money(r.otherIn) : "—"}</td>
                    <td style={{ ...td, fontWeight: 800, color: "#0f172a" }}>{money(r.totalIn)}</td>
                    <td style={{ ...td, fontWeight: 800, color: diffColor(r.diff), background: Math.abs(r.diff) < 0.5 ? "white" : "#fffbeb" }}>{moneyS(r.diff)}</td>
                    <td style={{ ...td, color: "#475569" }}>{moneyS(r.run)}</td>
                    {detail && <>
                      <td style={{ ...td, borderLeft: "2px solid #e2e8f0" }}>{money(r.o.paidShop)}</td>
                      <td style={{ ...td, color: diffColor(r.dShop) }}>{moneyS(r.dShop)}</td>
                      <td style={td}>{money(r.o.paidDirect)}</td>
                      <td style={{ ...td, color: diffColor(r.dDirect) }}>{moneyS(r.dDirect)}</td>
                    </>}
                    <td style={{ ...td, borderLeft: "2px solid #e2e8f0", fontWeight: 800, color: r.b.ok === false || r.cont === false ? "#dc2626" : r.b.ok === true ? "#16a34a" : "#94a3b8" }}
                      title={(r.b.opening != null ? "Opening " + money(r.b.opening) + " → closing " + money(r.b.closing) + " · " + r.b.count + " transactions · " + (r.b.file || "") : "") + (r.cont === true ? " · continues from previous month's closing balance" : r.cont === false ? " · does NOT continue from previous month's closing balance" : "")}>
                      {r.b.ok === false ? "⚠ check" : r.cont === false ? "⚠ gap before" : r.b.ok === true ? "✓ complete" : "n/a"}
                    </td>
                  </> : <>
                    <td colSpan={detail ? 11 : 7} style={{ ...td, textAlign: "center", color: "#cbd5e1", borderLeft: "2px solid #e2e8f0", fontSize: 11.5 }}>
                      {r.o.net || r.o.refunded ? "no statement imported yet" : "—"}
                    </td>
                  </>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td style={{ ...td, textAlign: "left", fontWeight: 900, background: "#f8fafc", borderTop: "2px solid #e2e8f0" }}>Total ({tot.n} mo.)</td>
                {[tot.net, tot.refunded, tot.paid].map((v, i) => <td key={i} style={{ ...td, fontWeight: 900, background: "#f8fafc", borderTop: "2px solid #e2e8f0" }}>{money(v)}</td>)}
                {[tot.shopify, tot.transfers, tot.otherIn, tot.totalIn].map((v, i) => <td key={i} style={{ ...td, fontWeight: 900, background: "#f8fafc", borderTop: "2px solid #e2e8f0", borderLeft: i === 0 ? "2px solid #e2e8f0" : undefined }}>{money(v)}</td>)}
                <td style={{ ...td, fontWeight: 900, background: "#fffbeb", borderTop: "2px solid #e2e8f0", color: "#b45309" }}>{moneyS(tot.diff)}</td>
                <td style={{ ...td, background: "#f8fafc", borderTop: "2px solid #e2e8f0" }} />
                {detail && [tot.paidShop, tot.dShop, tot.paidDirect, tot.dDirect].map((v, i) => <td key={i} style={{ ...td, fontWeight: 900, background: "#f8fafc", borderTop: "2px solid #e2e8f0", borderLeft: i === 0 ? "2px solid #e2e8f0" : undefined }}>{moneyS(v)}</td>)}
                <td style={{ ...td, background: "#f8fafc", borderTop: "2px solid #e2e8f0", borderLeft: "2px solid #e2e8f0" }} />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* exact statement figures */}
      <div style={{ ...card, padding: 0, overflow: "hidden", marginTop: 16 }}>
        <div style={{ padding: "12px 16px", borderBottom: "1px solid #f1f5f9" }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>🏦 Bank statement — exact monthly figures</div>
          <div style={{ fontSize: 11.5, color: "#64748b" }}>Straight from the imported Starling statements: opening balance + money in − money out = closing balance. Tick these against the statement itself.</div>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, minWidth: detail ? 1500 : 760 }}>
            <thead>
              <tr>
                <th style={{ ...th, textAlign: "left" }}>Month</th>
                <th style={th}>Opening<br />balance</th>
                <th style={th}>Money in</th>
                <th style={th}>Money out</th>
                <th style={th}>Closing<br />balance</th>
                <th style={th}>Transactions</th>
                {detail && <>
                  <th style={{ ...th, borderLeft: "2px solid #e2e8f0" }}>In:<br />Shopify</th><th style={th}>In:<br />transfers</th><th style={th}>In:<br />other</th>
                  {OUT_CATS.map((c, i) => <th key={c} style={{ ...th, borderLeft: i === 0 ? "2px solid #e2e8f0" : undefined }}>Out:<br />{CAT_LABEL[c]}</th>)}
                </>}
                <th style={{ ...th, borderLeft: "2px solid #e2e8f0" }}>Check</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const b = r.b;
                const cat = (c, k) => (b && b.cats[c] ? b.cats[c][k] : 0);
                return (
                  <tr key={r.k}>
                    <td style={{ ...td, textAlign: "left", fontWeight: 800, color: "#0f172a" }}>{monthLabel(r.k)}</td>
                    {b ? <>
                      <td style={td}>{b.opening != null ? money(b.opening) : "—"}</td>
                      <td style={{ ...td, fontWeight: 700, color: "#16a34a" }}>{money(b.in)}</td>
                      <td style={{ ...td, fontWeight: 700, color: "#dc2626" }}>{money(b.out)}</td>
                      <td style={{ ...td, fontWeight: 800, color: "#0f172a" }}>{b.closing != null ? money(b.closing) : "—"}</td>
                      <td style={td}>{b.count}</td>
                      {detail && <>
                        <td style={{ ...td, borderLeft: "2px solid #e2e8f0" }}>{cat("SHOPIFY_PAYOUT", "in") ? money(cat("SHOPIFY_PAYOUT", "in")) : "—"}</td>
                        <td style={td}>{cat("WHATSAPP_SALE", "in") ? money(cat("WHATSAPP_SALE", "in")) : "—"}</td>
                        <td style={td}>{r.otherIn ? money(r.otherIn) : "—"}</td>
                        {OUT_CATS.map((c, i) => <td key={c} style={{ ...td, borderLeft: i === 0 ? "2px solid #e2e8f0" : undefined, color: cat(c, "out") ? "#374151" : "#cbd5e1" }}>{cat(c, "out") ? money(cat(c, "out")) : "—"}</td>)}
                      </>}
                      <td style={{ ...td, borderLeft: "2px solid #e2e8f0", fontWeight: 800, color: b.ok === false || r.cont === false ? "#dc2626" : b.ok === true ? "#16a34a" : "#94a3b8" }}>
                        {b.ok === false ? "⚠ check" : r.cont === false ? "⚠ gap before" : b.ok === true ? "✓ complete" : "n/a"}
                      </td>
                    </> : <td colSpan={detail ? 5 + 3 + OUT_CATS.length + 1 : 6} style={{ ...td, textAlign: "center", color: "#cbd5e1", fontSize: 11.5 }}>no statement imported yet</td>}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td style={{ ...td, textAlign: "left", fontWeight: 900, background: "#f8fafc", borderTop: "2px solid #e2e8f0" }}>Total ({tot.n} mo.)</td>
                <td style={{ ...td, background: "#f8fafc", borderTop: "2px solid #e2e8f0" }} />
                <td style={{ ...td, fontWeight: 900, background: "#f8fafc", borderTop: "2px solid #e2e8f0", color: "#16a34a" }}>{money(tot.totalIn)}</td>
                <td style={{ ...td, fontWeight: 900, background: "#f8fafc", borderTop: "2px solid #e2e8f0", color: "#dc2626" }}>{money(tot.totalOut)}</td>
                <td colSpan={detail ? 2 + 3 + OUT_CATS.length + 1 : 3} style={{ ...td, background: "#f8fafc", borderTop: "2px solid #e2e8f0" }} />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      {tot.unmatchedSales > 0 && <div style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 8 }}>Sales in months without a statement ({money(tot.unmatchedSales)}) are not in the totals row — import those statements to include them.</div>}

      {/* how to read */}
      <div style={{ ...card, marginTop: 14, background: "#f8fafc" }}>
        <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f172a", marginBottom: 6 }}>How to read this</div>
        <div style={{ fontSize: 12, color: "#475569", lineHeight: 1.65 }}>
          <b>Customers paid</b> = our sales (the dashboard figure) plus sales that were later refunded, because that money did reach the bank first.
          <b> Bank total money in</b> = exactly what the statement shows (Shopify payouts + customer transfers + anything else); the <b>Difference</b> compares customers paid with the Shopify + transfers part only.
          <b> Difference</b> is mostly timing (March sales landing in April), Shopify fees and refunds that Shopify deducts from payouts — so a positive difference this month usually reverses next month.
          The <b>running difference</b> is the total still “in transit” or lost to fees across the year. Other money in (loans, own transfers, anything not a sale) is kept out of the comparison. Each month is marked <b>complete</b> only when opening balance + in − out = closing balance <i>and</i> it starts where the previous month ended.
          This is a management comparison to help you and your accountant — the bank statements remain the record for VAT and HMRC.
        </div>
      </div>
    </div>
  );
}
