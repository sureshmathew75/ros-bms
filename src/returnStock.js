/* Returned Stock — one row per returned ITEM (not per return).
   A return that holds several items ("Curtain Bang(x1), Plain Updo(x1)" or "A AND B") is shown as one row for each item, so each one
   can have its own stock status, buyer (Resold To / linked sale), verified date and remarks.
   A return with a single item works exactly as before (its own fields). For several items the per-item state is kept in the
   return's `stockLines` (returns.stock_lines, JSON): [{ k, s, to, date, sale, vAt, vBy, note }], in item order. */

/* "A(x1), B(x2) AND C" → [{ name: "A" }, { name: "B", unit: "1 of 2" }, { name: "B", unit: "2 of 2" }, { name: "C" }] */
export const splitReturnUnits = (text) => {
  let t = String(text || "");
  if (t.startsWith("__LINES__:")) { const i = t.indexOf("\n"); t = i >= 0 ? t.slice(i + 1) : ""; }
  const out = [];
  t.split(/\s*(?:\n|;|,|\s\+\s|\sand\s)\s*/i).map(p => p.trim()).filter(Boolean).forEach(part => {
    const m = part.match(/^(.*?)\s*(?:\(\s*[xX×]\s*(\d+)\s*\)?|×\s*(\d+))\s*$/);
    const name = (m ? m[1] : part).trim();
    const qty = Math.min(10, Math.max(1, m ? Number(m[2] || m[3]) || 1 : 1));
    if (!name) return;
    for (let i = 1; i <= qty; i++) out.push({ name, unit: qty > 1 ? i + " of " + qty : "" });
  });
  return out.length ? out : [{ name: String(text || "").trim(), unit: "" }];
};

const lineKey = (u) => (u.name + "|" + (u.unit || "")).toLowerCase().replace(/\s+/g, " ");

// row field  →  stored line field
export const LINE_FIELDS = { stockStatus: "s", resoldTo: "to", resoldDate: "date", resoldSaleId: "sale", stockVerifiedAt: "vAt", stockVerifiedBy: "vBy", staffNotes: "note" };

const inherited = (ret, i) => ({
  s: ret.stockStatus || "in_office", to: ret.resoldTo || "", date: ret.resoldDate || "", sale: ret.resoldSaleId || "",
  vAt: ret.stockVerifiedAt || "", vBy: ret.stockVerifiedBy || "", note: i === 0 ? (ret.staffNotes || "") : "",
});

/* Rows for the Returned Stock list. `row.id` is unique per item (the return id for a single item, "<id>#<n>" for the n-th item of a
   several-item return); `row._ret` is the real return, `row._idx` the item's position, `row._first` true for the first item. */
export const returnStockRows = (returns, statuses = ["RETURN_RECEIVED", "EXCHANGED", "REFUNDED", "EXCHANGE_REFUND"]) => {
  const rows = [];
  (returns || []).filter(r => statuses.includes(r.status)).forEach(ret => {
    const units = splitReturnUnits(ret.item);
    if (units.length <= 1) { rows.push({ ...ret, _ret: ret, _idx: 0, _first: true, _multi: false, _count: 1, _unit: "" }); return; }
    const saved = Array.isArray(ret.stockLines) ? ret.stockLines : [];
    units.forEach((u, i) => {
      const k = lineKey(u);
      const st = saved.find(x => x && x.k === k) || null;
      const v = st || inherited(ret, i);
      rows.push({
        ...ret, id: ret.id + "#" + i, item: u.name, _unit: u.unit, _ret: ret, _idx: i, _first: i === 0, _multi: true, _count: units.length,
        stockStatus: v.s || "in_office", resoldTo: v.to || "", resoldDate: v.date || "", resoldSaleId: v.sale || "",
        stockVerifiedAt: v.vAt || "", stockVerifiedBy: v.vBy || "", staffNotes: v.note || "",
        // refund is one amount for the whole return: shown on the first item only
        ...(i === 0 ? {} : { refundAmount: 0, refundDate: "", exchangeDate: ret.exchangeDate }),
      });
    });
  });
  return rows;
};

/* The return with one item's fields changed. `patch` uses the row field names (stockStatus, resoldTo, resoldDate, resoldSaleId,
   stockVerifiedAt, stockVerifiedBy, staffNotes). For a single-item return the fields are simply changed on the return. */
export const applyRowChange = (row, patch) => {
  const ret = row._ret;
  if (!row._multi) return { ...ret, ...patch };
  const units = splitReturnUnits(ret.item);
  const saved = Array.isArray(ret.stockLines) ? ret.stockLines : [];
  const lines = units.map((u, i) => {
    const k = lineKey(u);
    const st = saved.find(x => x && x.k === k) || inherited(ret, i);
    const line = { k, s: st.s || "in_office", to: st.to || "", date: st.date || "", sale: st.sale || "", vAt: st.vAt || "", vBy: st.vBy || "", note: st.note || "" };
    if (i === row._idx) Object.keys(patch).forEach(f => { if (LINE_FIELDS[f]) line[LINE_FIELDS[f]] = patch[f]; });
    return line;
  });
  const anyIn = lines.some(l => l.s === "in_office");
  const agg = anyIn ? "in_office" : (patch.stockStatus || lines[row._idx].s || "resold");
  const { refundAmount, refundDate } = patch;   // a change to the whole return (e.g. refund amount) goes on the return itself
  return { ...ret, stockLines: lines, stockStatus: agg, ...(refundAmount !== undefined ? { refundAmount } : {}), ...(refundDate !== undefined ? { refundDate } : {}) };
};

/* Items of the return that are still physically in the office (used by the stock cards and the weekly routine count). */
export const inOfficeRows = (returns) => returnStockRows(returns).filter(r => (r.stockStatus || "in_office") === "in_office");
