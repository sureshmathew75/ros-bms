/* Payments made to couriers / agents for logistics invoices.
   One payment can cover many shipments (invoices), so they are clubbed together.
   Stored in its own small table (logistics_payments) - the shipments table is not touched. */
const SB_URL = "https://fssyvdxqtruacauwygjj.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZzc3l2ZHhxdHJ1YWNhdXd5Z2pqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM0MDYwODQsImV4cCI6MjA4ODk4MjA4NH0.O8Mp89s2AXCZyvykzLmpiUeC34Hl4LV3NtLgzffJRY4";
let _sb = null;
const getSb = async () => {
  if (!_sb) {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    _sb = createClient(SB_URL, SB_KEY);
  }
  return _sb;
};
const fromRow = (r) => ({
  id: r.id,
  shopId: r.shop_id,
  date: r.pay_date || "",
  method: r.method || "",
  reference: r.reference || "",
  amount: Number(r.amount) || 0,
  total: Number(r.invoice_total) || 0,
  note: r.note || "",
  shipmentIds: Array.isArray(r.shipment_ids) ? r.shipment_ids : [],
  createdBy: r.created_by || "",
  createdAt: r.created_at || "",
});
export const loadLogisticsPayments = async (shopId) => {
  try {
    const sb = await getSb();
    const { data, error } = await sb.from("logistics_payments").select("*").eq("shop_id", shopId).order("created_at", { ascending: false });
    if (error) { console.warn("Logistics payments not loaded (create the logistics_payments table in Supabase):", error.message); return []; }
    return (data || []).map(fromRow);
  } catch (e) { console.warn("Logistics payments not loaded:", e && e.message); return []; }
};
export const addLogisticsPayment = async (p) => {
  const sb = await getSb();
  const { error } = await sb.from("logistics_payments").insert({
    id: p.id, shop_id: p.shopId, pay_date: p.date || null, method: p.method || "", reference: p.reference || "",
    amount: Number(p.amount) || 0, invoice_total: Number(p.total) || 0, note: p.note || "",
    shipment_ids: p.shipmentIds || [], created_by: p.createdBy || "",
  });
  if (error) throw new Error(error.message);
  return true;
};
export const deleteLogisticsPayment = async (id, shopId) => {
  const sb = await getSb();
  const { error } = await sb.from("logistics_payments").delete().eq("id", id).eq("shop_id", shopId);
  if (error) throw new Error(error.message);
  return true;
};

/* Inward / Outward type of each shipment (table logistics_types).
   Inward = shipping paid to bring stock in. Outward = shipping paid to deliver to customers.
   A shipment with no row here counts as Inward. Keyed by the shipment ID (SHP-xxxx). */
export const loadLogisticsTypes = async (shopId) => {
  try {
    const sb = await getSb();
    const { data, error } = await sb.from("logistics_types").select("*").eq("shop_id", shopId);
    if (error) { console.warn("Logistics types not loaded (create the logistics_types table in Supabase):", error.message); return {}; }
    const m = {};
    (data || []).forEach((r) => { m[r.shipment_key] = { direction: r.direction === "OUT" ? "OUT" : "IN", ref: r.ref || "" }; });
    return m;
  } catch (e) { console.warn("Logistics types not loaded:", e && e.message); return {}; }
};
export const saveLogisticsTypes = async (shopId, rows) => {
  if (!rows || !rows.length) return true;
  const sb = await getSb();
  const { error } = await sb.from("logistics_types").upsert(
    rows.map((r) => ({ shop_id: shopId, shipment_key: r.key, direction: r.direction === "OUT" ? "OUT" : "IN", ref: r.ref || "" })),
    { onConflict: "shop_id,shipment_key" }
  );
  if (error) throw new Error(error.message);
  return true;
};
