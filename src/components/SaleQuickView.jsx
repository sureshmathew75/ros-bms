import React from "react";
import ReactDOM from "react-dom";
import { saleItemNames } from "./ReturnBrief";
import { saleDateIso } from "./SaleLinkInput";

/* SaleQuickView — the sale behind a stock entry, opened from the customer name in a Stock Sheet popup.
   A side card (bottom sheet on a phone) with the order at a glance: who, what, how much, where it is now.
   "Edit sale" opens the normal Edit Sale form on top of it, so nothing is saved differently from the Sales page. */

const ARIAL = "Arial, Helvetica, sans-serif";
const NON_WORD = new RegExp("[^a-z0-9\\u0d00-\\u0d7f]+", "g");   // keeps letters, digits and Malayalam
const norm = (s) => String(s || "").toLowerCase().replace(NON_WORD, " ").trim();
const dayText = (raw) => {
  const iso = saleDateIso(raw);
  if (!iso) return String(raw || "");
  try { return new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); } catch { return iso; }
};
const daysApart = (a, b) => {
  const x = saleDateIso(a), y = saleDateIso(b);
  if (!x || !y) return 9999;
  return Math.abs((new Date(x) - new Date(y)) / 86400000);
};

// Lines of a sale as {name, qty, price} — saved lines when there are any, else the old "NAME(x2), NAME" item text.
const linesOf = (sale) => {
  if (Array.isArray(sale.saleLines) && sale.saleLines.length) {
    return sale.saleLines.map(l => ({ name: String(l.name || "").trim(), qty: Number(l.qty) || 1, price: Number(l.price) || 0 })).filter(l => l.name);
  }
  return saleItemNames(sale).map(t => {
    const m = String(t).match(/^(.*?)\s*(?:\(x(\d+)\)|×\s*(\d+))\s*$/i);
    return { name: (m ? m[1] : String(t)).trim(), qty: m ? Number(m[2] || m[3]) || 1 : 1, price: 0 };
  }).filter(l => l.name);
};

const STATUS_TONE = {
  FULFILLED: ["#166534", "#dcfce7", "#86efac"], DELIVERED: ["#166534", "#dcfce7", "#86efac"],
  PENDING: ["#854d0e", "#fef9c3", "#fde047"],
};
const tone = (st) => STATUS_TONE[String(st || "").toUpperCase()] || ["#9a3412", "#ffedd5", "#fdba74"];

const Field = ({ label, children, wide }) => (
  <div style={{ gridColumn: wide ? "1 / -1" : undefined, minWidth: 0 }}>
    <div style={{ fontSize: 9.5, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 2 }}>{label}</div>
    <div style={{ fontSize: 12.5, color: "#0f172a", fontWeight: 600, lineHeight: 1.4, wordBreak: "break-word" }}>{children}</div>
  </div>
);
const Card = ({ title, children, style }) => (
  <div style={{ background: "white", border: "1px solid #e5eaf1", borderRadius: 12, padding: "12px 14px", marginBottom: 10, ...style }}>
    {title && <div style={{ fontSize: 10, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 9 }}>{title}</div>}
    {children}
  </div>
);

export default function SaleQuickView({ movement, itemName = "", sales = [], shop = {}, onClose, onEdit, subject = "stock entry", entryNote = "" }) {
  const accent = shop.accent || "#be185d";
  const sym = shop.symbol || "₹";
  const money = (n) => sym + (Number(n) || 0).toLocaleString(sym === "₹" ? "en-IN" : "en-GB", { maximumFractionDigits: 2 });
  const isMob = typeof window !== "undefined" && window.innerWidth < 640;

  // Which sale? The one the entry is linked to; otherwise every sale in this customer's name (best match first).
  const linked = movement.saleId ? (sales || []).find(s => s.id === movement.saleId) : null;
  const cname = norm(movement.customer);
  const byName = React.useMemo(() => {
    if (cname.length < 2) return [];
    const it = norm(itemName);
    return (sales || []).filter(s => norm(s.customer) === cname || (cname.length > 3 && norm(s.customer).includes(cname)))
      .map(s => ({ s, hasItem: !!it && linesOf(s).some(l => norm(l.name).includes(it) || it.includes(norm(l.name))), gap: daysApart(s.date, movement.date) }))
      .sort((a, b) => (b.hasItem - a.hasItem) || (a.gap - b.gap))
      .map(x => x.s);
  }, [sales, cname, itemName, movement.date]);
  const candidates = linked ? [linked, ...byName.filter(s => s.id !== linked.id)] : byName;

  const [pickedId, setPickedId] = React.useState(candidates[0] ? candidates[0].id : "");
  const sale = candidates.find(s => s.id === pickedId) || candidates[0] || null;
  React.useEffect(() => { const h = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);

  const st = sale ? String(sale.ful || sale.status || "PENDING").toUpperCase() : "";
  const [stFg, stBg, stBd] = tone(st);
  const lines = sale ? linesOf(sale) : [];
  const it = norm(itemName);
  const phoneDigits = sale ? String(sale.phone || "").replace(/[^\d]/g, "") : "";
  const sub = lines.reduce((a, l) => a + (l.price ? l.price * l.qty : 0), 0);
  const unitLabel = !sale ? "" : sale.dispatchFrom === "India-Unit1" ? "🇮🇳 Unit 1" : sale.dispatchFrom === "India-Unit2" ? "🇮🇳 Unit 2" : sale.dispatchFrom === "UK-Unit" ? "🇬🇧 UK Unit" : (sale.dispatchFrom || "");

  // Order journey: ordered → dispatched → delivered
  const steps = sale ? [
    { k: "Ordered", done: true, when: dayText(sale.date) },
    { k: "Dispatched", done: !!(sale.sentDate || sale.trackingNo || st === "FULFILLED"), when: sale.sentDate ? dayText(sale.sentDate) : "" },
    { k: "Delivered", done: !!sale.deliveryDate, when: sale.deliveryDate ? dayText(sale.deliveryDate) : "" },
  ] : [];

  const panel = (
    <div style={{ position: "fixed", inset: 0, zIndex: 58, display: "flex", justifyContent: "flex-end", alignItems: isMob ? "flex-end" : "stretch", fontFamily: ARIAL }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(15,23,42,0.42)", backdropFilter: "blur(3px)" }} />
      <div style={{ position: "relative", width: isMob ? "100%" : 460, maxWidth: "100%", height: isMob ? "90vh" : "100%", background: "#f4f6fa", display: "flex", flexDirection: "column", boxShadow: "-12px 0 40px rgba(15,23,42,0.28)", borderRadius: isMob ? "20px 20px 0 0" : 0, overflow: "hidden" }}>
        {/* header */}
        <div style={{ flexShrink: 0, padding: "16px 18px 14px", background: "linear-gradient(135deg," + accent + " 0%," + accent + "cc 100%)", color: "white" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase", opacity: 0.85 }}>Sale behind this {subject}</div>
              <div style={{ fontSize: 19, fontWeight: 800, marginTop: 2, textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sale ? sale.customer : (movement.customer || "—")}</div>
              {sale && <div style={{ fontSize: 12, opacity: 0.92, marginTop: 3, fontFamily: ARIAL }}>{sale.id} · {dayText(sale.date)}</div>}
            </div>
            <button onClick={onClose} title="Close" style={{ fontFamily: "inherit", width: 30, height: 30, borderRadius: "50%", border: "none", background: "rgba(255,255,255,0.22)", color: "white", fontSize: 18, cursor: "pointer", lineHeight: 1, flexShrink: 0 }}>×</button>
          </div>
          {sale && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
              <span style={{ fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 999, background: stBg, color: stFg, border: "1px solid " + stBd }}>{st}</span>
              {sale.paymentType && sale.paymentType !== "FULL" && <span style={{ fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 999, background: "rgba(255,255,255,0.2)" }}>{String(sale.paymentType).charAt(0) + String(sale.paymentType).slice(1).toLowerCase()} payment</span>}
              {unitLabel && <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: "rgba(255,255,255,0.2)" }}>{unitLabel}</span>}
              {sale.verified && <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: "rgba(255,255,255,0.2)" }}>✓ Verified</span>}
            </div>
          )}
        </div>

        {/* body */}
        <div style={{ flex: 1, overflowY: "auto", padding: "14px 16px 8px" }}>
          {/* how this was found */}
          <div style={{ fontSize: 11.5, lineHeight: 1.45, padding: "8px 11px", borderRadius: 10, marginBottom: 12,
            background: linked ? "#f0fdf4" : "#fffbeb", border: "1px solid " + (linked ? "#bbf7d0" : "#fde68a"), color: linked ? "#166534" : "#92400e" }}>
            {linked
              ? <>🔗 This {subject} is <b>linked</b> to this sale.</>
              : sale
                ? <>Found by customer name — this {subject} isn't linked to an invoice{candidates.length > 1 ? <>, and <b>{candidates.length} sales</b> match "{movement.customer}". Pick the right one below.</> : "."}</>
                : <>No sale found for "<b>{movement.customer || "—"}</b>" — this {subject} has no linked invoice{movement.customer ? " and the name doesn't match any sale" : ""}.</>}
            <div style={{ marginTop: 3, color: "#64748b" }}>
              {entryNote ? entryNote : <>Stock entry: <b>{movement.type === "restock" ? "Added" : "Sold"} {Number(movement.qty) || 0}</b>{itemName ? " · " + itemName.toUpperCase() : ""} · {dayText(movement.date)}</>}
            </div>
          </div>

          {candidates.length > 1 && (
            <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8, marginBottom: 4 }}>
              {candidates.slice(0, 12).map(c => (
                <button key={c.id} onClick={() => setPickedId(c.id)}
                  style={{ flexShrink: 0, padding: "6px 10px", borderRadius: 10, cursor: "pointer", fontFamily: "inherit", textAlign: "left",
                    border: "1.5px solid " + (c.id === (sale && sale.id) ? accent : "#dbe3ee"), background: c.id === (sale && sale.id) ? accent + "14" : "white" }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#0f172a", fontFamily: ARIAL }}>{c.id}</div>
                  <div style={{ fontSize: 10, color: "#64748b" }}>{dayText(c.date)} · {money(c.amount)}</div>
                </button>
              ))}
            </div>
          )}

          {sale && (<>
            {/* money */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
              <div style={{ background: "white", border: "1px solid #e5eaf1", borderRadius: 12, padding: "10px 12px" }}>
                <div style={{ fontSize: 9.5, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.07em" }}>Amount received</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#0f172a", fontFamily: ARIAL, marginTop: 2 }}>{money(sale.amount)}</div>
              </div>
              <div style={{ background: "white", border: "1px solid #e5eaf1", borderRadius: 12, padding: "10px 12px" }}>
                <div style={{ fontSize: 9.5, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.07em" }}>Payment to</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: "#0f172a", marginTop: 5 }}>{sale.pay === "BANK" ? "SIB" : (sale.pay || "—")}</div>
                {sale.expectedTotal ? <div style={{ fontSize: 10.5, color: "#92400e", fontWeight: 700 }}>Deal total {money(sale.expectedTotal)}</div> : null}
              </div>
            </div>

            {/* items */}
            <Card title={"Items (" + lines.length + ")"}>
              {lines.length === 0 && <div style={{ fontSize: 12, color: "#94a3b8" }}>No item lines saved on this sale.</div>}
              {lines.map((l, i) => {
                const hit = it && (norm(l.name).includes(it) || it.includes(norm(l.name)));
                return (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderTop: i ? "1px solid #f1f5f9" : "none" }}>
                    <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 700, color: "#0f172a", textTransform: "uppercase" }}>
                      {l.name}
                      {hit && <span style={{ marginLeft: 6, fontSize: 9.5, fontWeight: 800, color: accent, background: accent + "14", border: "1px solid " + accent + "44", borderRadius: 999, padding: "1px 7px", textTransform: "none", whiteSpace: "nowrap" }}>this stock item</span>}
                    </div>
                    <div style={{ fontSize: 11.5, color: "#64748b", whiteSpace: "nowrap" }}>× {l.qty}</div>
                    {l.price > 0 && <div style={{ fontSize: 12, fontWeight: 800, fontFamily: ARIAL, color: "#0f172a", minWidth: 64, textAlign: "right" }}>{money(l.price * l.qty)}</div>}
                  </div>
                );
              })}
              {(Number(sale.discount) > 0 || Number(sale.otherCharges) > 0) && (
                <div style={{ borderTop: "1px dashed #dbe3ee", marginTop: 4, paddingTop: 6, fontSize: 11.5, color: "#64748b", display: "grid", gap: 3 }}>
                  {sub > 0 && <div style={{ display: "flex", justifyContent: "space-between" }}><span>Items</span><span style={{ fontFamily: ARIAL }}>{money(sub)}</span></div>}
                  {Number(sale.discount) > 0 && <div style={{ display: "flex", justifyContent: "space-between" }}><span>Discount</span><span style={{ fontFamily: ARIAL, color: "#166534" }}>− {money(sale.discount)}</span></div>}
                  {Number(sale.otherCharges) > 0 && <div style={{ display: "flex", justifyContent: "space-between" }}><span>{sale.otherChargesLabel || "Other charges"}</span><span style={{ fontFamily: ARIAL }}>+ {money(sale.otherCharges)}</span></div>}
                </div>
              )}
            </Card>

            {/* journey */}
            <Card title="Order journey">
              <div style={{ display: "flex", alignItems: "flex-start" }}>
                {steps.map((s, i) => (
                  <React.Fragment key={s.k}>
                    {i > 0 && <div style={{ flex: 1, height: 2, marginTop: 10, background: s.done ? accent : "#e2e8f0" }} />}
                    <div style={{ textAlign: "center", minWidth: 74 }}>
                      <div style={{ width: 22, height: 22, borderRadius: "50%", margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 800,
                        background: s.done ? accent : "white", color: s.done ? "white" : "#94a3b8", border: "2px solid " + (s.done ? accent : "#cbd5e1") }}>{s.done ? "✓" : i + 1}</div>
                      <div style={{ fontSize: 11, fontWeight: 800, color: s.done ? "#0f172a" : "#94a3b8", marginTop: 4 }}>{s.k}</div>
                      <div style={{ fontSize: 10, color: "#64748b", minHeight: 12 }}>{s.when}</div>
                    </div>
                  </React.Fragment>
                ))}
              </div>
              {sale.trackingNo ? <div style={{ marginTop: 10, fontSize: 11.5, color: "#475569" }}>📦 Tracking: <b style={{ fontFamily: ARIAL }}>{sale.trackingNo}</b></div> : null}
            </Card>

            {/* customer + details */}
            <Card title="Customer & details">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px 14px" }}>
                <Field label="Phone">{sale.phone ? (
                  <span>{sale.phone}{phoneDigits.length >= 8 && <>
                    {" "}<a href={"tel:+" + phoneDigits.replace(/^\+/, "")} title="Call" style={{ textDecoration: "none" }}>📞</a>
                    {" "}<a href={"https://wa.me/" + phoneDigits} target="_blank" rel="noreferrer" title="WhatsApp" style={{ textDecoration: "none" }}>💬</a></>}</span>
                ) : "—"}</Field>
                <Field label="Paid by">{sale.paidBy || "—"}</Field>
                {sale.paymentMethod ? <Field label="Payment method">{sale.paymentMethod}</Field> : null}
                {sale.shopInvoiceNo ? <Field label="Shop / Shopify no.">{sale.shopInvoiceNo}</Field> : null}
                <Field label="Dispatch unit">{unitLabel || "—"}</Field>
                {sale.tag ? <Field label="Tags">{sale.tag}</Field> : null}
                <Field label="Address" wide>{sale.address || "—"}</Field>
                {(sale.rem || sale.remarks) ? <Field label="Remarks" wide>{sale.rem || sale.remarks}</Field> : null}
              </div>
            </Card>
          </>)}
        </div>

        {/* footer */}
        <div style={{ flexShrink: 0, display: "flex", gap: 10, padding: "12px 16px", background: "white", borderTop: "1px solid #e5eaf1" }}>
          <button onClick={onClose} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid #e2e8f0", background: "white", color: "#374151", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>Close</button>
          {sale && onEdit && (
            <button onClick={() => onEdit(sale)} style={{ flex: 1.6, padding: "11px 0", borderRadius: 10, border: "none", background: accent, color: "white", fontWeight: 800, fontSize: 13, cursor: "pointer", fontFamily: "inherit", boxShadow: "0 4px 12px " + accent + "55" }}>✏️ Edit sale</button>
          )}
        </div>
      </div>
    </div>
  );
  return ReactDOM.createPortal(panel, document.body);
}
