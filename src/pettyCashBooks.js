/* Tiny Supabase REST helper for Petty Cash "closed books" (Check & Clear Cash).
   Same project URL / anon key the rest of the app already uses (copied from src/db.js by the installer). */
const SB_URL = "https://fssyvdxqtruacauwygjj.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZzc3l2ZHhxdHJ1YWNhdXd5Z2pqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM0MDYwODQsImV4cCI6MjA4ODk4MjA4NH0.O8Mp89s2AXCZyvykzLmpiUeC34Hl4LV3NtLgzffJRY4";
const H = { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" };
const T = SB_URL + "/rest/v1/petty_cash_closings";

/* All closed books of a shop, oldest first. `ids` = the petty-cash entry ids that belong to each closed book. */
export async function loadPettyCashClosings(shopId) {
  const r = await fetch(T + "?shop_id=eq." + encodeURIComponent(shopId) + "&select=*&order=closed_at.asc&limit=1000", { headers: H });
  if (!r.ok) throw new Error("load failed (" + r.status + ")");
  const rows = await r.json();
  return rows.map((c) => {
    let ids = [];
    try { ids = JSON.parse(c.record_ids || "[]").map(String); } catch (e) { ids = []; }
    return { ...c, ids };
  });
}

export async function savePettyCashClosing(row) {
  const r = await fetch(T, { method: "POST", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify(row) });
  if (!r.ok) throw new Error("save failed (" + r.status + ")");
}
