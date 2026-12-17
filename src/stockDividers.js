/* Tiny Supabase REST helper for the Stock sheet "category bars" (admin-added title bars between products).
   Same project URL / anon key the rest of the app already uses. */
const SB_URL = "https://fssyvdxqtruacauwygjj.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZzc3l2ZHhxdHJ1YWNhdXd5Z2pqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM0MDYwODQsImV4cCI6MjA4ODk4MjA4NH0.O8Mp89s2AXCZyvykzLmpiUeC34Hl4LV3NtLgzffJRY4";
const H = { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" };
const T = SB_URL + "/rest/v1/stock_dividers";

export async function loadStockDividers(shopId) {
  const r = await fetch(T + "?shop_id=eq." + encodeURIComponent(shopId) + "&select=*&limit=1000", { headers: H });
  if (!r.ok) throw new Error("load failed (" + r.status + ")");
  return r.json();
}

/* One bar sits directly above one product, so (shop_id, before_item_id) is the key. */
export async function saveStockDivider(row) {
  const r = await fetch(T + "?on_conflict=shop_id,before_item_id", {
    method: "POST", headers: { ...H, Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row),
  });
  if (!r.ok) throw new Error("save failed (" + r.status + ")");
}

export async function deleteStockDivider(shopId, beforeItemId) {
  const r = await fetch(T + "?shop_id=eq." + encodeURIComponent(shopId) + "&before_item_id=eq." + encodeURIComponent(beforeItemId), { method: "DELETE", headers: H });
  if (!r.ok) throw new Error("delete failed (" + r.status + ")");
}

export async function moveStockDivider(shopId, fromId, toId) {
  const r = await fetch(T + "?shop_id=eq." + encodeURIComponent(shopId) + "&before_item_id=eq." + encodeURIComponent(fromId), {
    method: "PATCH", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify({ before_item_id: toId }),
  });
  if (!r.ok) throw new Error("move failed (" + r.status + ")");
}
