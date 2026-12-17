/* Tiny Supabase REST helper for the monthly bank summaries (no extra dependency).
   Uses the same project URL / anon key the rest of the app already uses. */
const SB_URL = "https://fssyvdxqtruacauwygjj.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZzc3l2ZHhxdHJ1YWNhdXd5Z2pqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM0MDYwODQsImV4cCI6MjA4ODk4MjA4NH0.O8Mp89s2AXCZyvykzLmpiUeC34Hl4LV3NtLgzffJRY4";
const H = { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" };
const T = SB_URL + "/rest/v1/bank_monthly";

export async function loadBankMonths(shopId) {
  const r = await fetch(T + "?shop_id=eq." + encodeURIComponent(shopId) + "&select=*&order=month.asc&limit=5000", { headers: H });
  if (!r.ok) throw new Error("load failed (" + r.status + ")");
  return r.json();
}

/* rows: [{shop_id, account, month, category, in_amt, out_amt, txn_count, opening, closing, first_date, last_date, source_file, uploaded_by}]
   Upserts the given months, then removes any stale category rows for those months (so a re-upload fully replaces a month). */
export async function saveBankMonths(rows) {
  if (!rows.length) return;
  const up = await fetch(T + "?on_conflict=shop_id,account,month,category", {
    method: "POST", headers: { ...H, Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows),
  });
  if (!up.ok) throw new Error("save failed (" + up.status + "): " + (await up.text()).slice(0, 200));
  const byMonth = {};
  rows.forEach(r => { const k = r.shop_id + "|" + r.account + "|" + r.month; (byMonth[k] || (byMonth[k] = { r, cats: [] })).cats.push(r.category); });
  for (const { r, cats } of Object.values(byMonth)) {
    const q = "?shop_id=eq." + encodeURIComponent(r.shop_id) + "&account=eq." + encodeURIComponent(r.account) + "&month=eq." + r.month +
      "&category=not.in.(" + cats.map(c => encodeURIComponent(c)).join(",") + ")";
    await fetch(T + q, { method: "DELETE", headers: H });
  }
}
