/* Returns & exchanges wording for the "ready to despatch" WhatsApp message — one version per shop.
   Used by SalesPanel.jsx and DispatchPanel.jsx so both send exactly the same text.
   The wording below is the ORIGINAL text. An admin can change any section in ORBIT (Despatch message wording); the saved
   version for a shop is kept in the despatch_message_sections table and used instead, until it is reset to the original. */

const RULE = "━━━━━━━━━━━━━━━━━━";

const COMMON_TOP = (contact) => `*↩️ RETURNS & EXCHANGES*

• Please inform us **within 2 days** if you wish to return the item. Requests made later will be difficult to approve.
• All return requests must be made via our WhatsApp number ${contact}. All other forms of request may not be accepted.
• Return shipping and any associated charges are the liability of the buyer.
• You can return the item for a **full refund** if the item is damaged or we sent you an incorrect item.`;

const POLICIES = {
  "ros-selections": `${COMMON_TOP("**+44 77 47 814 888**")}
• All other returns are refundable after deducting a small charge of **£2.99**, as we deliver the item free of charge.
• If you prefer an **exchange**, no deductions will be made and we will deliver the exchange item **free of charge** too. Exchange items are not returnable.`,

  // ROS Hairlines has its own approved returns wording (plain lines, no bullets) — it does not use COMMON_TOP.
  "ros-hairlines": `*↩️ RETURNS & EXCHANGES*
Please inform us within 2 days of receiving your parcel if you wish to return the item. Requests made after this period may be difficult to approve.
All return requests must be submitted via our official WhatsApp numbers: +44 77 47 814 888 / +91 889 1757 889. Requests made through any other channel may not be accepted.
Return shipping costs and any associated charges are the responsibility of the buyer.
Original shipping charges are non-refundable, regardless of the reason for return, except where otherwise required by applicable law.
You are eligible for a full refund of the item cost if the item arrives damaged or an incorrect item has been sent.
For all other returns, a service charge will be deducted from the original item cost before the refund is processed, as follows:
Item value under £100: Five pound deduction.
Item value between £100 and £200: Ten pound deduction.
Item value over £200: Twenty pound deduction.

Exchanges: If you prefer an exchange, no service charge will be deducted. The full original item cost will be credited towards your exchange item. However, the customer is responsible for the shipping cost of the exchanged item.
Thank you for your understanding and cooperation.`,

  "ros-india": `${COMMON_TOP("**+91 889 1757 889** (or call **+91 77 47 814 888**)")}
• All other returns are refundable after deducting a service charge, based on the item value:
   – Under ₹10,000: **₹250** deduction
   – ₹10,000 to ₹20,000: **₹500** deduction
   – ₹20,000 to ₹30,000: **₹1,000** deduction
   – Over ₹30,000: **₹1,500** deduction

• If you prefer an **exchange**, no deductions will be made and we will credit your account with the original item cost towards the exchange item.`,
};

/* The whole section, including the separator line that follows it. Returns "" for an unknown shop. */
const normShop = (id) => (String(id || "").startsWith("ros-india") ? "ros-india" : id);   // staff see India as "ros-india-staff"

export const returnPolicySection = (shopId) => {
  const body = sectionText("returns", shopId);
  return body ? `${body}\n\n${RULE}\n\n` : "";
};

/* "Please check your delivery address" section (text + the separator line after it).
   Left out for ROS India — pass any other shop id to get it. */
const ADDRESS_CHECK = `*🔎 IMPORTANT — PLEASE CHECK YOUR DELIVERY ADDRESS*

Please **carefully check the address shown on the label** and contact us as soon as possible if you notice any incorrect or missing information.

Delivery issue resulting from incorrect or incomplete information in the confirmed address will be the responsibility of the recipient.


This is why we strongly recommend checking the address label carefully **before or immediately after dispatch notification**, so that any genuine error can be brought to our attention at the earliest opportunity.`;
export const addressCheckSection = (shopId) => { const body = normShop(shopId) === "ros-india" ? "" : sectionText("address", shopId); return body ? `${body}\n\n${RULE}\n\n` : ""; };

/* Sits right under the tracking details in the "ready to despatch" message (all shops) so the customer sees the
   inspect-on-arrival / 2-day notification notice near the top, before the long policy text. Starts with the
   "monitor the tracking" line and ends with the closing sentence; the separator after the tracking block follows it. */
const INSPECT_LIST = {
  default: `• Size and fitting
• Colour and overall appearance
• Fabric quality and condition
• Any damage, defects or discrepancies`,
  "ros-hairlines": `• Size and fitting
• Colour and overall appearance
• Quality and condition
• Any damage or defects`,
  "ros-india": `• Size and fitting
• Colour and overall appearance
• Quality and condition
• Any damage, defects or discrepancies`,
};
const defaultInspection = (shopId) => `We kindly recommend monitoring the tracking updates until your parcel has been successfully delivered.

${RULE}

*⚠️ IMPORTANT – UPON RECEIPT OF YOUR PARCEL*

We kindly request that you inspect your item carefully upon arrival, checking the following:

${INSPECT_LIST[normShop(shopId)] || INSPECT_LIST.default}

*⚠️ Please note* that it is essential to notify us **within 2 days** of receiving your parcel if you have any concerns or wish to initiate a return. This 2-day notification period is very important, and requests received after this period may not be accepted, even though returns policy allows you 14 days from the date of delivery to return the item.

We therefore strongly recommend inspecting your item upon arrival and notifying us promptly if you have any concerns or wish to arrange a return.

Your prompt inspection and notification will help us ensure that any concerns are addressed efficiently.`;
export const inspectionNoticeSection = (shopId) => sectionText("inspect", shopId);

/* "Your parcel is expected to arrive within …" line. ROS India parcels going to Kerala (the address says Kerala, or the
   6-digit PIN is in the Kerala range 670xxx–695xxx) take 1–2 working days; every other destination keeps 1–3. */
const inKerala = (address) => /kerala/i.test(String(address || "")) || /\b(6[78]\d|69[0-5])\d{3}\b/.test(String(address || ""));
export const arrivalLine = (shopId, address) =>
  normShop(shopId) === "ros-india" && inKerala(address)
    ? "Your parcel is expected to arrive within **1–2 working days** in Kerala."
    : "Your parcel is expected to arrive within **1–3 working days**.";

/* ─────────────  Editable sections (admin edits them in ORBIT → "Despatch message wording")  ───────────── */
const SECTION_DEFAULTS = {
  delivery: `*🚚 YOUR DELIVERY*

Kindly ask you to **monitor the tracking regularly** and let us know immediately if you notice anything unusual, such as:

• An unexpected delivery delay
• An incorrect or unusual tracking update
• Any other issue with the movement of your parcel

Early notification allows us to contact the carrier promptly and take the necessary steps to assist you.`,
  markedDelivered: `*⚠️ IMPORTANT — MARKED AS DELIVERED*

If the tracking shows that your parcel has been **delivered but you have not physically received it**, please contact us **on the same day**.

This is extremely important because reporting the issue promptly gives us the best opportunity to contact the carrier, investigate the delivery and, where necessary, recover the parcel.

If you notify us **on the same day that the parcel is marked as delivered**, we will take full responsibility for raising the matter with the carrier and will do everything reasonably possible to resolve it.

If the issue is reported later, it may become more difficult for us to investigate or recover the parcel. Any loss arising from a delayed notification may therefore become the responsibility of the recipient, particularly where the carrier's investigation or recovery options have become limited.`,
  returnedParcel: `*📦 IF YOUR PARCEL IS RETURNED TO US*

If a parcel is returned to us because of **repeated unsuccessful delivery attempts**, failure to receive the parcel, an incorrect/incomplete address, **non-payment of import charges or any levy on the parcel**, or other circumstances within the recipient's control, the responsibility for the resulting return rests with the recipient.

Once the parcel is safely returned to us, we will be happy to arrange a **refund or exchange**, subject to our applicable return policy.

Please note that any **additional shipping costs and other reasonable expenses incurred as a result of the parcel being returned and subsequently re-shipped** will be the responsibility of the recipient.

We strongly recommend following the tracking updates and making the necessary arrangements to receive the parcel promptly to avoid these additional costs.`,
  international: `*🌍 INTERNATIONAL ORDERS*

For international shipments, customs regulations, import duties, taxes and clearance procedures vary from country to country.

Depending on the destination country's applicable customs regulations and tariff policies, your parcel may be subject to:

• Import duties
• Customs charges
• VAT or other taxes
• Clearance or government-imposed fees

These charges are determined by the **customs authorities of the destination country** and are completely outside our control.

Any applicable customs or import charges are the **responsibility of the customer**.

Please note that these charges are **not shipping charges**. We have already paid the applicable shipping cost for your parcel before dispatch.

If required, we will be happy to provide the relevant **shipping invoice or proof of postage** upon request.`,
  commitment: `*💜 OUR COMMITMENT TO YOU*

We genuinely appreciate your order and your trust in {signoff}.

Our aim is to make sure your parcel reaches you **safely and securely**. Your cooperation in checking the address, monitoring the tracking and informing us promptly of any unusual activity helps us resolve any delivery issues as quickly as possible.

Thank you for your trust and continued support.

We hope you enjoy your purchase! 💜
*{signoff}*`,
};

/* Sections in the order they appear in the message. Separator lines between them are added automatically. */
export const DESPATCH_SECTIONS = [
  { key: "inspect",         title: "Inspect on arrival",           hint: "Sits under the tracking details: monitor the tracking, inspect the parcel, tell us within 2 days." },
  { key: "address",         title: "Check the delivery address",   hint: "Asks the customer to check the label. Not used for ROS India.", notFor: ["ros-india"] },
  { key: "delivery",        title: "Your delivery (monitor tracking)", hint: "Asks the customer to watch the tracking and report anything unusual." },
  { key: "markedDelivered", title: "Marked as delivered",          hint: "What to do if tracking says delivered but the parcel hasn't arrived." },
  { key: "returns",         title: "Returns & exchanges",          hint: "The returns / exchange policy with the service charges for this shop." },
  { key: "returnedParcel",  title: "If the parcel is returned to us", hint: "Who is responsible when a parcel comes back undelivered." },
  { key: "international",   title: "International orders",         hint: "Customs, import duties and taxes." },
  { key: "commitment",      title: "Our commitment (closing)",     hint: "Thank-you message at the end.  {signoff} becomes the shop name (e.g. ROS India).", vars: ["{signoff}"] },
];

/* The original wording of a section for a shop ("" when the section does not apply to that shop). */
export const defaultSection = (key, shopId) => {
  const sid = normShop(shopId);
  if (key === "returns") return POLICIES[sid] || "";
  if (key === "address") return sid === "ros-india" ? "" : ADDRESS_CHECK;
  if (key === "inspect") return defaultInspection(shopId);
  return SECTION_DEFAULTS[key] || "";
};

/* Saved versions from the database, per shop: { shopId: { sectionKey: text } } — loaded once by ORBIT (App.jsx). */
let OVERRIDES = {};
export const setDespatchOverrides = (shopId, map) => { OVERRIDES = { ...OVERRIDES, [normShop(shopId)]: { ...(map || {}) } }; };
export const allSavedSections = (shopId) => ({ ...(OVERRIDES[normShop(shopId)] || {}) });
export const savedSection = (key, shopId) => (OVERRIDES[normShop(shopId)] || {})[key];

/* The wording to use now: the saved version if an admin changed it, else the original. {signoff} is filled in by the caller. */
export function sectionText(key, shopId, vars = {}) {
  const saved = savedSection(key, shopId);
  let t = (typeof saved === "string" && saved.trim()) ? saved.trim() : defaultSection(key, shopId);
  Object.keys(vars).forEach(v => { t = t.split("{" + v + "}").join(vars[v]); });
  return t;
}

/* Sections that sit between separator lines in the message body (the caller adds the separators). */
export const despatchSection = (key, shopId, vars = {}) => sectionText(key, shopId, vars);
