/* "Awaiting Details" — a bank payment the admin has recorded (who paid, how much, which account) before anyone knows
   who the customer is or what they bought. Staff add the customer / items later from Sales → "Add details".
   It is just a tag on the sale, so no database change is needed.
   A sale only counts as awaiting while it is tagged AND is still missing its customer, or its items. Once the customer is
   known and the items are filled in — or the payment is linked to an earlier order (manual link, Part or Final), whose
   items it shares — it is complete, even if the old tag was left on it. */
export const AWAITING_TAG = "Awaiting Details";
const hasText = (v) => String(v == null ? "" : v).trim() !== "";
const isLinked = (s) => !!s.manualLinkGroup || ["PART", "FINAL"].includes(String(s.paymentType || "").toUpperCase());
export const isAwaitingDetails = (s) =>
  !!s &&
  String(s.tag || "").split(",").map((t) => t.trim()).includes(AWAITING_TAG) &&
  !(hasText(s.customer) && (hasText(s.item) || isLinked(s)));
