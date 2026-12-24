import { createClient } from '@supabase/supabase-js';

const url = 'https://fssyvdxqtruacauwygjj.supabase.co';
const key = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZzc3l2ZHhxdHJ1YWNhdXd5Z2pqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM0MDYwODQsImV4cCI6MjA4ODk4MjA4NH0.O8Mp89s2AXCZyvykzLmpiUeC34Hl4LV3NtLgzffJRY4';
const sb = createClient(url, key);

const today = () => new Date().toISOString().split('T')[0];

/* ═══════════════════════════════════════════════════════════
   SALES
   ═══════════════════════════════════════════════════════════ */
export const dbSaveSale = async (shopId, sale, opts = {}) => {
  if (!sb) return;

  // Core columns — guaranteed to exist in every Supabase sales table
  const core = {
    id:            String(sale.id || ''),
    shop_id:       shopId,
    customer:      String(sale.customer || ''),
    amount:        Number(sale.amount) || 0,
    status:        String(sale.ful || sale.status || ''),
    pay:           String(sale.pay || ''),
    date:          String(sale.date || today()),
    // Multi-item sales keep their item lines (name / qty / price) inside the item column as "__LINES__:{json}\n{text}".
    // Callers usually pass the decoded sale (plain item text + saleLines), so re-encode here — otherwise ANY later
    // save (tracking, status, edit …) would silently drop the per-item prices.
    item:          (Array.isArray(sale.saleLines) && sale.saleLines.length > 0 && !String(sale.item || '').startsWith('__LINES__:'))
                     ? '__LINES__:' + JSON.stringify(sale.saleLines) + '\n' + String(sale.item || '')
                     : String(sale.item || ''),
    qty:           String(sale.qty || '1'),
    shopify_order_id: sale.shopifyOrderId || null,
    contact:       String(sale.contact || ''),
    phone:         String(sale.phone || ''),
    address:       String(sale.address || ''),
    rem:           String(sale.rem || ''),
    tax_rate:      sale.taxRate !== undefined && sale.taxRate !== null ? Number(sale.taxRate) : 0,
    tax_inclusive: sale.taxInclusive !== false,
    invoice_no:    String(sale.invoiceNo || sale.id || ''),
    ful:           String(sale.ful || sale.status || ''),
    sent_date:     String(sale.sentDate || ''),
    dispatch_from:      sale.dispatchFrom || '',
    carrier:             sale.carrier || '',
    tracking_notified:   sale.trackingNotified ? true : false,
    expected_total: Number(sale.expectedTotal) || 0,
    return_req_date: String(sale.returnReqDate || ''),
    return_rcvd:   String(sale.returnRcvd || ''),
    refund_amt:    Number(sale.refundAmt) || 0,
    addressee:     String(sale.addressee || ''),
    discount:      Number(sale.discount) || 0,
    other_charges: Number(sale.otherCharges) || 0,
    other_charges_label: String(sale.otherChargesLabel || 'Other Charges'),
    re:            String(sale.re || ''),
    tag:           String(sale.tag || ''),
    phone_saved_on:  String(sale.phoneSavedOn || 'UK 888'),
    shop_invoice_no: String(sale.shopInvoiceNo || ''),
    paid_by:         String(sale.paidBy || ''),
    refund_date:     String(sale.refundDate || ''),
    exchange_date:   String(sale.exchangeDate || ''),
    adj_type:        String(sale.adjType || ''),
    adj_amt:         Number(sale.adjAmt) || 0,
    adj_date:        String(sale.adjDate || ''),
    adj_note:        String(sale.adjNote || ''),
    pur_inv_no:      String(sale.purInvNo || ''),
    pur_inv_date:    String(sale.purInvDate || ''),
    pur_amount:      Number(sale.purAmount) || 0,
    pur_other_charges: Number(sale.purOtherCharges) || 0,
    pur_other_charges_note: String(sale.purOtherChargesNote || ''),
    tracking_no:     String(sale.trackingNo || ''),
    sortpos:         sale.sortpos !== undefined && sale.sortpos !== null ? Number(sale.sortpos) : null,
    ready_to_ship:   sale.readyToShip ? true : false,
    delivery_date:        String(sale.deliveryDate || ''),
    delivery_informed:    sale.deliveryInformed ? true : false,
    delivery_time:   String(sale.deliveryTime || ''),
  };

  // Extended columns — added later; sent only if table supports them
  const extended = {
    ful:                 String(sale.ful || sale.status || ''),
    sent_date:           String(sale.sentDate || ''),
    return_req_date:     String(sale.returnReqDate || ''),
    return_rcvd:         String(sale.returnRcvd || ''),
    refund_amt:          Number(sale.refundAmt) || 0,
    addressee:           String(sale.addressee || ''),
    discount:            Number(sale.discount) || 0,
    other_charges:       Number(sale.otherCharges) || 0,
    other_charges_label: String(sale.otherChargesLabel || 'Other Charges'),
    re:                  String(sale.re || ''),
    tag:                 String(sale.tag || ''),
    flagged:             sale.flagged ? true : false,
    checked:             sale.checked ? true : false,
    sortpos:             sale.sortpos !== undefined && sale.sortpos !== null ? Number(sale.sortpos) : null,
    payment_type:        sale.paymentType || 'FULL',
    manual_link_group:   sale.manualLinkGroup || null,
    ready_to_ship:       sale.readyToShip ? true : false,
    payment_method:      String(sale.paymentMethod || ''),
    // Fulfilment Tracker's per-order staff note ("why is this delayed") —
    // deliberately a separate column from `rem` (the general sale Remarks
    // field from the Sales form), since the two are different notes and
    // saving one shouldn't ever overwrite the other. Requires the
    // sales_factory_remarks_column.sql migration to have been run — until
    // then this falls back silently (see the try/fallback below) and
    // remarks won't persist, same as any other extended column.
    factory_remarks:     String(sale.factoryRemarks || ''),
  };

  const payload = { ...core, ...extended, verified: sale.verified || false };

  // Check if record already exists
  const { data: existing } = await sb.from('sales')
    .select('id').eq('id', core.id).eq('shop_id', shopId).maybeSingle();

  // New sales / imports pass { insertOnly: true }: if that invoice number is already
  // taken in this shop, refuse to save instead of silently UPDATING (= overwriting)
  // the earlier sale that owns the number.
  if (existing && opts.insertOnly) {
    throw new Error('Invoice number ' + core.id + ' already exists in this shop — not saved, to avoid overwriting the earlier sale');
  }

  const upsert = async (data) => {
    if (existing) {
      return sb.from('sales').update(data).eq('id', core.id).eq('shop_id', shopId);
    } else {
      return sb.from('sales').insert(data);
    }
  };

  // Try full payload first, fall back to core-only if extended columns missing
  let { error } = await upsert(payload);
  let usedFallback = false;
  if (error) {
    console.warn('⚠️ Full payload failed, retrying with core columns only:', error.message);
    usedFallback = true;
    ({ error } = await upsert(core));
  }

  if (error) {
    console.error('❌ Sale save error:', JSON.stringify(error));
    throw error;
  } else {
    console.log('✅ Sale saved:', sale.id);
    // Destination country (column sales.destination_country - run the ALTER TABLE once in Supabase).
    // Saved as its own small update so a missing column can never block or downgrade the main save.
    if (sale.destinationCountry !== undefined && sale.destinationCountry !== null) {
      const { error: dcErr } = await sb.from('sales').update({ destination_country: String(sale.destinationCountry || '').trim() }).eq('id', core.id).eq('shop_id', shopId);
      if (dcErr) console.warn('Destination country not saved (run the destination_country SQL once in Supabase):', dcErr.message);
    }
    return !usedFallback;
  }
};

/* Parse any date string to a comparable timestamp for sorting */
const parseDateMs = (raw) => {
  if (!raw) return 0;
  const s = String(raw).trim();
  // yyyy-mm-dd
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(s).getTime();
  // M/D/YYYY or MM/DD/YYYY (US import format)
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return new Date(Number(us[3]), Number(us[1]) - 1, Number(us[2])).getTime();
  // DD-MM-YYYY
  const dmy = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])).getTime();
  return 0;
};

export const dbLoadSales = async (shopId) => {
  if (!sb) return null;
  let all = [];
  let from = 0;
  const PAGE = 1000;
  while (true) {
    // Fixed ORDER BY is required when paging with range(): without it Postgres may
    // return rows in a different order on each page request, which can silently
    // skip or repeat rows once a shop has more than one page (1000) of sales.
    const { data, error } = await sb.from('sales').select('*')
      .eq('shop_id', shopId)
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) { console.error('Load sales error:', error); return null; }
    if (!data || data.length === 0) break;
    all = [...all, ...data];
    if (data.length < PAGE) break;
    from += PAGE;
  }
  const mapped = all.map(r => ({
    id:           r.id,
    customer:     r.customer || '',
    amount:       Number(r.amount) || 0,
    status:       r.status || '',
    pay:          r.pay || '',
    date:         r.date || '',
    item:         r.item || '',
    qty:          r.qty || '1',
    contact:      r.contact || '',
    phone:        r.phone || '',
    address:      r.address || '',
    rem:          r.rem || '',
    taxRate:      r.tax_rate !== undefined && r.tax_rate !== null ? Number(r.tax_rate) : 0,
    taxInclusive: r.tax_inclusive !== false,
    invoiceNo:    r.invoice_no || r.id,
    ful:          r.ful || r.status || '',
    sentDate:     r.sent_date || '',
    returnReqDate: r.return_req_date || '',
    returnRcvd:   r.return_rcvd || '',
    refundAmt:    Number(r.refund_amt) || 0,
    addressee:    r.addressee || '',
    discount:     Number(r.discount) || 0,
    otherCharges: Number(r.other_charges) || 0,
    otherChargesLabel: r.other_charges_label || 'Other Charges',
    re:           r.re || '',
    tag:          r.tag || '',
    phoneSavedOn:  r.phone_saved_on || 'UK 888',
    shopInvoiceNo: r.shop_invoice_no || '',
    refundDate:    r.refund_date || '',
    exchangeDate:  r.exchange_date || '',
    adjType:       r.adj_type || '',
    adjAmt:        Number(r.adj_amt) || 0,
    adjDate:       r.adj_date || '',
    adjNote:       r.adj_note || '',
    purInvNo:      r.pur_inv_no || '',
    purInvDate:    r.pur_inv_date || '',
    purAmount:     Number(r.pur_amount) || 0,
    purOtherCharges: Number(r.pur_other_charges) || 0,
    purOtherChargesNote: r.pur_other_charges_note || '',
    paidBy:        r.paid_by || '',
    paymentMethod: r.payment_method || '',
    trackingNo:    r.tracking_no || '',
    dispatchFrom:      r.dispatch_from || '',
    factoryRemarks:    r.factory_remarks || '',
    carrier:           r.carrier || '',
    trackingNotified:  r.tracking_notified || false,
    expectedTotal: Number(r.expected_total) || 0,
    deliveryDate:      r.delivery_date || '',
    deliveryInformed:  r.delivery_informed || false,
    deliveryTime:  r.delivery_time || '',
    verified:      r.verified || false,
    flagged:       r.flagged || false,
    checked:       r.checked || false,
    sortpos:       r.sortpos !== undefined && r.sortpos !== null ? Number(r.sortpos) : null,
    paymentType:   r.payment_type || 'FULL',
    manualLinkGroup: r.manual_link_group || null,
    readyToShip: r.ready_to_ship || false,
    shopifyOrderId: r.shopify_order_id || null,
    destinationCountry: r.destination_country || '',
  }));
  return mapped.sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
};

export const dbDeleteSale = async (id, shopId) => {
  if (!sb) return;
  const q = shopId
    ? sb.from('sales').delete().eq('id', id).eq('shop_id', shopId)
    : sb.from('sales').delete().eq('id', id);
  const { error } = await q;
  if (error) console.error('Delete sale error:', error);
  else console.log('✅ Sale deleted:', id);
};

/* ═══════════════════════════════════════════════════════════
   PURCHASES
   ═══════════════════════════════════════════════════════════ */
export const dbSavePurchase = async (shopId, p) => {
  if (!sb) return { error: 'No Supabase client' };

  // purchases.id is UUID — never send our own text ID
  // Store PI-0701 style reference in purchase_ref column
  const payload = {
    shop_id:       shopId,
    purchase_ref:  p.id || p.purchaseId || '',
    date:          p.date || today(),
    supplier:      p.supplier || p.sup || '',
    invoice_no:    p.invoiceNo || p.invoice_no || '',
    batch:         p.batch || '',
    item:          p.item || p.itemCustom || '',
    qty:           String(p.qty || ''),
    total:         Number(p.total) || 0,
    gst:           Number(p.gst) || 0,
    advance_paid:  Number(p.advancePaid || p.advance_paid) || 0,
    balance_due:   Number(p.balanceDue  || p.balance_due)  || 0,
    pay_by:        p.payBy || p.pay_by || '',
    pay_date:      p.payDate || p.pay_date || null,
    logistic_by:   p.logisticBy || p.logistic_by || '',
    logistic_ref:  p.logisticRef || p.logistic_ref || '',
    received_date: p.receivedDate || p.received_date || null,
    remarks:       p.remarks || '',
    status:        p.status || 'PENDING',
  };

  // ROS Selections' simplified purchase form also sends these (columns: purchases_selections_fields.sql).
  // They are only included when the form supplied them, so the other shops are unaffected.
  const extra = (p.amountPaid !== undefined) ? {
    supplier_inv_date: p.supplierInvDate || null,
    amount_paid:       Number(p.amountPaid) || 0,
    transfer_charges:  Number(p.transferCharges) || 0,
    other_charges:     Number(p.otherCharges) || 0,
    inr_equivalent:    Number(p.inrEquivalent) || 0,
  } : null;

  // ROS India's purchase form also sends the dollar amount and bank transfer charges (columns: purchases_india_foreign.sql).
  const extraIN = (p.usdAmount !== undefined || Array.isArray(p.lines)) ? {
    usd_amount:       Number(p.usdAmount) || 0,
    transfer_charges: Number(p.transferCharges) || 0,
    other_charges:    Number(p.otherCharges) || 0,
    lines:            Array.isArray(p.lines) ? p.lines : null,
  } : null;

  const write = async (pl) => {
    if (p._uuid) {
      const { error } = await sb.from('purchases').update(pl).eq('id', p._uuid).eq('shop_id', shopId);
      return { error, uuid: p._uuid };
    }
    const { data, error } = await sb.from('purchases').insert(pl).select('id').single();
    return { error, uuid: data?.id };
  };

  let res = await write(extra ? { ...payload, ...extra } : extraIN ? { ...payload, ...extraIN } : payload);
  let warning = null;
  if (res.error && extraIN && !extra) {
    console.warn('⚠️ Purchase save with $ / transfer-charge columns failed, retrying without them:', res.error.message);
    res = await write(payload);
    if (!res.error) warning = 'The purchase was saved, but the item lines, dollar amount, bank transfer fee and other charges were NOT stored — the database needs purchases_india_foreign.sql run once in Supabase.';
  } else if (res.error && extra) {
    // The new columns haven't been added yet: save the core purchase (Total already includes the charges)
    // rather than losing it, and tell the user what is missing.
    console.warn('⚠️ Purchase save with extra columns failed, retrying without them:', res.error.message);
    res = await write(payload);
    if (!res.error) warning = 'The purchase was saved, but the invoice date, charges breakdown and ₹ equivalent were NOT stored — the database needs purchases_selections_fields.sql run once in Supabase.';
  }
  if (res.error) { console.error('❌ Purchase save error:', res.error); return { error: res.error.message }; }
  console.log('✅ Purchase saved:', res.uuid);
  return { error: null, uuid: res.uuid, warning };
};

export const dbLoadPurchases = async (shopId) => {
  if (!sb) return null;
  const { data, error } = await sb.from('purchases').select('*')
    .eq('shop_id', shopId)
    .order('date', { ascending: false });
  if (error) { console.error('Load purchases error:', error); return null; }
  return data.map(r => ({
    id:           r.purchase_ref || (r.id ? r.id.slice(0,8).toUpperCase() : ""),
    uuid:         r.id,
    date:         r.date || '',
    sup:          r.supplier || '',
    supplier:     r.supplier || '',
    invoiceNo:    r.invoice_no || '',
    batch:        r.batch || '',
    item:         r.item || '',
    qty:          r.qty || '',
    total:        Number(r.total) || 0,
    gst:          Number(r.gst) || 0,
    advancePaid:  Number(r.advance_paid) || 0,
    balanceDue:   Number(r.balance_due) || 0,
    payBy:        r.pay_by || '',
    payDate:      r.pay_date || '',
    logisticBy:   r.logistic_by || '',
    logisticRef:  r.logistic_ref || '',
    receivedDate: r.received_date || '',
    remarks:      r.remarks || '',
    status:       r.status || 'PENDING',
    supplierInvDate: r.supplier_inv_date || '',
    amountPaid:      r.amount_paid === null || r.amount_paid === undefined ? undefined : Number(r.amount_paid),
    transferCharges: Number(r.transfer_charges) || 0,
    otherCharges:    Number(r.other_charges) || 0,
    inrEquivalent:   Number(r.inr_equivalent) || 0,
    lines:           Array.isArray(r.lines) ? r.lines : undefined,
    usdAmount:       r.usd_amount === null || r.usd_amount === undefined ? undefined : Number(r.usd_amount),
    documents:    Array.isArray(r.documents) ? r.documents : [],
  }));
};

export const dbDeletePurchase = async (id, shopId) => {
  if (!sb) return;
  const { error } = await sb.from('purchases').delete()
    .eq('id', id).eq('shop_id', shopId);
  if (error) console.error('Delete purchase error:', error);
  else console.log('✅ Purchase deleted:', id);
};

/* ═══════════════════════════════════════════════════════════
   EXPENSES
   ═══════════════════════════════════════════════════════════ */
export const dbSaveExpense = async (shopId, e) => {
  if (!sb) return { error: 'No client' };

  const payload = {
    shop_id: shopId,
    date:    e.date || today(),
    cat:     e.cat || '',
    "desc":  e.desc || '',
    amount:  Number(e.amount) || 0,
    method:  e.method || '',
    notes:   e.notes || '',
    pay_to:      e.payTo || '',
    invoice_no:  e.invoiceNo || '',
    invoice_date: e.invoiceDate || null,
  };
  // Bank-payout fields (expenses_bank_payouts.sql). Only sent when the caller
  // supplies them, so other callers (e.g. Petty Cash) are unaffected.
  if (e.bankAccount !== undefined) payload.bank_account = e.bankAccount || '';
  if (e.bankRef     !== undefined) payload.bank_ref     = e.bankRef || '';
  if (e.needsReview !== undefined) payload.needs_review = !!e.needsReview;

  // ROS India extras. `amount` above stays the TOTAL paid, so every report/total that reads it is unaffected.
  //  • amount before GST + GST            (columns: expenses_gst_receipts.sql)
  //  • job name + payment stage           (columns: expenses_jobs.sql)
  // Each group is only sent when the caller supplies it, and if a group's columns don't exist yet the save
  // is retried without it so the expense itself is never lost (a warning is returned instead).
  const gstExtra = (e.gst !== undefined) ? { base_amount: Number(e.baseAmount) || 0, gst: Number(e.gst) || 0 } : null;
  const jobExtra = (e.jobName !== undefined) ? { job_name: (e.jobName || '').trim(), pay_stage: e.payStage || '' } : null;

  const write = async (pl) => {
    if (e._uuid) {
      const { error } = await sb.from('expenses').update(pl).eq('id', e._uuid).eq('shop_id', shopId);
      return { error, uuid: e._uuid };
    }
    const { data, error } = await sb.from('expenses').insert(pl).select('id').single();
    return { error, uuid: data?.id };
  };

  const attempts = [{ ...payload, ...(gstExtra || {}), ...(jobExtra || {}) }];
  if (gstExtra && jobExtra) attempts.push({ ...payload, ...gstExtra });          // jobs columns missing → keep the GST split
  if (gstExtra || jobExtra) attempts.push(payload);                               // nothing extra exists yet
  let res = null, used = 0;
  for (let i = 0; i < attempts.length; i++) {
    res = await write(attempts[i]); used = i;
    if (!res.error) break;
    if (i < attempts.length - 1) console.warn('⚠️ Expense save with extra columns failed, retrying with fewer:', res.error.message);
  }
  let warning = null;
  if (res && !res.error && used > 0) {
    const lostGst = gstExtra && !('gst' in attempts[used]) && gstExtra.gst > 0;
    const lostJob = jobExtra && !('job_name' in attempts[used]) && jobExtra.job_name;
    const parts = [];
    if (lostGst) parts.push('the amount / GST split (run expenses_gst_receipts.sql)');
    if (lostJob) parts.push('the job name / stage (run expenses_jobs.sql)');
    if (parts.length) warning = 'The expense was saved, but ' + parts.join(' and ') + ' was NOT stored — run the SQL file once in Supabase.';
  }
  if (res.error) { console.error('Save expense error:', res.error); return { error: res.error.message }; }
  console.log('✅ Expense saved:', res.uuid);
  return { error: null, uuid: res.uuid, warning };
};

export const dbSaveExpenseDocs = async (uuid, docs) => {
  if (!sb) return { error: 'No client' };
  const { error } = await sb.from('expenses').update({ documents: docs }).eq('id', uuid);
  if (error) { console.error('Save expense docs error:', error); return { error: error.message }; }
  return { error: null };
};

export const dbLoadExpenses = async (shopId) => {
  if (!sb) return null;
  const { data, error } = await sb.from('expenses').select('*')
    .eq('shop_id', shopId)
    .order('date', { ascending: false });
  if (error) { console.error('Load expenses error:', error); return null; }
  return data.map(r => ({
    id:     r.id,
    uuid:   r.id,
    date:   r.date || '',
    cat:    r.cat || '',
    desc:   r.desc || '',
    amount: Number(r.amount) || 0,
    method: r.method || '',
    notes:  r.notes || '',
    payTo:      r.pay_to || '',
    invoiceNo:   r.invoice_no || '',
    invoiceDate: r.invoice_date || '',
    bankAccount: r.bank_account || '',
    bankRef:     r.bank_ref || '',
    needsReview: !!r.needs_review,
    gst:         Number(r.gst) || 0,
    baseAmount:  (r.base_amount === null || r.base_amount === undefined) ? undefined : Number(r.base_amount),
    documents:   Array.isArray(r.documents) ? r.documents : [],
    jobName:     r.job_name || '',
    payStage:    r.pay_stage || '',
  }));
};

export const dbDeleteExpense = async (id, shopId) => {
  if (!sb) return;
  const { error } = await sb.from('expenses').delete()
    .eq('id', id).eq('shop_id', shopId);
  if (error) console.error('Delete expense error:', error);
  else console.log('✅ Expense deleted:', id);
};

/* ═══════════════════════════════════════════════════════════
   LOGISTICS
   ═══════════════════════════════════════════════════════════ */
export const dbSaveLogistic = async (shopId, l) => {
  if (!sb) return { error: 'No Supabase client' };

  const payload = {
    shop_id:      shopId,
    shipment_ref: l.id || l.shipmentId || '',
    order_ref:    l.order || l.order_ref || l.purchaseId || '',
    supplier:     l.supplier || '',
    delivery_addr:l.deliveryAddr || '',
    service:      l.service === '__custom__' ? l.serviceCustom : (l.service || ''),
    agent:        l.agent === '__custom__' ? l.agentCustom : (l.agent || ''),
    tracking:     l.track || l.tracking || l.trackingNo || '',
    cost:         Number(l.cost) || 0,
    weight:       l.weight || '',
    status:       l.status || 'PENDING',
    dispatched:   l.disp || l.dispatched || '',
    eta:          l.eta || '',
    notes:        l.notes || l.remarks || '',
  };

  // If _uuid provided, update existing row
  if (l._uuid) {
    const { error } = await sb.from('logistics').update(payload).eq('id', l._uuid).eq('shop_id', shopId);
    if (error) { console.error('❌ Update logistic error:', error); return { error: error.message }; }
    console.log('✅ Logistic updated:', l._uuid);
    return { error: null };
  }

  // Insert new — let Supabase generate UUID
  const { data, error } = await sb.from('logistics').insert(payload).select('id').single();
  if (error) { console.error('❌ Insert logistic error:', error); return { error: error.message }; }
  console.log('✅ Logistic saved, uuid:', data?.id);
  return { error: null, uuid: data?.id };
};

export const dbLoadLogistics = async (shopId) => {
  if (!sb) return null;
  const { data, error } = await sb.from('logistics').select('*')
    .eq('shop_id', shopId)
    .order('created_at', { ascending: false });
  if (error) { console.error('Load logistics error:', error); return null; }
  return data.map(r => ({
    id:           r.shipment_ref || (r.id ? r.id.slice(0,8).toUpperCase() : ''),
    uuid:         r.id,
    order:        r.order_ref || '',
    supplier:     r.supplier || '',
    deliveryAddr: r.delivery_addr || '',
    service:      r.service || '',
    agent:        r.agent || '',
    track:        r.tracking || '',
    trackingNo:   r.tracking || '',
    cost:         Number(r.cost) || 0,
    weight:       r.weight || '',
    status:       r.status || '',
    disp:         r.dispatched || '',
    eta:          r.eta || '',
    notes:        r.notes || '',
    documents:    Array.isArray(r.documents) ? r.documents : [],
  }));
};

export const dbDeleteLogistic = async (id, shopId) => {
  if (!sb) return;
  const { error } = await sb.from('logistics').delete()
    .eq('id', id).eq('shop_id', shopId);
  if (error) console.error('Delete logistic error:', error);
  else console.log('✅ Logistic deleted:', id);
};

/* ═══════════════════════════════════════════════════════════
   CUSTOMERS  (shop-isolated)
   ═══════════════════════════════════════════════════════════ */
export const dbSaveCustomer = async (shopId, customer) => {
  if (!sb) return;
  const { data: existing } = await sb.from('customers').select('id')
    .eq('id', customer.id).eq('shop_id', shopId).maybeSingle();

  const payload = {
    id:        customer.id,
    shop_id:   shopId,
    name:      customer.name || '',
    phone:     customer.phone || '',
    whatsapp:  customer.whatsapp || '',
    address:   customer.address || '',
    tag:       customer.tag || '',
    notes:     customer.notes || '',
    purchases: customer.purchases || 0,
    spend:     customer.spend || 0,
    last:      customer.last || '',
  };

  const { error } = existing
    ? await sb.from('customers').update(payload).eq('id', customer.id).eq('shop_id', shopId)
    : await sb.from('customers').insert(payload);

  if (error) console.error('Save customer error:', error);
  else console.log('✅ Customer saved:', customer.id);
};

export const dbLoadCustomers = async (shopId) => {
  if (!sb) return null;
  const q = shopId
    ? sb.from('customers').select('*').eq('shop_id', shopId).order('name', { ascending: true })
    : sb.from('customers').select('*').order('name', { ascending: true });
  const { data, error } = await q;
  if (error) { console.error('Load customers error:', error); return null; }
  return data.map(r => ({
    id:        r.id,
    name:      r.name || '',
    phone:     r.phone || '',
    whatsapp:  r.whatsapp || '',
    address:   r.address || '',
    tag:       r.tag || '',
    notes:     r.notes || '',
    purchases: r.purchases || 0,
    spend:     r.spend || 0,
    last:      r.last || '',
  }));
};

export const dbDeleteCustomer = async (id, shopId) => {
  if (!sb) return;
  const q = shopId
    ? sb.from('customers').delete().eq('id', id).eq('shop_id', shopId)
    : sb.from('customers').delete().eq('id', id);
  const { error } = await q;
  if (error) console.error('Delete customer error:', error);
  else console.log('✅ Customer deleted:', id);
};

/* ═══════════════════════════════════════════════════════════
   SUPPLIERS  (shop-isolated)
   ═══════════════════════════════════════════════════════════ */
export const dbSaveSupplier = async (shopId, s) => {
  if (!sb) return { error: 'No Supabase client' };

  const payload = {
    shop_id:  shopId,
    name:     s.name || '',
    contact:  s.contact || '',
    phone:    s.phone || '',
    email:    s.email || '',
    category: s.category || 'General',
    terms:    s.terms || '',
    place:    s.place || '',
    address:  s.address || '',
    remarks:  s.remarks || s.notes || '',
  };

  // If existing id provided, try update first
  if (s.id) {
    const { data: existing } = await sb.from('suppliers').select('id')
      .eq('id', s.id).eq('shop_id', shopId).maybeSingle();
    if (existing) {
      const { error } = await sb.from('suppliers').update(payload).eq('id', s.id).eq('shop_id', shopId);
      if (error) { console.error('Update supplier error:', error); return { error: error.message }; }
      console.log('✅ Supplier updated:', s.id);
      return { error: null };
    }
  }

  // Insert new — let Supabase generate UUID
  const { data, error } = await sb.from('suppliers').insert(payload).select('id').single();
  if (error) { console.error('Insert supplier error:', error); return { error: error.message }; }
  console.log('✅ Supplier inserted:', data?.id);
  return { error: null, id: data?.id };
};

export const dbLoadSuppliers = async (shopId) => {
  if (!sb) return null;
  const { data, error } = await sb.from('suppliers').select('*')
    .eq('shop_id', shopId).order('name', { ascending: true });
  if (error) { console.error('Load suppliers error:', error); return null; }
  return data.map(r => ({
    id:       r.id,
    name:     r.name || '',
    contact:  r.contact || '',
    phone:    r.phone || '',
    email:    r.email || '',
    category: r.category || 'General',
    terms:    r.terms || '',
    place:    r.place || '',
    address:  r.address || '',
    remarks:  r.remarks || r.notes || '',
  }));
};

export const dbDeleteSupplier = async (id, shopId) => {
  if (!sb) return;
  const { error } = await sb.from('suppliers').delete()
    .eq('id', id).eq('shop_id', shopId);
  if (error) console.error('Delete supplier error:', error);
  else console.log('✅ Supplier deleted:', id);
};

/* ═══════════════════════════════════════════════════════════
   PRODUCTS  (shop-isolated)
   ═══════════════════════════════════════════════════════════ */
export const dbSaveProduct = async (shopId, p) => {
  if (!sb) return;
  const { data: existing } = await sb.from('products').select('id')
    .eq('id', p.id).eq('shop_id', shopId).maybeSingle();

  const payload = {
    id:      p.id,
    shop_id: shopId,
    name:    p.name || '',
    sku:     p.sku || '',
    cat:     p.cat || '',
    cost:    Number(p.cost) || 0,
    sell:    Number(p.sell) || 0,
    stock:   Number(p.stock) || 0,
    min:     Number(p.min) || 0,
    notes:   p.notes || '',
  };

  const { error } = existing
    ? await sb.from('products').update(payload).eq('id', p.id).eq('shop_id', shopId)
    : await sb.from('products').insert(payload);

  if (error) console.error('Save product error:', error);
  else console.log('✅ Product saved:', p.id);
};

export const dbLoadProducts = async (shopId) => {
  if (!sb) return null;
  const { data, error } = await sb.from('products').select('*')
    .eq('shop_id', shopId).order('name', { ascending: true });
  if (error) { console.error('Load products error:', error); return null; }
  return data.map(r => ({
    id:    r.id,
    name:  r.name || '',
    sku:   r.sku || '',
    cat:   r.cat || '',
    cost:  Number(r.cost) || 0,
    sell:  Number(r.sell) || 0,
    stock: Number(r.stock) || 0,
    min:   Number(r.min) || 0,
    notes: r.notes || '',
  }));
};

export const dbDeleteProduct = async (id, shopId) => {
  if (!sb) return;
  const { error } = await sb.from('products').delete()
    .eq('id', id).eq('shop_id', shopId);
  if (error) console.error('Delete product error:', error);
  else console.log('✅ Product deleted:', id);
};

/* \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
   APP USERS
   \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 */

export const dbLoadUsers = async () => {
  if (!sb) return null;
  const { data, error } = await sb.from('app_users').select('*');
  if (error) { console.error('Load users error:', error); return null; }
  return data.map(r => ({
    id:       r.id,
    name:     r.name || '',
    fullName: r.full_name || '',
    initials: r.initials || '',
    role:     r.role || 'staff',
    pin:      r.pin || '',
    shops:    r.shops ? r.shops.split(',').filter(Boolean) : null,
    avatar:   r.avatar || '',
  }));
};

export const dbSaveUser = async (u) => {
  if (!sb) return;
  const payload = {
    id:       u.id,
    name:     u.name || '',
    full_name: u.fullName || '',
    initials: u.initials || '',
    role:     u.role || 'staff',
    pin:      u.pin || '',
    shops:    Array.isArray(u.shops) && u.shops.length > 0 ? u.shops.join(',') : '',
    avatar:   u.avatar || '',
  };
  const { error } = await sb.from('app_users').upsert(payload, { onConflict: 'id' });
  if (error) console.error('Save user error:', error);
  else console.log('\u2705 User saved:', u.id);
};

export const dbDeleteUser = async (id) => {
  if (!sb) return;
  const { error } = await sb.from('app_users').delete().eq('id', id);
  if (error) console.error('Delete user error:', error);
  else console.log('\u2705 User deleted:', id);
};
// ── Shop Items (quick-add capsules in New Sale form) ──────────────────────

export const dbLoadShopItems = async () => {
  if (!sb) return {};
  const { data, error } = await sb.from('shop_items').select('shop_id,name').order('created_at');
  if (error) { console.error('Load shop items error:', error); return {}; }
  const result = { 'ros-selections': [], 'ros-hairlines': [], 'ros-india': [] };
  (data || []).forEach(r => {
    if (result[r.shop_id]) result[r.shop_id].push(r.name);
  });
  return result;
};

export const dbAddShopItem = async (shopId, name) => {
  if (!sb) return;
  const { error } = await sb.from('shop_items').insert({ shop_id: shopId, name: name.trim() });
  if (error && !error.message.includes('duplicate')) console.error('Add shop item error:', error);
};

export const dbDeleteShopItem = async (shopId, name) => {
  if (!sb) return;
  const { error } = await sb.from('shop_items').delete().eq('shop_id', shopId).eq('name', name);
  if (error) console.error('Delete shop item error:', error);
};

/* ═══════════════════════════════════════════════════════════
   RETURNS
   ═══════════════════════════════════════════════════════════ */

/* Generate next RET-YYYY-XXXX id */
export const dbNextReturnId = async () => {
  const year = new Date().getFullYear();
  const { data, error } = await sb
    .from('returns')
    .select('id')
    .like('id', `RET-${year}-%`)
    .order('id', { ascending: false })
    .limit(1);
  if (error) { console.error('ReturnId seq error:', error); return `RET-${year}-0001`; }
  if (!data || data.length === 0) return `RET-${year}-0001`;
  const last = data[0].id; // RET-2026-0042
  const num = parseInt(last.split('-')[2] || '0', 10);
  return `RET-${year}-${String(num + 1).padStart(4, '0')}`;
};

/* Optional return columns the database does not have yet (filled by dbSaveReturn, read once by the screen that saved). */
let _retWarn = [];
export const dbTakeReturnSaveWarning = () => { const w = [..._retWarn]; _retWarn = []; return w; };

const _dbSaveReturnCore = async (ret) => {
  if (!sb) return false;
  const basePayload = {
    id:                     ret.id,
    shop_id:                ret.shopId,
    sale_id:                ret.saleId,
    customer:               ret.customer || '',
    phone:                  ret.phone || '',
    reason:                 ret.reason || '',
    resolution:             ret.resolution || 'refund',
    status:                 ret.status || 'RETURN_APPROVED',
    return_deadline:        ret.returnDeadline || ret.receivedDate || new Date().toISOString().slice(0,10),
    tracking_no:            ret.trackingNo || '',
    courier:                ret.courier || '',
    proof_url:              ret.proofUrl || '',
    received_date:          ret.receivedDate || null,
    instructions_sent_at:   ret.instructionsSentAt || null,
    reminder_sent_at:      ret.reminderSentAt || null,
    refund_date:            ret.refundDate || null,
    exchange_date:          ret.exchangeDate || null,
    staff_notes:            ret.staffNotes || '',
    return_address_version: ret.returnAddressVersion || 'v1',
    expired_at:             ret.expiredAt || null,
    item:                   ret.item || '',
    refund_amount:          Number(ret.refundAmount) || 0,
    refund_method:          ret.refundMethod || '',
    refund_to_name:         ret.refundToName || '',
    stock_status:           ret.stockStatus || 'in_office',
  };
  // resold_to/resold_date, and (newer) refund_deduction/exchange_sale_id/
  // exchange_tracking_no, are all optional migrations — until "alter table
  // returns add column ..." has been run on the live database, sending
  // these fields makes Supabase reject the WHOLE save with a schema
  // error, blocking every return (not just ones using the new fields). So:
  // try with them first, and if that specific save fails, silently retry
  // without them rather than losing the return entirely.
  const fullPayload = {
    ...basePayload,
    resold_to: ret.resoldTo || '', resold_date: ret.resoldDate || null,
    refund_deduction: Number(ret.refundDeduction) || 0,
    exchange_sale_id: ret.exchangeSaleId || '',
    exchange_tracking_no: ret.exchangeTrackingNo || '',
    requested_resolution: ret.requestedResolution || '',
  };
  const { data: existing } = await sb.from('returns').select('id').eq('id', ret.id).maybeSingle();
  const { error } = existing
    ? await sb.from('returns').update(fullPayload).eq('id', ret.id)
    : await sb.from('returns').insert(fullPayload);
  if (error) {
    // One missing optional column used to drop ALL of them (so e.g. "Who bought it" silently vanished on refresh). Now the core fields are
    // saved first, then each optional group on its own — a missing column only affects its own group, and is reported (dbTakeReturnSaveWarning).
    console.warn('Save return failed with the newer optional fields — saving them group by group:', error.message);
    const { error: error2 } = existing
      ? await sb.from('returns').update(basePayload).eq('id', ret.id)
      : await sb.from('returns').insert(basePayload);
    if (error2) { console.error('Save return error:', error2); return false; }
    const groups = {
      'resold_to / resold_date': { resold_to: fullPayload.resold_to, resold_date: fullPayload.resold_date },
      'refund_deduction': { refund_deduction: fullPayload.refund_deduction },
      'exchange_sale_id / exchange_tracking_no': { exchange_sale_id: fullPayload.exchange_sale_id, exchange_tracking_no: fullPayload.exchange_tracking_no },
      'requested_resolution': { requested_resolution: fullPayload.requested_resolution },
    };
    for (const [name, patch] of Object.entries(groups)) {
      const { error: ge } = await sb.from('returns').update(patch).eq('id', ret.id);
      if (ge) { console.warn('Return field group not saved (' + name + '):', ge.message); _retWarn.push(name); }
    }
    console.log('✅ Return saved (some optional fields may be missing in the database):', ret.id);
    return true;
  }
  console.log('✅ Return saved:', ret.id);
  return true;
};


/* Saves the return, then (separately, so a missing column can never block the save) the sale a resold return was linked to
   (returns.resold_sale_id — run returns_resold_sale.sql once). */
export const dbSaveReturn = async (ret) => {
  const ok = await _dbSaveReturnCore(ret);
  if (ok && sb && (ret.resoldSaleId || ret.stockStatus === 'resold')) {
    const { error } = await sb.from('returns').update({ resold_sale_id: ret.resoldSaleId || '' }).eq('id', ret.id);
    if (error) { console.warn('Could not save the resold-sale link (run returns_optional_columns.sql?):', error.message); _retWarn.push('resold_sale_id'); }
  }
  // A return with several items keeps each item's own stock status / buyer / verified date here (see returnStock.js).
  if (ok && sb && Array.isArray(ret.stockLines) && ret.stockLines.length) {
    const { error } = await sb.from('returns').update({ stock_lines: JSON.stringify(ret.stockLines) }).eq('id', ret.id);
    if (error) { console.warn('Could not save the per-item stock lines (run returns_optional_columns.sql?):', error.message); _retWarn.push('stock_lines'); }
  }
  return ok;
};

export const dbLoadReturns = async (shopId) => {
  if (!sb) return [];
  const q = shopId
    ? sb.from('returns').select('*').eq('shop_id', shopId).order('created_at', { ascending: false })
    : sb.from('returns').select('*').order('created_at', { ascending: false });
  const { data, error } = await q;
  if (error) { console.error('Load returns error:', error); return []; }
  return (data || []).map(r => ({
    id:                   r.id,
    shopId:               r.shop_id,
    saleId:               r.sale_id,
    customer:             r.customer || '',
    phone:                r.phone || '',
    reason:               r.reason || '',
    resolution:           r.resolution || 'refund',
    status:               r.status || 'RETURN_APPROVED',
    createdAt:            r.created_at || '',
    returnDeadline:       r.return_deadline || '',
    trackingNo:           r.tracking_no || '',
    courier:              r.courier || '',
    proofUrl:             r.proof_url || '',
    receivedDate:         r.received_date || '',
    instructionsSentAt:   r.instructions_sent_at || '',
    reminderSentAt:       r.reminder_sent_at || '',
    refundDate:           r.refund_date || '',
    exchangeDate:         r.exchange_date || '',
    staffNotes:           r.staff_notes || '',
    returnAddressVersion: r.return_address_version || 'v1',
    expiredAt:            r.expired_at || '',
    item:                 r.item || '',
    refundAmount:         Number(r.refund_amount) || 0,
    refundMethod:         r.refund_method || '',
    refundToName:         r.refund_to_name || '',
    stockStatus:          r.stock_status || 'in_office',
    resoldTo:             r.resold_to || '',
    resoldDate:           r.resold_date || '',
    refundDeduction:      Number(r.refund_deduction) || 0,
    exchangeSaleId:       r.exchange_sale_id || '',
    exchangeTrackingNo:   r.exchange_tracking_no || '',
    requestedResolution:  r.requested_resolution || '',
    resoldSaleId:         r.resold_sale_id || '',
    stockVerifiedAt:      r.stock_verified_at || '',
    stockVerifiedBy:      r.stock_verified_by || '',
    stockLines:           (() => { try { const a = JSON.parse(r.stock_lines || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } })(),
  }));
};

export const dbDeleteReturn = async (id) => {
  if (!sb) return;
  const { error } = await sb.from('returns').delete().eq('id', id);
  if (error) console.error('Delete return error:', error);
  else console.log('✅ Return deleted:', id);
};

/* ═══════════════════════════════════════════════════════════
   MESSAGE QUEUE
   ═══════════════════════════════════════════════════════════ */

export const dbAddMessage = async (msg) => {
  if (!sb) return;
  const payload = {
    shop_id:      msg.shopId,
    sale_id:      msg.saleId,
    customer:     msg.customer || '',
    phone:        msg.phone || '',
    message_type: msg.messageType,
    message_body: msg.messageBody,
    status:       'READY',
  };
  const { error } = await sb.from('message_queue').insert(payload);
  if (error) console.error('Add message error:', error);
  else console.log('✅ Message queued:', msg.messageType, msg.saleId);
};

export const dbLoadMessages = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb
    .from('message_queue')
    .select('*')
    .eq('shop_id', shopId)
    .order('created_at', { ascending: false });
  if (error) { console.error('Load messages error:', error); return []; }
  return (data || []).map(r => ({
    id:          r.id,
    shopId:      r.shop_id,
    saleId:      r.sale_id,
    customer:    r.customer || '',
    phone:       r.phone || '',
    messageType: r.message_type || '',
    messageBody: r.message_body || '',
    status:      r.status || 'READY',
    createdAt:   r.created_at || '',
    sentAt:      r.sent_at || '',
    cancelledBy: r.cancelled_by || '',
  }));
};

export const dbMarkMessageSent = async (id) => {
  if (!sb) return;
  const { error } = await sb
    .from('message_queue')
    .update({ status: 'SENT', sent_at: new Date().toISOString() })
    .eq('id', id);
  if (error) console.error('Mark sent error:', error);
};

export const dbCancelMessage = async (id, cancelledBy = '') => {
  if (!sb) return;
  const { error } = await sb
    .from('message_queue')
    .update({ status: 'CANCELLED', cancelled_by: cancelledBy })
    .eq('id', id);
  if (error) console.error('Cancel message error:', error);
};

/* Check if a specific message type already exists for a sale (avoid duplicates) */
export const dbDeleteMessage = async (id) => {
  if (!sb) return;
  const { error } = await sb.from('message_queue').delete().eq('id', id);
  if (error) console.error('Delete message error:', error);
  else console.log('✅ Message deleted:', id);
};

export const dbDeleteMessages = async (ids = []) => {
  if (!sb || ids.length === 0) return;
  const { error } = await sb.from('message_queue').delete().in('id', ids);
  if (error) console.error('Bulk delete messages error:', error);
  else console.log('✅ Messages deleted:', ids.length);
};

export const dbMessageExists = async (shopId, saleId, messageType) => {
  if (!sb) return false;
  const { data, error } = await sb
    .from('message_queue')
    .select('id')
    .eq('shop_id', shopId)
    .eq('sale_id', saleId)
    .eq('message_type', messageType)
    .neq('status', 'CANCELLED')
    .maybeSingle();
  if (error) return false;
  return !!data;
};

/* ═══════════════════════════════════════════════════════════
   DELIVERY CONFIRMATION  (patch delivery_date onto a sale)
   ═══════════════════════════════════════════════════════════ */

export const dbSaveDelivery = async (shopId, saleId, deliveryDate, deliveryTime = '') => {
  if (!sb) return;
  const { error } = await sb
    .from('sales')
    .update({
      delivery_date: deliveryDate,
      delivery_time: deliveryTime,
    })
    .eq('id', saleId)
    .eq('shop_id', shopId);
  if (error) console.error('Save delivery error:', error);
  else console.log('✅ Delivery confirmed:', saleId, deliveryDate);
};

/* ═══════════════════════════════════════════════════════════
   DOCUMENT UPLOADS  (purchases + logistics)
   ═══════════════════════════════════════════════════════════ */

export const dbUploadDoc = async (bucket, recordUuid, file) => {
  if (!sb) return { error: 'No client' };
  const ext = file.name.split('.').pop() || 'bin';
  const path = `${recordUuid}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;
  const { error } = await sb.storage.from(bucket).upload(path, file, { upsert: true });
  if (error) { console.error('Upload error:', error); return { error: error.message }; }
  const { data } = sb.storage.from(bucket).getPublicUrl(path);
  return { error: null, url: data.publicUrl, name: file.name, path };
};

export const dbDeleteDoc = async (bucket, path) => {
  if (!sb) return;
  const { error } = await sb.storage.from(bucket).remove([path]);
  if (error) console.error('Delete doc error:', error);
};

export const dbSavePurchaseDocs = async (uuid, docs) => {
  if (!sb) return;
  const { error } = await sb.from('purchases').update({ documents: docs }).eq('id', uuid);
  if (error) console.error('Save purchase docs error:', error);
};

export const dbSaveLogisticDocs = async (uuid, docs) => {
  if (!sb) return;
  const { error } = await sb.from('logistics').update({ documents: docs }).eq('id', uuid);
  if (error) console.error('Save logistic docs error:', error);
};

/* ═══════════════════════════════════════════════════════════
   AGENTS
   ═══════════════════════════════════════════════════════════ */
export const dbSaveAgent = async (shopId, a) => {
  if (!sb) return { error: 'No client' };
  const payload = {
    shop_id:  shopId,
    name:     a.name || '',
    type:     a.type || 'Courier',
    contact:  a.contact || '',
    phone:    a.phone || '',
    email:    a.email || '',
    website:  a.website || '',
    place:    a.place || '',
    remarks:  a.remarks || '',
  };
  if (a.id) {
    const { data: ex } = await sb.from('agents').select('id').eq('id', a.id).maybeSingle();
    if (ex) {
      const { error } = await sb.from('agents').update(payload).eq('id', a.id);
      if (error) { console.error('Update agent error:', error); return { error: error.message }; }
      return { error: null };
    }
  }
  const { data, error } = await sb.from('agents').insert(payload).select('id').single();
  if (error) { console.error('Insert agent error:', error); return { error: error.message }; }
  return { error: null, id: data?.id };
};

export const dbLoadAgents = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('agents').select('*').eq('shop_id', shopId).order('name');
  if (error) { console.error('Load agents error:', error); return []; }
  return (data || []).map(r => ({
    id:      r.id,
    name:    r.name || '',
    type:    r.type || 'Courier',
    contact: r.contact || '',
    phone:   r.phone || '',
    email:   r.email || '',
    website: r.website || '',
    place:   r.place || '',
    remarks: r.remarks || '',
  }));
};

export const dbDeleteAgent = async (id) => {
  if (!sb) return;
  const { error } = await sb.from('agents').delete().eq('id', id);
  if (error) console.error('Delete agent error:', error);
};

/* ═══════════════════════════════════════════════════════════
   EXPENSE CATEGORIES
   ═══════════════════════════════════════════════════════════ */
export const dbLoadExpenseCategories = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('expense_categories').select('*')
    .eq('shop_id', shopId).order('name');
  if (error) { console.error('Load expense categories error:', error); return []; }
  return (data || []).map(r => r.name);
};

export const dbSaveExpenseCategory = async (shopId, name) => {
  if (!sb) return { error: 'No client' };
  // Check if already exists
  const { data: existing } = await sb.from('expense_categories').select('id')
    .eq('shop_id', shopId).eq('name', name).maybeSingle();
  if (existing) return { error: null }; // already exists
  const { error } = await sb.from('expense_categories').insert({ shop_id: shopId, name });
  if (error) { console.error('Save expense category error:', error); return { error: error.message }; }
  return { error: null };
};

export const dbDeleteExpenseCategory = async (shopId, name) => {
  if (!sb) return;
  await sb.from('expense_categories').delete().eq('shop_id', shopId).eq('name', name);
};

/* ═══════════════════════════════════════════════════════════
   HISTORICAL DATA
   ═══════════════════════════════════════════════════════════ */
export const dbLoadHistoricalData = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('historical_data').select('*')
    .eq('shop_id', shopId).order('year').order('month');
  if (error) { console.error('Load historical data error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, shopId: r.shop_id, month: r.month, year: r.year,
    orders: Number(r.orders)||0, grossSales: Number(r.gross_sales)||0,
    refunds: Number(r.refunds)||0, netSales: Number(r.net_sales)||0,
    shopifySales: Number(r.shopify_sales)||0, whatsappSales: Number(r.whatsapp_sales)||0,
    purchases: Number(r.purchases)||0, expenses: Number(r.expenses)||0, notes: r.notes||'',
  }));
};

export const dbSaveHistoricalRecord = async (shopId, rec) => {
  if (!sb) return { error: 'No client' };
  const payload = {
    shop_id: shopId, month: rec.month, year: rec.year,
    orders: Number(rec.orders)||0,
    gross_sales: Number(rec.grossSales)||0,
    refunds: Number(rec.refunds)||0,
    net_sales: Number(rec.netSales)||0,
    shopify_sales: Number(rec.shopifySales)||0,
    whatsapp_sales: Number(rec.whatsappSales)||0,
    purchases: Number(rec.purchases)||0,
    expenses: Number(rec.expenses)||0,
    notes: rec.notes||'',
  };
  const { error } = await sb.from('historical_data')
    .upsert(payload, { onConflict: 'shop_id,month,year' });
  if (error) { console.error('Save historical error:', error); return { error: error.message }; }
  return { error: null };
};

export const dbDeleteHistoricalRecord = async (id) => {
  if (!sb) return;
  await sb.from('historical_data').delete().eq('id', id);
};

export const dbImportHistoricalCSV = async (rows) => {
  if (!sb) return { error: 'No client' };
  const payloads = rows.map(r => ({
    shop_id: r.shop_id, month: Number(r.month), year: Number(r.year),
    orders: Number(r.orders)||0, gross_sales: Number(r.gross_sales)||0,
    refunds: Number(r.refunds)||0, net_sales: Number(r.net_sales)||0,
    shopify_sales: Number(r.shopify_sales)||0, whatsapp_sales: Number(r.whatsapp_sales)||0,
    purchases: Number(r.purchases)||0, expenses: Number(r.expenses)||0, notes: r.notes||'',
  }));
  const { error } = await sb.from('historical_data')
    .upsert(payloads, { onConflict: 'shop_id,month,year' });
  if (error) { console.error('Import historical error:', error); return { error: error.message }; }
  return { error: null };
};

/* ── Rosie Tasks: admin-set reminders assigned to a specific staff member,
   one-off or recurring (daily/weekly/monthly) ─────────────────────────── */
export const dbLoadRosieTasks = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('rosie_tasks').select('*')
    .eq('shop_id', shopId).order('created_at', { ascending: false });
  if (error) { console.error('Load Rosie tasks error:', error); return []; }
  return (data||[]).map(r => ({
    id: r.id, shopId: r.shop_id, assignedTo: r.assigned_to, message: r.message||'',
    recurrence: r.recurrence||'once', dueDate: r.due_date||'',
    lastDoneAt: r.last_done_at||null, doneAt: r.done_at||null,
    createdBy: r.created_by||'', createdAt: r.created_at,
  }));
};

export const dbSaveRosieTask = async (task) => {
  if (!sb) return null;
  const payload = {
    shop_id: task.shopId, assigned_to: task.assignedTo, message: task.message||'',
    recurrence: task.recurrence||'once', due_date: task.dueDate||null,
    last_done_at: task.lastDoneAt||null, done_at: task.doneAt||null,
    created_by: task.createdBy||'',
  };
  if (task.id) {
    const { error } = await sb.from('rosie_tasks').update(payload).eq('id', task.id);
    if (error) { console.error('Save Rosie task error:', error); throw error; }
    return task.id;
  }
  const { data, error } = await sb.from('rosie_tasks').insert(payload).select().single();
  if (error) { console.error('Save Rosie task error:', error); throw error; }
  return data.id;
};

export const dbDeleteRosieTask = async (id) => {
  if (!sb) return;
  const { error } = await sb.from('rosie_tasks').delete().eq('id', id);
  if (error) console.error('Delete Rosie task error:', error);
};

export const dbMarkRosieTaskDone = async (task) => {
  if (!sb) return;
  const payload = task.recurrence === 'once'
    ? { done_at: new Date().toISOString() }
    : { last_done_at: new Date().toISOString() };
  const { error } = await sb.from('rosie_tasks').update(payload).eq('id', task.id);
  if (error) console.error('Mark Rosie task done error:', error);
};

/* ── Rosie Settings: per-shop config for her dispatch-tracking nag
   (cutoff date to ignore old sales, how many days before she flags one) ── */
export const dbLoadRosieSettings = async (shopId) => {
  if (!sb) return { cutoffDate: '', nagDays: 14 };
  const { data, error } = await sb.from('rosie_settings').select('*').eq('shop_id', shopId).maybeSingle();
  if (error) { console.error('Load Rosie settings error:', error); return { cutoffDate: '', nagDays: 14 }; }
  if (!data) return { cutoffDate: '', nagDays: 14 };
  return { cutoffDate: data.cutoff_date || '', nagDays: data.nag_days ?? 14 };
};

export const dbSaveRosieSettings = async (shopId, settings) => {
  if (!sb) return;
  const payload = {
    shop_id: shopId,
    cutoff_date: settings.cutoffDate || null,
    nag_days: settings.nagDays ?? 14,
    updated_at: new Date().toISOString(),
  };
  const { error } = await sb.from('rosie_settings').upsert(payload, { onConflict: 'shop_id' });
  if (error) console.error('Save Rosie settings error:', error);
};

/* ── Dismissed Shopify orders: permanently hides an order from the
   "Import from Shopify" list, for cases already handled outside the
   automatic duplicate-matching (e.g. entered manually beforehand). ──── */
export const dbLoadDismissedShopifyOrders = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('dismissed_shopify_orders').select('shopify_order_id').eq('shop_id', shopId);
  if (error) { console.error('Load dismissed Shopify orders error:', error); return []; }
  return (data || []).map(r => r.shopify_order_id);
};

export const dbDismissShopifyOrders = async (shopId, shopifyOrderIds) => {
  if (!sb || !shopifyOrderIds.length) return;
  const payload = shopifyOrderIds.map(id => ({ shop_id: shopId, shopify_order_id: id }));
  const { error } = await sb.from('dismissed_shopify_orders').upsert(payload, { onConflict: 'shop_id,shopify_order_id' });
  if (error) console.error('Dismiss Shopify orders error:', error);
};

/* ── Audit finding dismissals: lets Suresh mark a specific audit finding
   as "checked, not an issue" so it stops reappearing on future runs. ── */
export const dbLoadAuditDismissals = async () => {
  if (!sb) return [];
  const { data, error } = await sb.from('audit_dismissals').select('finding_key');
  if (error) { console.error('Load audit dismissals error:', error); return []; }
  return (data || []).map(r => r.finding_key);
};

export const dbDismissAuditFinding = async (findingKey) => {
  if (!sb) return;
  const { error } = await sb.from('audit_dismissals').upsert({ finding_key: findingKey }, { onConflict: 'finding_key' });
  if (error) console.error('Dismiss audit finding error:', error);
};

/* ── Attendance system (ROS India). Two staff share one login, split by
   a lightweight per-person PIN — this is a convenience gate, not real
   authentication, matching the low-stakes nature of "who's clocking in". */
export const dbLoadAttendanceStaff = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('attendance_staff').select('*').eq('shop_id', shopId);
  if (error) { console.error('Load attendance staff error:', error); return []; }
  return (data || []).map(r => ({ staffName: r.staff_name, pin: r.pin }));
};

export const dbSaveAttendanceStaffPin = async (staffName, shopId, pin) => {
  if (!sb) return false;
  const { error } = await sb.from('attendance_staff').upsert({ staff_name: staffName, shop_id: shopId, pin }, { onConflict: 'staff_name' });
  if (error) { console.error('Save attendance PIN error:', error); return false; }
  return true;
};

export const dbLoadAttendanceRecords = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('attendance_records').select('*').eq('shop_id', shopId).order('date', { ascending: false });
  if (error) { console.error('Load attendance records error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, shopId: r.shop_id, staffName: r.staff_name, date: r.date,
    clockIn: r.clock_in, clockOut: r.clock_out,
  }));
};

export const dbClockIn = async (shopId, staffName) => {
  if (!sb) return null;
  const today = new Date().toISOString().slice(0,10);
  const id = `ATT-${staffName}-${today}`;
  const nowIso = new Date().toISOString();
  const { error } = await sb.from('attendance_records').upsert(
    { id, shop_id: shopId, staff_name: staffName, date: today, clock_in: nowIso },
    { onConflict: 'id' }
  );
  if (error) { console.error('Clock in error:', error); return null; }
  return { id, shopId, staffName, date: today, clockIn: nowIso, clockOut: null };
};

export const dbClockOut = async (shopId, staffName, recordId) => {
  if (!sb) return false;
  const nowIso = new Date().toISOString();
  const { error } = await sb.from('attendance_records').update({ clock_out: nowIso }).eq('id', recordId);
  if (error) { console.error('Clock out error:', error); return false; }
  return true;
};

// Admin manual correction — sets/overwrites clock-in and clock-out for a
// specific date, creating the record if none exists yet (e.g. staff
// forgot to clock in at all that day). Times are local "HH:MM" strings.
export const dbSetAttendanceRecord = async (shopId, staffName, date, clockInTime, clockOutTime) => {
  if (!sb) return false;
  const id = `ATT-${staffName}-${date}`;
  const toIso = (time) => time ? new Date(`${date}T${time}:00+05:30`).toISOString() : null;
  const { error } = await sb.from('attendance_records').upsert(
    { id, shop_id: shopId, staff_name: staffName, date, clock_in: toIso(clockInTime), clock_out: toIso(clockOutTime) },
    { onConflict: 'id' }
  );
  if (error) { console.error('Set attendance record error:', error); return false; }
  return true;
};

// Admin-set holidays (beyond the standing Sunday holiday) — festivals,
// granted leave, etc., set in advance.
export const dbLoadAttendanceHolidays = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('attendance_holidays').select('*').eq('shop_id', shopId);
  if (error) { console.error('Load attendance holidays error:', error); return []; }
  return (data || []).map(r => ({ date: r.date, label: r.label || '' }));
};

export const dbAddAttendanceHoliday = async (shopId, date, label) => {
  if (!sb) return false;
  const { error } = await sb.from('attendance_holidays').upsert({ shop_id: shopId, date, label: label || '' }, { onConflict: 'shop_id,date' });
  if (error) { console.error('Add attendance holiday error:', error); return false; }
  return true;
};

export const dbRemoveAttendanceHoliday = async (shopId, date) => {
  if (!sb) return false;
  const { error } = await sb.from('attendance_holidays').delete().eq('shop_id', shopId).eq('date', date);
  if (error) { console.error('Remove attendance holiday error:', error); return false; }
  return true;
};

/* ═══════════════════════════════════════════════════════════
   PAYROLL (ROS India only) — basic salary per staff member, monthly
   payslips computed from the attendance records above, plus salary
   advances (deducted in full on the next payslip) and loans (repaid
   by a fixed monthly instalment the admin sets, tracked to a running
   balance). A generated payslip is stored as a snapshot (`breakdown`
   holds the full computation) so it stays accurate even if attendance
   records are corrected later — regenerating is an explicit delete +
   recreate, never a silent overwrite.
   ═══════════════════════════════════════════════════════════ */
export const dbLoadStaffSalaries = async (shopId) => {
  if (!sb) return {};
  const { data, error } = await sb.from('staff_salaries').select('*').eq('shop_id', shopId);
  if (error) { console.error('Load staff salaries error:', error); return {}; }
  const map = {};
  (data || []).forEach(r => { map[r.staff_name] = Number(r.basic_salary) || 0; });
  return map;
};

export const dbSaveStaffSalary = async (shopId, staffName, basicSalary) => {
  if (!sb) return false;
  const { error } = await sb.from('staff_salaries').upsert(
    { shop_id: shopId, staff_name: staffName, basic_salary: Number(basicSalary) || 0 },
    { onConflict: 'shop_id,staff_name' }
  );
  if (error) { console.error('Save staff salary error:', error); return false; }
  return true;
};

// Carry-forward: when a month's net pay comes out negative (deductions
// exceeded earnings), that shortfall is stored here per staff member and
// automatically pulled into the next payslip generated for them as its
// own deduction line — see PayrollPage's handleGenerate.
export const dbLoadCarryForward = async (shopId) => {
  if (!sb) return {};
  const { data, error } = await sb.from('staff_salaries').select('staff_name, carry_forward_balance').eq('shop_id', shopId);
  if (error) { console.error('Load carry-forward error:', error); return {}; }
  const map = {};
  (data || []).forEach(r => { map[r.staff_name] = Number(r.carry_forward_balance) || 0; });
  return map;
};

export const dbUpdateCarryForward = async (shopId, staffName, balance) => {
  if (!sb) return false;
  const { error } = await sb.from('staff_salaries').upsert(
    { shop_id: shopId, staff_name: staffName, carry_forward_balance: Number(balance) || 0 },
    { onConflict: 'shop_id,staff_name' }
  );
  if (error) { console.error('Update carry-forward error:', error); return false; }
  return true;
};

// Position/designation shown on the payslip (e.g. "Customer Care
// Executive"). Defaults to "Staff" if never set for that person.
export const dbLoadStaffPositions = async (shopId) => {
  if (!sb) return {};
  const { data, error } = await sb.from('staff_salaries').select('staff_name, position').eq('shop_id', shopId);
  if (error) { console.error('Load staff positions error:', error); return {}; }
  const map = {};
  (data || []).forEach(r => { map[r.staff_name] = r.position || 'Staff'; });
  return map;
};

export const dbSaveStaffPosition = async (shopId, staffName, position) => {
  if (!sb) return false;
  const { error } = await sb.from('staff_salaries').upsert(
    { shop_id: shopId, staff_name: staffName, position: String(position || '').trim() || 'Staff' },
    { onConflict: 'shop_id,staff_name' }
  );
  if (error) { console.error('Save staff position error:', error); return false; }
  return true;
};

export const dbLoadSalaryAdvances = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('salary_advances').select('*').eq('shop_id', shopId).order('date_given', { ascending: false });
  if (error) { console.error('Load salary advances error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, staffName: r.staff_name, amount: Number(r.amount) || 0,
    dateGiven: r.date_given, notes: r.notes || '',
    applied: !!r.applied, appliedMonth: r.applied_month || '',
  }));
};

export const dbAddSalaryAdvance = async (shopId, staffName, amount, dateGiven, notes) => {
  if (!sb) return null;
  const id = `ADV-${Date.now().toString().slice(-8)}`;
  const { error } = await sb.from('salary_advances').insert({
    id, shop_id: shopId, staff_name: staffName, amount: Number(amount) || 0,
    date_given: dateGiven, notes: notes || '', applied: false, applied_month: null,
  });
  if (error) { console.error('Add salary advance error:', error); return null; }
  return id;
};

export const dbMarkAdvanceApplied = async (id, appliedMonth) => {
  if (!sb) return false;
  const { error } = await sb.from('salary_advances').update({ applied: true, applied_month: appliedMonth }).eq('id', id);
  if (error) { console.error('Mark advance applied error:', error); return false; }
  return true;
};

export const dbUnmarkAdvanceApplied = async (id) => {
  if (!sb) return false;
  const { error } = await sb.from('salary_advances').update({ applied: false, applied_month: null }).eq('id', id);
  if (error) { console.error('Unmark advance applied error:', error); return false; }
  return true;
};

export const dbDeleteSalaryAdvance = async (id) => {
  if (!sb) return false;
  const { error } = await sb.from('salary_advances').delete().eq('id', id);
  if (error) { console.error('Delete salary advance error:', error); return false; }
  return true;
};

export const dbLoadLoans = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('staff_loans').select('*').eq('shop_id', shopId).order('start_date', { ascending: false });
  if (error) { console.error('Load loans error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, staffName: r.staff_name, principal: Number(r.principal) || 0,
    monthlyInstalment: Number(r.monthly_instalment) || 0, balance: Number(r.balance) || 0,
    startDate: r.start_date, status: r.status || 'ACTIVE', notes: r.notes || '',
  }));
};

export const dbAddLoan = async (shopId, staffName, principal, monthlyInstalment, startDate, notes) => {
  if (!sb) return null;
  const id = `LOAN-${Date.now().toString().slice(-8)}`;
  const { error } = await sb.from('staff_loans').insert({
    id, shop_id: shopId, staff_name: staffName,
    principal: Number(principal) || 0, monthly_instalment: Number(monthlyInstalment) || 0,
    balance: Number(principal) || 0, start_date: startDate, status: 'ACTIVE', notes: notes || '',
  });
  if (error) { console.error('Add loan error:', error); return null; }
  return id;
};

export const dbUpdateLoanBalance = async (id, newBalance, status) => {
  if (!sb) return false;
  const { error } = await sb.from('staff_loans').update({ balance: Math.max(0, Number(newBalance) || 0), status: status || 'ACTIVE' }).eq('id', id);
  if (error) { console.error('Update loan balance error:', error); return false; }
  return true;
};

export const dbDeleteLoan = async (id) => {
  if (!sb) return false;
  const { error } = await sb.from('staff_loans').delete().eq('id', id);
  if (error) { console.error('Delete loan error:', error); return false; }
  return true;
};

export const dbLoadPayrollRecords = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('payroll_records').select('*').eq('shop_id', shopId).order('month', { ascending: false });
  if (error) { console.error('Load payroll records error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, staffName: r.staff_name, month: r.month,
    netPay: Number(r.net_pay) || 0, generatedDate: r.generated_date,
    breakdown: r.breakdown_json || {},
  }));
};

export const dbSavePayrollRecord = async (shopId, staffName, month, netPay, breakdown) => {
  if (!sb) return null;
  const id = `PAY-${staffName}-${month}`;
  const { error } = await sb.from('payroll_records').upsert({
    id, shop_id: shopId, staff_name: staffName, month,
    net_pay: Number(netPay) || 0,
    generated_date: new Date().toISOString().slice(0, 10),
    breakdown_json: breakdown,
  }, { onConflict: 'id' });
  if (error) { console.error('Save payroll record error:', error); return null; }
  return id;
};

export const dbDeletePayrollRecord = async (id) => {
  if (!sb) return false;
  const { error } = await sb.from('payroll_records').delete().eq('id', id);
  if (error) { console.error('Delete payroll record error:', error); return false; }
  return true;
};

/* ── Sales Bonus records — a separate, lightweight monthly payout tied to
   sales volume, released on the 15th rather than with the regular salary
   on the 1st. Deliberately independent of payroll_records: no attendance
   calculation, no deductions (loans/advances/carry-forward stay attached
   only to the salary payslip), just an admin-entered amount and an
   optional note, snapshotted the same way a payslip is. ──────────────── */
export const dbLoadSalesBonusRecords = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('sales_bonus_records').select('*').eq('shop_id', shopId).order('month', { ascending: false });
  if (error) { console.error('Load sales bonus records error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, staffName: r.staff_name, month: r.month,
    amount: Number(r.amount) || 0, note: r.note || '',
    generatedDate: r.generated_date, breakdown: r.breakdown_json || {},
  }));
};

export const dbSaveSalesBonusRecord = async (shopId, staffName, month, amount, note, breakdown) => {
  if (!sb) return null;
  const id = `BONUS-${staffName}-${month}`;
  const { error } = await sb.from('sales_bonus_records').upsert({
    id, shop_id: shopId, staff_name: staffName, month,
    amount: Number(amount) || 0, note: note || '',
    generated_date: new Date().toISOString().slice(0, 10),
    breakdown_json: breakdown,
  }, { onConflict: 'id' });
  if (error) { console.error('Save sales bonus record error:', error); return null; }
  return id;
};

export const dbDeleteSalesBonusRecord = async (id) => {
  if (!sb) return false;
  const { error } = await sb.from('sales_bonus_records').delete().eq('id', id);
  if (error) { console.error('Delete sales bonus record error:', error); return false; }
  return true;
};

/* ── Contract payouts (ROS India payroll → "Contract Payouts") — people paid
   per unit of work (e.g. ₹200 per video) rather than a monthly salary.
   contract_staff = who + their rate; contract_payouts = one saved slip per
   person per month. Entirely separate from payroll_records, so salary
   logic (attendance, advances, loans, carry-forward) is untouched. ───── */
export const dbLoadContractStaff = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('contract_staff').select('*').eq('shop_id', shopId).order('created_at', { ascending: true });
  if (error) { console.error('Load contract staff error:', error); return []; }
  return (data || []).filter(r => r.active !== false).map(r => ({
    name: r.name, position: r.position || '', rate: Number(r.rate) || 0,
    unitLabel: r.unit_label || 'video', startMonth: r.start_month || '',
  }));
};

export const dbSaveContractStaff = async (shopId, p) => {
  if (!sb) return false;
  const { error } = await sb.from('contract_staff').upsert({
    shop_id: shopId, name: p.name, position: p.position || '', rate: Number(p.rate) || 0,
    unit_label: p.unitLabel || 'video', start_month: p.startMonth || '', active: true,
  }, { onConflict: 'shop_id,name' });
  if (error) { console.error('Save contract staff error:', error); return false; }
  return true;
};

export const dbLoadContractPayouts = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('contract_payouts').select('*').eq('shop_id', shopId).order('month', { ascending: false });
  if (error) { console.error('Load contract payouts error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, staffName: r.staff_name, month: r.month,
    units: Number(r.units) || 0, rate: Number(r.rate) || 0, amount: Number(r.amount) || 0,
    note: r.note || '', generatedDate: r.generated_date, breakdown: r.breakdown_json || {},
  }));
};

export const dbSaveContractPayout = async (shopId, staffName, month, units, rate, amount, note, breakdown) => {
  if (!sb) return null;
  const id = `CONTRACT-${staffName}-${month}`;
  const { error } = await sb.from('contract_payouts').upsert({
    id, shop_id: shopId, staff_name: staffName, month,
    units: Number(units) || 0, rate: Number(rate) || 0, amount: Number(amount) || 0, note: note || '',
    generated_date: new Date().toISOString().slice(0, 10),
    breakdown_json: breakdown,
  }, { onConflict: 'id' });
  if (error) { console.error('Save contract payout error:', error); return null; }
  return id;
};

export const dbDeleteContractPayout = async (id) => {
  if (!sb) return false;
  const { error } = await sb.from('contract_payouts').delete().eq('id', id);
  if (error) { console.error('Delete contract payout error:', error); return false; }
  return true;
};

/* ── Petty Cash: ONE shared cash float per shop ("the office kitty") —
   not a per-staff account — topped up in lump sums (₹1,000–2,000) to
   cover shipping/courier and petrol costs. A simple two-entry-type
   cashbook — ISSUE (cash topped up) and SPEND (logged against it) — so
   the balance is always just a sum, never typed in by hand. Every SPEND
   also writes a matching row into Expenses (category "Petty Cash") so
   shop expense totals include it without double entry.

   staff_name on each row records who ENTERED that transaction (issued
   it, or spent against the float) — accountability, not ownership; the
   balance itself is always summed across every row for the shop.

   Corrections never silently overwrite history: editing an entry marks
   the old row is_voided (excluded from the balance, shown struck-through
   in the ledger) and inserts a fresh corrected row, linked back via
   corrects_id — a real cashbook is never erased, only struck and
   re-entered. ──────────────────────────────────────────────────────── */
export const dbLoadPettyCash = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('petty_cash_records').select('*').eq('shop_id', shopId).order('date', { ascending: true });
  if (error) { console.error('Load petty cash error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, staffName: r.staff_name, type: r.type, date: r.date,
    amount: Number(r.amount) || 0, category: r.category || '', description: r.description || '',
    linkedExpenseId: r.linked_expense_id || null,
    isVoided: !!r.is_voided, correctsId: r.corrects_id || null,
  }));
};

const pettyCashId = () => `PC-${Date.now().toString().slice(-8)}-${Math.floor(Math.random()*1000)}`;

export const dbAddPettyCashIssue = async (shopId, enteredBy, amount, date, note) => {
  if (!sb) return null;
  const id = pettyCashId();
  const { error } = await sb.from('petty_cash_records').insert({
    id, shop_id: shopId, staff_name: enteredBy, type: 'ISSUE', date,
    amount: Number(amount) || 0, category: null, description: note || '',
  });
  if (error) { console.error('Save petty cash issue error:', error); return null; }
  return id;
};

export const dbAddPettyCashSpend = async (shopId, spentBy, spentByFullName, amount, date, category, description) => {
  if (!sb) return null;
  // Make sure "Petty Cash" exists as an Expenses category (idempotent —
  // dbSaveExpenseCategory no-ops if it's already there), then mirror this
  // spend into Expenses so shop totals include it automatically.
  await dbSaveExpenseCategory(shopId, 'Petty Cash').catch(()=>{});
  const expDesc = `${category || 'Petty Cash'}${description ? ` — ${description}` : ''} (${spentByFullName || spentBy})`;
  const expResult = await dbSaveExpense(shopId, {
    date, cat: 'Petty Cash', desc: expDesc, amount, method: 'Cash',
    notes: `Petty cash spend — ${spentByFullName || spentBy}`,
  });
  const id = pettyCashId();
  const { error } = await sb.from('petty_cash_records').insert({
    id, shop_id: shopId, staff_name: spentBy, type: 'SPEND', date,
    amount: Number(amount) || 0, category: category || '', description: description || '',
    linked_expense_id: expResult?.uuid || null,
  });
  if (error) { console.error('Save petty cash spend error:', error); return null; }
  return id;
};

// Corrects an ISSUE entry: strikes the original (excluded from the
// balance, kept for the audit trail) and inserts a fresh corrected row.
export const dbEditPettyCashIssue = async (shopId, original, enteredBy, amount, date, note) => {
  if (!sb) return null;
  const { error: voidErr } = await sb.from('petty_cash_records').update({ is_voided: true }).eq('id', original.id).eq('shop_id', shopId);
  if (voidErr) { console.error('Void petty cash issue error:', voidErr); return null; }
  const id = pettyCashId();
  const { error } = await sb.from('petty_cash_records').insert({
    id, shop_id: shopId, staff_name: enteredBy, type: 'ISSUE', date,
    amount: Number(amount) || 0, category: null, description: note || '', corrects_id: original.id,
  });
  if (error) { console.error('Save corrected petty cash issue error:', error); return null; }
  return id;
};

// Corrects a SPEND entry the same way, and updates the linked Expenses
// row IN PLACE (rather than voiding + duplicating it) so shop expense
// totals reflect the correction without double-counting.
export const dbEditPettyCashSpend = async (shopId, original, spentBy, spentByFullName, amount, date, category, description) => {
  if (!sb) return null;
  if (original.linkedExpenseId) {
    const expDesc = `${category || 'Petty Cash'}${description ? ` — ${description}` : ''} (${spentByFullName || spentBy})`;
    await dbSaveExpense(shopId, {
      _uuid: original.linkedExpenseId, date, cat: 'Petty Cash', desc: expDesc, amount, method: 'Cash',
      notes: `Petty cash spend — ${spentByFullName || spentBy} (corrected)`,
    }).catch(()=>{});
  }
  const { error: voidErr } = await sb.from('petty_cash_records')
    .update({ is_voided: true, linked_expense_id: null }) // hand the expense link over to the corrected row below
    .eq('id', original.id).eq('shop_id', shopId);
  if (voidErr) { console.error('Void petty cash spend error:', voidErr); return null; }
  const id = pettyCashId();
  const { error } = await sb.from('petty_cash_records').insert({
    id, shop_id: shopId, staff_name: spentBy, type: 'SPEND', date,
    amount: Number(amount) || 0, category: category || '', description: description || '',
    linked_expense_id: original.linkedExpenseId || null, corrects_id: original.id,
  });
  if (error) { console.error('Save corrected petty cash spend error:', error); return null; }
  return id;
};

export const dbDeletePettyCash = async (id, shopId, linkedExpenseId) => {
  if (!sb) return false;
  if (linkedExpenseId) await dbDeleteExpense(linkedExpenseId, shopId).catch(()=>{});
  const { error } = await sb.from('petty_cash_records').delete().eq('id', id).eq('shop_id', shopId);
  if (error) { console.error('Delete petty cash record error:', error); return false; }
  return true;
};

/* ── Inventory management (ROS India stocked items only). Every stock
   change — sale-out or restock-in — is logged as its own movement, so
   an item's history is a real ledger, not just a running number. ────── */
export const dbLoadInventoryItems = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('inventory_items').select('*').eq('shop_id', shopId).order('name');
  if (error) { console.error('Load inventory items error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, name: r.name, category: r.category || null, currentStock: Number(r.current_stock) || 0,
    totalStocked: Number(r.total_stocked) || 0, itemType: r.item_type || 'hair', createdAt: r.created_at,
    sortOrder: (r.sort_order === null || r.sort_order === undefined) ? null : Number(r.sort_order),
  }));
};

// `itemType`: 'hair' (default — the original Fresh Stock window) or
// 'clothes' (the separate Clothes Stock window). Everything else about an
// item — its movement ledger, restock/correction/sale flow — works
// identically regardless of type; only which window it's grouped into
// differs.
export const dbAddInventoryItem = async (shopId, name, initialStock, category, itemType = 'hair') => {
  if (!sb) return null;
  const id = `INV-${Date.now().toString().slice(-8)}`;
  const stock = Number(initialStock) || 0;
  const { error } = await sb.from('inventory_items').insert({
    id, shop_id: shopId, name, category: category || null, current_stock: 0, total_stocked: 0, item_type: itemType || 'hair',
  });
  if (error) { console.error('Add inventory item error:', error); return null; }
  if (stock > 0) {
    // dbAddInventoryMovement is the single source of truth for stock
    // changes — inserting the item at 0 first and letting this call set
    // the real starting stock avoids double-counting it.
    await dbAddInventoryMovement(shopId, id, 'restock', stock, new Date().toISOString().slice(0,10), null, null, 'Initial stock');
  }
  return id;
};

// Renames an item and/or moves it to a different category — used for
// correcting a name or re-grouping an item without touching its stock
// history (that lives entirely in inventory_movements and is untouched).
export const dbUpdateInventoryItem = async (shopId, itemId, { name, category } = {}) => {
  if (!sb) return false;
  const patch = {};
  if (name !== undefined) patch.name = name;
  if (category !== undefined) patch.category = category || null;
  if (Object.keys(patch).length === 0) return true;
  const { error } = await sb.from('inventory_items').update(patch).eq('id', itemId).eq('shop_id', shopId);
  if (error) { console.error('Update inventory item error:', error); return false; }
  return true;
};

/* ── Product order (admin-managed). Needs stock_product_order.sql; if that has not been run yet the
   writer returns false and the sheet simply stays A→Z. ─────────────────────────────────────────── */
// Saves the display order of products: itemIds in the order they should appear.
export const dbSetInventoryItemOrder = async (shopId, itemIds) => {
  if (!sb) return false;
  const results = await Promise.all((itemIds || []).map((id, i) =>
    sb.from('inventory_items').update({ sort_order: i * 10 }).eq('id', id).eq('shop_id', shopId)));
  const bad = results.find(r => r.error);
  if (bad) { console.error('Set item order error:', bad.error); return false; }
  return true;
};

export const dbDeleteInventoryItem = async (shopId, itemId) => {
  if (!sb) return false;
  const { error } = await sb.from('inventory_items').delete().eq('id', itemId).eq('shop_id', shopId);
  if (error) { console.error('Delete inventory item error:', error); return false; }
  await sb.from('inventory_movements').delete().eq('item_id', itemId);
  return true;
};

export const dbLoadInventoryMovements = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('inventory_movements').select('*').eq('shop_id', shopId).order('date', { ascending: false });
  if (error) { console.error('Load inventory movements error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, itemId: r.item_id, type: r.type, qty: Number(r.qty) || 0,
    date: r.date, saleId: r.sale_id, customer: r.customer, note: r.note || '',
    byName: r.by_name || '', loggedAt: r.logged_at || '',
  }));
};

/* ── Stock checks: "a person looked at the stock" — recorded even when nothing changed (columns / table: stock_checks.sql).
   itemId '' = the whole Hair / Clothes window was checked. dbLoadStockChecks returns null if the table has not been created yet. ── */
export const dbLoadStockChecks = async (shopId) => {
  if (!sb) return null;
  const { data, error } = await sb.from('stock_checks').select('*').eq('shop_id', shopId).order('checked_at', { ascending: false }).limit(2000);
  if (error) { console.warn('Load stock checks error (run stock_checks.sql?):', error.message); return null; }
  return (data || []).map(r => ({ id: r.id, itemId: r.item_id || '', itemType: r.item_type || 'hair', checkedAt: r.checked_at || '', byName: r.by_name || '', note: r.note || '' }));
};
export const dbAddStockCheck = async (shopId, { itemId = '', itemType = 'hair', by = '', note = '' } = {}) => {
  if (!sb) return { error: 'No Supabase client' };
  const id = `CHK-${Date.now().toString().slice(-8)}-${Math.floor(Math.random() * 1000)}`;
  const { error } = await sb.from('stock_checks').insert({ id, shop_id: shopId, item_id: itemId || null, item_type: itemType || 'hair', checked_at: new Date().toISOString(), by_name: by || '', note: note || '' });
  if (error) { console.error('Add stock check error:', error); return { error: error.message }; }
  return { ok: true };
};

/* ── Stock shortages: the admin types a physical count that is LOWER than the system stock; the difference waits here until
   staff explain it (who / when / why). Each explanation becomes a stock-out ("sale") on its own date. Needs stock_shortages.sql —
   dbLoadStockShortages returns null if that table has not been created yet. ── */
const shortageRow = (r) => ({
  id: r.id, itemId: r.item_id, itemName: r.item_name || '', systemQty: Number(r.system_qty) || 0, countedQty: Number(r.counted_qty) || 0,
  shortQty: Number(r.short_qty) || 0, explainedQty: Number(r.explained_qty) || 0, status: r.status || 'PENDING',
  foundBy: r.found_by || '', foundAt: r.found_at || '', closedAt: r.closed_at || '', log: r.log || '', kind: r.kind === 'extra' ? 'extra' : 'short',
});
export const dbLoadStockShortages = async (shopId) => {
  if (!sb) return null;
  const { data, error } = await sb.from('stock_shortages').select('*').eq('shop_id', shopId).order('found_at', { ascending: false }).limit(1000);
  if (error) { console.warn('Load stock shortages error (run stock_shortages.sql?):', error.message); return null; }
  return (data || []).map(shortageRow);
};
export const dbAddStockShortage = async (shopId, { itemId, itemName = '', systemQty = 0, countedQty = 0, by = '' } = {}) => {
  if (!sb) return { error: 'No Supabase client' };
  const id = `SHT-${Date.now().toString().slice(-8)}-${Math.floor(Math.random() * 1000)}`;
  const diff = Number(systemQty) - Number(countedQty);     // > 0 short, < 0 extra
  if (diff === 0) return { error: 'The count matches the system' };
  const kind = diff < 0 ? 'extra' : 'short';
  const base = { id, shop_id: shopId, item_id: itemId, item_name: itemName, system_qty: Number(systemQty), counted_qty: Number(countedQty), short_qty: Math.abs(diff), explained_qty: 0, status: 'PENDING', found_by: by || '', found_at: new Date().toISOString() };
  let { error } = await sb.from('stock_shortages').insert({ ...base, kind });
  if (error && kind === 'short') ({ error } = await sb.from('stock_shortages').insert(base));   // older table without the kind column: a short still works
  if (error) { console.error('Add stock shortage error:', error); return { error: error.message + (kind === 'extra' ? ' (run stock_shortages.sql again in Supabase)' : '') }; }
  return { ok: true, id, kind };
};
export const dbCancelStockShortage = async (id) => {
  if (!sb) return { error: 'No Supabase client' };
  const { error } = await sb.from('stock_shortages').update({ status: 'CANCELLED', closed_at: new Date().toISOString() }).eq('id', id);
  if (error) { console.error('Cancel stock shortage error:', error); return { error: error.message }; }
  return { ok: true };
};
// One explanation from staff: logs the stock-out on the date they give, then records it against the shortage.
export const dbExplainStockShortage = async (shopId, shortage, { qty, date, reason = '', customer = '', by = '', note = '', saleId = '' } = {}) => {
  if (!sb) return { error: 'No Supabase client' };
  const q = Number(qty) || 0;
  const remaining = (Number(shortage.shortQty) || 0) - (Number(shortage.explainedQty) || 0);
  if (!(q > 0) || q > remaining) return { error: 'Quantity must be between 1 and ' + remaining };
  const extra = shortage.kind === 'extra';
  const movNote = (extra ? 'Extra found in stock count (' : 'Short found in stock count (') + shortage.id + ')' + (reason ? ' · ' + reason : '') + (customer && extra ? ' · ' + customer : '') + (note ? ' · ' + note : '');
  // short = stock went out on that date ("sale"); extra = stock came in on that date ("restock")
  const ok = extra
    ? await dbAddInventoryMovement(shopId, shortage.itemId, 'restock', q, date, null, null, movNote, by)
    : await dbAddInventoryMovement(shopId, shortage.itemId, 'sale', q, date, saleId || null, customer || reason || 'Stock short', movNote, by);
  if (!ok) return { error: 'Could not save the stock entry' };
  const newExplained = (Number(shortage.explainedQty) || 0) + q;
  const done = newExplained >= (Number(shortage.shortQty) || 0);
  const line = [date, q + ' pc', reason, customer, by].filter(Boolean).join(' · ');
  const { error } = await sb.from('stock_shortages').update({
    explained_qty: newExplained, status: done ? 'EXPLAINED' : 'PENDING', closed_at: done ? new Date().toISOString() : '',
    log: (shortage.log ? shortage.log + '\n' : '') + line,
  }).eq('id', shortage.id);
  if (error) { console.error('Update stock shortage error:', error); return { error: 'The stock-out was saved, but the shortage record could not be updated: ' + error.message, saved: true }; }
  return { ok: true };
};

// Explains an EARLIER unexplained stock correction (the "Now N" figure on the Stock sheet): the stock-out ("sale") or stock-in
// ("restock") is logged on the date given, and the old correction is reversed by the same quantity, so today's stock stays exactly
// the same while the Sold / Added / Closing figures now carry the explained entry on its own date.
export const dbExplainCorrection = async (shopId, itemId, kind, { qty, date, reason = '', customer = '', by = '', note = '', saleId = '' } = {}) => {
  const q = Number(qty) || 0;
  if (!(q > 0)) return { error: 'Enter a quantity' };
  const extra = kind === 'extra';
  const movNote = (extra ? 'Extra explained (earlier stock correction)' : 'Short explained (earlier stock correction)') + (reason ? ' · ' + reason : '') + (customer && extra ? ' · ' + customer : '') + (note ? ' · ' + note : '');
  const ok = extra
    ? await dbAddInventoryMovement(shopId, itemId, 'restock', q, date, null, null, movNote, by)
    : await dbAddInventoryMovement(shopId, itemId, 'sale', q, date, saleId || null, customer || reason || 'Stock short', movNote, by);
  if (!ok) return { error: 'Could not save the stock entry' };
  const rev = await dbAddInventoryMovement(shopId, itemId, 'correction', extra ? -q : q, new Date().toISOString().slice(0, 10), null, null, 'Reverses the earlier correction — now explained above', by);
  if (!rev) return { error: 'The explained entry was saved, but the old correction could not be reversed — stock now shows ' + q + ' ' + (extra ? 'too many' : 'too few') + '. Please ask admin to fix it with Correct Stock.', saved: true };
  return { ok: true };
};

export const dbAddInventoryMovement = async (shopId, itemId, type, qty, date, saleId, customer, note, by) => {
  if (!sb) return false;
  const id = `MOV-${Date.now().toString().slice(-6)}-${Math.floor(Math.random()*1000)}`;
  const row = { id, item_id: itemId, shop_id: shopId, type, qty, date, sale_id: saleId, customer, note: note || '' };
  // Who made the change and when (columns: stock_checks.sql). If they have not been added yet the movement is still saved without them.
  let { error: moveErr } = await sb.from('inventory_movements').insert({ ...row, by_name: by || '', logged_at: new Date().toISOString() });
  if (moveErr) {
    console.warn('Add inventory movement with staff name failed, retrying without it:', moveErr.message);
    ({ error: moveErr } = await sb.from('inventory_movements').insert(row));
  }
  if (moveErr) { console.error('Add inventory movement error:', moveErr); return false; }

  const { data: item, error: fetchErr } = await sb.from('inventory_items').select('current_stock,total_stocked').eq('id', itemId).maybeSingle();
  if (fetchErr || !item) { console.error('Fetch inventory item for stock update error:', fetchErr); return false; }

  // 'restock' and 'sale' both carry a positive qty (in / out respectively).
  // 'correction' carries a signed qty — the admin-entered adjustment after
  // a physical stock count — applied to current_stock as-is, same as a
  // restock's qty is added as-is. Only a real restock counts toward
  // total_stocked; a correction is fixing an error, not new stock arriving,
  // so it must not inflate "Total Ever Stocked" / skew "Total Sold".
  const delta = type === 'restock' ? qty : type === 'correction' ? qty : -qty;
  const newStock = Number(item.current_stock || 0) + delta;
  const newTotal = type === 'restock' ? Number(item.total_stocked || 0) + qty : Number(item.total_stocked || 0);
  const { error: updateErr } = await sb.from('inventory_items').update({ current_stock: newStock, total_stocked: newTotal }).eq('id', itemId);
  if (updateErr) { console.error('Update inventory stock error:', updateErr); return false; }
  return true;
};

/* ── Admin tools: delete one wrong stock entry, and reset a whole stock list ── */

// Removes a single movement and reverses its effect on the item's counters
// (restock: stock and total-ever-stocked go back down; sale: stock goes back
// up; correction: the signed adjustment is undone).
// Keeps a shortage record (stock_shortages.sql) in step when an entry that explained it is edited or deleted.
const adjustShortageFor = async (note, qtyChange) => {
  const mt = String(note || '').match(/\((SHT-[^)]+)\)/);
  if (!mt || !qtyChange) return;
  const { data: sh } = await sb.from('stock_shortages').select('*').eq('id', mt[1]).maybeSingle();
  if (!sh) return;
  const explained = Math.max(0, (Number(sh.explained_qty) || 0) + qtyChange);
  const done = explained >= (Number(sh.short_qty) || 0);
  await sb.from('stock_shortages').update({ explained_qty: explained, status: done ? 'EXPLAINED' : 'PENDING', closed_at: done ? (sh.closed_at || new Date().toISOString()) : '' }).eq('id', sh.id);
};
const MOVE_LABEL = { sale: 'Sold', restock: 'Restocked', correction: 'Corrected' };

// Removes a single movement and reverses its effect on the item's counters
// (restock: stock and total-ever-stocked go back down; sale: stock goes back
// up; correction: the signed adjustment is undone). A zero-quantity "Corrected" line is left
// behind saying who deleted what, so the history keeps a trace. If the entry was explaining a
// stock-count shortage, that shortage goes back to "waiting for an explanation".
export const dbDeleteInventoryMovement = async (shopId, movementId, by = '') => {
  if (!sb) return false;
  const { data: m, error: mErr } = await sb.from('inventory_movements').select('*').eq('id', movementId).eq('shop_id', shopId).maybeSingle();
  if (mErr || !m) { console.error('Find inventory movement error:', mErr); return false; }
  const { data: item, error: iErr } = await sb.from('inventory_items').select('current_stock,total_stocked').eq('id', m.item_id).maybeSingle();
  if (iErr) { console.error('Fetch inventory item error:', iErr); return false; }
  const qty = Number(m.qty) || 0;
  const { error: delErr } = await sb.from('inventory_movements').delete().eq('id', movementId).eq('shop_id', shopId);
  if (delErr) { console.error('Delete inventory movement error:', delErr); return false; }
  if (item) {
    const cur = Number(item.current_stock || 0);
    const tot = Number(item.total_stocked || 0);
    const patch = m.type === 'restock'
      ? { current_stock: cur - qty, total_stocked: Math.max(0, tot - qty) }
      : m.type === 'correction'
        ? { current_stock: cur - qty }
        : { current_stock: cur + qty };
    const { error: uErr } = await sb.from('inventory_items').update(patch).eq('id', m.item_id);
    if (uErr) { console.error('Update inventory stock after delete error:', uErr); return false; }
  }
  if (m.type !== 'correction') await adjustShortageFor(m.note, -qty);
  if (qty !== 0) {
    await dbAddInventoryMovement(shopId, m.item_id, 'correction', 0, new Date().toISOString().slice(0, 10), null, null,
      'Entry deleted by ' + (by || 'staff') + ': ' + (MOVE_LABEL[m.type] || m.type) + ' ' + qty + ' on ' + String(m.date || '').slice(0, 10) + (m.customer ? ' to ' + m.customer : '') + (m.by_name ? ' (entered by ' + m.by_name + ')' : ''), by);
  }
  return true;
};

// Edits a sale / restock entry (quantity, date, customer, sale link, note) and adjusts the item's stock by the difference.
// Corrections cannot be edited (delete and re-enter them). A zero-quantity "Corrected" line records who changed what.
export const dbUpdateInventoryMovement = async (shopId, movementId, { qty, date, customer = '', note = '', saleId = '' } = {}, by = '') => {
  if (!sb) return { error: 'No Supabase client' };
  const { data: m, error: mErr } = await sb.from('inventory_movements').select('*').eq('id', movementId).eq('shop_id', shopId).maybeSingle();
  if (mErr || !m) return { error: 'Could not find this entry' };
  if (m.type === 'correction') return { error: 'A stock correction cannot be edited' };
  const oldQty = Number(m.qty) || 0, newQty = Number(qty) || 0;
  if (!(newQty > 0)) return { error: 'Enter a quantity' };
  const { data: item, error: iErr } = await sb.from('inventory_items').select('current_stock,total_stocked').eq('id', m.item_id).maybeSingle();
  if (iErr || !item) return { error: 'Could not find the item' };
  const isSale = m.type === 'sale';
  const patch = { qty: newQty, date, note: note || '' };
  if (isSale) { patch.customer = customer; patch.sale_id = saleId || null; }
  const { error: uErr } = await sb.from('inventory_movements').update(patch).eq('id', movementId).eq('shop_id', shopId);
  if (uErr) return { error: uErr.message };
  const diff = newQty - oldQty;
  if (diff !== 0) {
    const cur = Number(item.current_stock || 0), tot = Number(item.total_stocked || 0);
    const stockPatch = isSale ? { current_stock: cur - diff } : { current_stock: cur + diff, total_stocked: Math.max(0, tot + diff) };
    const { error: sErr } = await sb.from('inventory_items').update(stockPatch).eq('id', m.item_id);
    if (sErr) return { error: 'The entry was changed, but the stock count could not be updated: ' + sErr.message };
    await adjustShortageFor(m.note, diff);
  }
  const bits = [];
  if (diff !== 0) bits.push('qty ' + oldQty + ' → ' + newQty);
  if (String(m.date || '').slice(0, 10) !== date) bits.push('date ' + String(m.date || '').slice(0, 10) + ' → ' + date);
  if (isSale && (m.customer || '') !== customer) bits.push('customer ' + (m.customer || '—') + ' → ' + (customer || '—'));
  if (isSale && (m.sale_id || '') !== (saleId || '')) bits.push('invoice ' + (m.sale_id || '—') + ' → ' + (saleId || '—'));
  if ((m.note || '') !== (note || '')) bits.push('note changed');
  if (bits.length) await dbAddInventoryMovement(shopId, m.item_id, 'correction', 0, new Date().toISOString().slice(0, 10), null, null, 'Entry edited by ' + (by || 'staff') + ' (' + (MOVE_LABEL[m.type] || m.type) + '): ' + bits.join(', '), by);
  return { ok: true };
};

// Resets the given items: every movement (history) is removed and the counters go
// back to 0. With deleteItems=true the products themselves are removed as well.
export const dbResetInventoryItems = async (shopId, itemIds, deleteItems = false) => {
  if (!sb) return false;
  const ids = (itemIds || []).filter(Boolean);
  if (ids.length === 0) return true;
  const { error: mErr } = await sb.from('inventory_movements').delete().eq('shop_id', shopId).in('item_id', ids);
  if (mErr) { console.error('Reset inventory movements error:', mErr); return false; }
  if (deleteItems) {
    const { error } = await sb.from('inventory_items').delete().eq('shop_id', shopId).in('id', ids);
    if (error) { console.error('Reset (delete) inventory items error:', error); return false; }
  } else {
    const { error } = await sb.from('inventory_items').update({ current_stock: 0, total_stocked: 0 }).eq('shop_id', shopId).in('id', ids);
    if (error) { console.error('Reset inventory items error:', error); return false; }
  }
  return true;
};

/* ── Upfront refunds: money returned before dispatch (cancellation,
   stock issue, payment problem) — no item ever comes back. ─────────── */
export const dbLoadUpfrontRefunds = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('upfront_refunds').select('*').eq('shop_id', shopId).order('date', { ascending: false });
  if (error) { console.error('Load upfront refunds error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, saleId: r.sale_id, customer: r.customer, phone: r.phone || '',
    amount: Number(r.amount) || 0, isFull: r.is_full !== false,
    reason: r.reason || 'Other', reasonNote: r.reason_note || '',
    refundMethod: r.refund_method || '', refundToName: r.refund_to_name || '',
    date: r.date, staffNotes: r.staff_notes || '',
  }));
};

export const dbAddUpfrontRefund = async (shopId, refund) => {
  if (!sb) return null;
  const id = `UFR-${Date.now().toString().slice(-8)}`;
  const { error } = await sb.from('upfront_refunds').insert({
    id, shop_id: shopId,
    sale_id: refund.saleId || null,
    customer: refund.customer || '',
    phone: refund.phone || '',
    amount: Number(refund.amount) || 0,
    is_full: !!refund.isFull,
    reason: refund.reason || 'Other',
    reason_note: refund.reasonNote || '',
    refund_method: refund.refundMethod || '',
    refund_to_name: refund.refundToName || '',
    date: refund.date || new Date().toISOString().slice(0,10),
    staff_notes: refund.staffNotes || '',
  });
  if (error) { console.error('Add upfront refund error:', error); return null; }
  return id;
};

export const dbDeleteUpfrontRefund = async (shopId, id) => {
  if (!sb) return false;
  const { error } = await sb.from('upfront_refunds').delete().eq('id', id).eq('shop_id', shopId);
  if (error) { console.error('Delete upfront refund error:', error); return false; }
  return true;
};

/* ═══════════════════════════════════════════════════════════
   GIFT VOUCHERS  (shop-isolated) — store credit issued instead of
   cash, e.g. as a return resolution or a goodwill gesture. Tracked
   separately from `returns`: a voucher stays open (a real
   liability) long after any return case is closed, and it may not
   be tied to a return at all.
   ═══════════════════════════════════════════════════════════ */
const VOUCHER_SHOP_PREFIX = { 'ros-selections': 'SEL', 'ros-hairlines': 'HL', 'ros-india': 'IND' };

export const dbLoadGiftVouchers = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('gift_vouchers').select('*').eq('shop_id', shopId).order('issued_date', { ascending: false });
  if (error) { console.error('Load gift vouchers error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, saleId: r.sale_id || null, returnId: r.return_id || null,
    customer: r.customer || '', phone: r.phone || '',
    amount: Number(r.amount) || 0,
    reason: r.reason || 'Other', reasonNote: r.reason_note || '',
    status: r.status || 'ACTIVE',
    issuedDate: r.issued_date, redeemedDate: r.redeemed_date || '',
    redeemedNote: r.redeemed_note || '', staffNotes: r.staff_notes || '',
  }));
};

export const dbAddGiftVoucher = async (shopId, v) => {
  if (!sb) return null;
  const prefix = VOUCHER_SHOP_PREFIX[shopId] || 'GV';
  // Timestamp-tail rather than a sequential counter — no race between two
  // staff issuing a voucher at the same moment, at the cost of the code
  // not being a clean running number. Still short enough to read off a
  // receipt or type into WhatsApp.
  const id = `GV-${prefix}-${Date.now().toString().slice(-7)}`;
  const { error } = await sb.from('gift_vouchers').insert({
    id, shop_id: shopId,
    sale_id: v.saleId || null,
    return_id: v.returnId || null,
    customer: v.customer || '',
    phone: v.phone || '',
    amount: Number(v.amount) || 0,
    reason: v.reason || 'Other',
    reason_note: v.reasonNote || '',
    status: 'ACTIVE',
    issued_date: v.issuedDate || new Date().toISOString().slice(0,10),
    staff_notes: v.staffNotes || '',
  });
  if (error) { console.error('Add gift voucher error:', error); return null; }
  return id;
};

export const dbUpdateGiftVoucher = async (shopId, id, patch) => {
  if (!sb) return false;
  const payload = {};
  if ('status' in patch) payload.status = patch.status;
  if ('redeemedDate' in patch) payload.redeemed_date = patch.redeemedDate || null;
  if ('redeemedNote' in patch) payload.redeemed_note = patch.redeemedNote || '';
  const { error } = await sb.from('gift_vouchers').update(payload).eq('id', id).eq('shop_id', shopId);
  if (error) { console.error('Update gift voucher error:', error); return false; }
  return true;
};

export const dbDeleteGiftVoucher = async (shopId, id) => {
  if (!sb) return false;
  const { error } = await sb.from('gift_vouchers').delete().eq('id', id).eq('shop_id', shopId);
  if (error) { console.error('Delete gift voucher error:', error); return false; }
  return true;
};

/* ═══════════════════════════════════════════════════════════
   DISPATCH LOG  (ROS India — daily despatch sheet)
   Independent of `sales`: one row per parcel, soft-linked back to the
   sale via sale_id so the same order can appear more than once if it
   ships in multiple parcels.
   ═══════════════════════════════════════════════════════════ */
export const dbSaveDispatchEntry = async (shopId, e) => {
  if (!sb) return { error: 'No Supabase client' };

  const payload = {
    shop_id:       shopId,
    sale_id:       e.saleId || '',
    dispatch_date: e.dispatchDate || today(),
    customer:      e.customer || '',
    phone:         e.phone || '',
    address:       e.address || '',
    tracking_no:   e.trackingNo || '',
    shipper:       e.shipper || '',
    notified:      !!e.notified,
    remarks:       e.remarks || '',
    delivered:      !!e.delivered,
    delivered_date: e.deliveredDate || '',
    link_warning:   e.linkWarning || '',
  };

  // Lost / auto-delivered flags (columns: dispatch_lost_autodeliver.sql). If the columns haven't been
  // added yet the entry is still saved without them; a warning is returned only when a flag was actually set.
  const extra = { lost: !!e.lost, lost_date: e.lostDate || '', auto_delivered: !!e.autoDelivered };
  const flagged = !!(e.lost || e.autoDelivered);
  const warn = 'Saved, but the Lost / auto-delivered mark was NOT stored — run dispatch_lost_autodeliver.sql once in Supabase.';

  const write = async (pl) => {
    if (e._uuid) {
      const { error } = await sb.from('dispatch_log').update(pl).eq('id', e._uuid).eq('shop_id', shopId);
      return { error, uuid: e._uuid };
    }
    const { data, error } = await sb.from('dispatch_log').insert(pl).select('id').single();
    return { error, uuid: data?.id };
  };

  // Delivery confirmation (how a delivery was confirmed + which staff member handled it; columns: dispatch_delivery_confirm.sql).
  // If those columns are missing the entry is still saved (without them), and a warning is returned only when something was set.
  const conf = { delivery_confirm: e.deliveryConfirm || '', delivered_by: e.deliveredBy || '' };
  const confSet = !!(e.deliveryConfirm || e.deliveredBy);
  // Shipping amount paid to the courier (column: dispatch_ship_cost.sql). Only sent when the entry carries it; if the column is
  // missing the entry is still saved without it, and a warning is returned only when an amount was actually entered.
  const cost = (e.shipCost !== undefined) ? { ship_cost: (e.shipCost === '' || e.shipCost === null) ? null : Number(e.shipCost) } : null;
  const costSet = !!(cost && cost.ship_cost !== null && Number.isFinite(cost.ship_cost));
  const unitCol = (e.dispatchUnit !== undefined) ? { dispatch_unit: e.dispatchUnit || '' } : null;   // dispatch-unit (column: dispatch_unit.sql)
  let res = await write({ ...payload, ...extra, ...conf, ...(cost || {}), ...(unitCol || {}) });
  let costWarn = null;
  if (res.error && unitCol) {
    console.warn('⚠️ Dispatch save with the dispatch-unit column failed, retrying without it:', res.error.message);
    res = await write({ ...payload, ...extra, ...conf, ...(cost || {}) });
    if (!res.error && e.dispatchUnit) costWarn = 'Saved, but the dispatch unit was NOT stored — run dispatch_unit.sql once in Supabase.';
  }
  if (res.error && cost) {
    console.warn('⚠️ Dispatch save with the shipping-amount column failed, retrying without it:', res.error.message);
    res = await write({ ...payload, ...extra, ...conf });
    if (!res.error && costSet) costWarn = 'Saved, but the shipping amount was NOT stored — run dispatch_ship_cost.sql once in Supabase.';
  }
  let warning = null;
  if (res.error) {
    console.warn('⚠️ Dispatch save with delivery-confirmation columns failed, retrying without them:', res.error.message);
    res = await write({ ...payload, ...extra });
    if (!res.error && confSet) warning = 'Saved, but the delivery confirmation (method / staff name) was NOT stored — run dispatch_delivery_confirm.sql once in Supabase.';
  }
  if (res.error) {
    console.warn('⚠️ Dispatch save with lost/auto flags failed, retrying without them:', res.error.message);
    res = await write(payload);
    if (!res.error && flagged) warning = warn;
  }
  if (res.error) { console.error('❌ Save dispatch entry error:', res.error); return { error: res.error.message }; }
  return { error: null, uuid: res.uuid, warning: warning || costWarn };
};

export const dbLoadDispatchLog = async (shopId) => {
  if (!sb) return null;
  const { data, error } = await sb.from('dispatch_log').select('*')
    .eq('shop_id', shopId)
    .order('dispatch_date', { ascending: false })
    .order('created_at', { ascending: true });
  if (error) { console.error('Load dispatch log error:', error); return null; }
  return data.map(r => ({
    uuid:         r.id,
    saleId:       r.sale_id || '',
    dispatchDate: r.dispatch_date || '',
    customer:     r.customer || '',
    phone:        r.phone || '',
    address:      r.address || '',
    trackingNo:   r.tracking_no || '',
    shipper:      r.shipper || '',
    notified:     !!r.notified,
    remarks:      r.remarks || '',
    delivered:    !!r.delivered,
    deliveredDate: r.delivered_date || '',
    lost:         !!r.lost,
    lostDate:     r.lost_date || '',
    autoDelivered: !!r.auto_delivered,
    deliveryConfirm: r.delivery_confirm || '',
    deliveredBy:  r.delivered_by || '',
    linkWarning:  r.link_warning || '',
    shipCost:     r.ship_cost === undefined ? undefined : (r.ship_cost === null ? '' : Number(r.ship_cost)),
    dispatchUnit: r.dispatch_unit === undefined ? undefined : (r.dispatch_unit || ''),
    createdAt:    r.created_at || '',
  }));
};

export const dbDeleteDispatchEntry = async (id, shopId) => {
  if (!sb) return;
  const { error } = await sb.from('dispatch_log').delete()
    .eq('id', id).eq('shop_id', shopId);
  if (error) console.error('Delete dispatch entry error:', error);
  else console.log('✅ Dispatch entry deleted:', id);
};

/* ═══════════════════════════════════════════════════════════
   DAY BOOK  (ROS India — the shared UK/India handover log)
   Independent of everything else in the app: a quick note doesn't need
   a sale or customer to attach to, so this deliberately stays freeform.
   `replies` is a lightweight in-place thread (no separate table) so a
   staff nudge on an unresolved note stays attached to the same entry
   instead of becoming a new one.
   ═══════════════════════════════════════════════════════════ */
export const dbLoadDayBookNotes = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('daybook_notes').select('*')
    .eq('shop_id', shopId)
    .order('created_at', { ascending: true });
  if (error) { console.error('Load day book notes error:', error); return []; }
  return (data || []).map(r => ({
    id:           r.id,
    author:       r.author || '',
    authorRole:   r.author_role || 'staff',
    text:         r.text || '',
    urgent:       !!r.urgent,
    status:       r.status || 'open',
    createdAt:    r.created_at || '',
    resolvedAt:   r.resolved_at || null,
    resolvedBy:   r.resolved_by || '',
    resolvedNote: r.resolved_note || '',
    replies:      Array.isArray(r.replies) ? r.replies : [],
  }));
};

export const dbAddDayBookNote = async (shopId, note) => {
  if (!sb) return { error: 'No Supabase client' };
  const payload = {
    shop_id:     shopId,
    author:      note.author || '',
    author_role: note.authorRole || 'staff',
    text:        note.text || '',
    urgent:      !!note.urgent,
    status:      'open',
    replies:     [],
  };
  const { data, error } = await sb.from('daybook_notes').insert(payload).select('id').single();
  if (error) { console.error('❌ Add day book note error:', error); return { error: error.message }; }
  return { error: null, id: data?.id };
};

// Flexible partial update — covers resolving/reopening, appending a reply,
// or toggling urgent, all through one function rather than one per action.
export const dbUpdateDayBookNote = async (id, shopId, patch) => {
  if (!sb) return { error: 'No Supabase client' };
  const payload = {};
  if (patch.status !== undefined)       payload.status = patch.status;
  if (patch.resolvedAt !== undefined)   payload.resolved_at = patch.resolvedAt;
  if (patch.resolvedBy !== undefined)   payload.resolved_by = patch.resolvedBy;
  if (patch.resolvedNote !== undefined) payload.resolved_note = patch.resolvedNote;
  if (patch.replies !== undefined)      payload.replies = patch.replies;
  if (patch.urgent !== undefined)       payload.urgent = !!patch.urgent;
  if (patch.text !== undefined)         payload.text = patch.text;
  const { error } = await sb.from('daybook_notes').update(payload).eq('id', id).eq('shop_id', shopId);
  if (error) { console.error('❌ Update day book note error:', error); return { error: error.message }; }
  return { error: null };
};

export const dbDeleteDayBookNote = async (id, shopId) => {
  if (!sb) return;
  const { error } = await sb.from('daybook_notes').delete()
    .eq('id', id).eq('shop_id', shopId);
  if (error) console.error('Delete day book note error:', error);
  else console.log('✅ Day book note deleted:', id);
};

/* ── Day Book Quick Templates — admin-managed, stored separately from the
   notes themselves so adding/deleting one never touches existing notes. ── */
export const dbLoadDayBookTemplates = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('daybook_templates').select('*')
    .eq('shop_id', shopId)
    .order('created_at', { ascending: true });
  if (error) { console.error('Load day book templates error:', error); return []; }
  return (data || []).map(r => ({
    id:     r.id,
    icon:   r.icon || '📝',
    label:  r.label || 'Template',
    urgent: !!r.urgent,
    fields: Array.isArray(r.fields) ? r.fields : [],
  }));
};

export const dbAddDayBookTemplate = async (shopId, tpl) => {
  if (!sb) return { error: 'No Supabase client' };
  const payload = {
    shop_id: shopId,
    icon:    tpl.icon || '📝',
    label:   tpl.label || 'Template',
    urgent:  !!tpl.urgent,
    fields:  Array.isArray(tpl.fields) ? tpl.fields : [],
  };
  const { data, error } = await sb.from('daybook_templates').insert(payload).select('id').single();
  if (error) { console.error('❌ Add day book template error:', error); return { error: error.message }; }
  return { error: null, id: data?.id };
};

export const dbDeleteDayBookTemplate = async (id, shopId) => {
  if (!sb) return;
  const { error } = await sb.from('daybook_templates').delete()
    .eq('id', id).eq('shop_id', shopId);
  if (error) console.error('Delete day book template error:', error);
  else console.log('✅ Day book template deleted:', id);
};

/* ═══════════════════════════════════════════════════════════
   MEMOS  (ROS India only — admin-issued PDF memos to staff:
   target changes, business-pattern updates, announcements, etc.)
   Each memo is one row with one attached PDF (stored via the same
   dbUploadDoc/dbDeleteDoc storage helpers already used for purchase/
   logistics documents, bucket 'memo-docs'), plus a `viewed_by` list
   recording who has actually opened it, so admin can see it's landed.
   ═══════════════════════════════════════════════════════════ */
export const dbLoadMemos = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('memos').select('*')
    .eq('shop_id', shopId)
    .order('created_at', { ascending: false });
  if (error) { console.error('Load memos error:', error); return []; }
  return (data || []).map(r => ({
    id:        r.id,
    title:     r.title || '',
    note:      r.note || '',
    fileUrl:   r.file_url || '',
    filePath:  r.file_path || '',
    fileName:  r.file_name || '',
    postedBy:  r.posted_by || '',
    createdAt: r.created_at || '',
    viewedBy:  Array.isArray(r.viewed_by) ? r.viewed_by : [],
  }));
};

export const dbAddMemo = async (shopId, memo) => {
  if (!sb) return { error: 'No Supabase client' };
  const payload = {
    shop_id:   shopId,
    title:     memo.title || '',
    note:      memo.note || '',
    file_url:  memo.fileUrl || '',
    file_path: memo.filePath || '',
    file_name: memo.fileName || '',
    posted_by: memo.postedBy || '',
    // The admin who posts a memo already knows what's in it, so they start
    // out counted as having "seen" it — otherwise they'd see their own
    // just-posted memo showing up as unread on their own sidebar.
    viewed_by: memo.viewedBy || [],
  };
  const { data, error } = await sb.from('memos').insert(payload).select('id').single();
  if (error) { console.error('❌ Add memo error:', error); return { error: error.message }; }
  return { error: null, id: data?.id };
};

// Flexible partial update — covers attaching the uploaded file after the
// row is first created, and appending to viewed_by when someone opens it.
export const dbUpdateMemo = async (id, shopId, patch) => {
  if (!sb) return { error: 'No Supabase client' };
  const payload = {};
  if (patch.title !== undefined)    payload.title = patch.title;
  if (patch.note !== undefined)     payload.note = patch.note;
  if (patch.fileUrl !== undefined)  payload.file_url = patch.fileUrl;
  if (patch.filePath !== undefined) payload.file_path = patch.filePath;
  if (patch.fileName !== undefined) payload.file_name = patch.fileName;
  if (patch.viewedBy !== undefined) payload.viewed_by = patch.viewedBy;
  const { error } = await sb.from('memos').update(payload).eq('id', id).eq('shop_id', shopId);
  if (error) { console.error('❌ Update memo error:', error); return { error: error.message }; }
  return { error: null };
};

export const dbDeleteMemo = async (id, shopId) => {
  if (!sb) return;
  const { error } = await sb.from('memos').delete()
    .eq('id', id).eq('shop_id', shopId);
  if (error) console.error('Delete memo error:', error);
  else console.log('✅ Memo deleted:', id);
};

/* ── Weekly Routine (ROS India only) — one row per shop per week, keyed by
   that week's Saturday date. Holds the full stock count, the documentation
   checklist, and who/when completed it. "Work assigned" is NOT stored here
   — it's read live from rosie_tasks by the component, so it's never stale. */
export const dbLoadWeeklyRoutine = async (shopId, weekEnding) => {
  if (!sb) return null;
  const { data, error } = await sb.from('weekly_routines').select('*')
    .eq('shop_id', shopId).eq('week_ending', weekEnding).maybeSingle();
  if (error) { console.error('Load weekly routine error:', error); return null; }
  if (!data) return null;
  return {
    id: data.id,
    shopId: data.shop_id,
    weekEnding: data.week_ending,
    stockItems: Array.isArray(data.stock_items) ? data.stock_items : [],
    docChecks: Array.isArray(data.doc_checks) ? data.doc_checks : [],
    // Staff-entered figures for "expecting / awaiting refund / awaiting
    // exchange", each snapshotted alongside the live system count at the
    // moment staff verified it — see returns_check column.
    returnsCheck: (data.returns_check && typeof data.returns_check === 'object') ? data.returns_check : {},
    // Physical verification of returned-stock items still sitting "In
    // Office" (see the Returned Stock tab on the Stock page) — one entry
    // per return, snapshotting the item/customer at persist time so past
    // weeks still read correctly even after the item's real stockStatus
    // has since moved on (resold, handed over, etc).
    returnedStockItems: Array.isArray(data.returned_stock_items) ? data.returned_stock_items : [],
    // Extra returned-stock items staff physically found but that aren't
    // linked to any specific return record — free-form item name + count,
    // alongside (not replacing) the per-return checklist above.
    returnedStockManual: Array.isArray(data.returned_stock_manual) ? data.returned_stock_manual : [],
    status: data.status || 'in_progress',
    completedBy: data.completed_by || '',
    completedAt: data.completed_at || null,
    createdAt: data.created_at,
  };
};

export const dbSaveWeeklyRoutine = async (routine) => {
  if (!sb) return false;
  const payload = {
    id: routine.id,
    shop_id: routine.shopId,
    week_ending: routine.weekEnding,
    stock_items: routine.stockItems || [],
    doc_checks: routine.docChecks || [],
    returns_check: routine.returnsCheck || {},
    returned_stock_items: routine.returnedStockItems || [],
    returned_stock_manual: routine.returnedStockManual || [],
    status: routine.status || 'in_progress',
    completed_by: routine.completedBy || '',
    completed_at: routine.completedAt || null,
  };
  const { error } = await sb.from('weekly_routines').upsert(payload, { onConflict: 'id' });
  if (error) { console.error('Save weekly routine error:', error); return false; }
  return true;
};

// Lightweight list for the "past weeks" history picker — every week ever
// saved for this shop stays in the table (nothing is ever deleted by the
// weekly reset), this just surfaces it so it's actually reachable.
export const dbListWeeklyRoutines = async (shopId) => {
  if (!sb) return [];
  const { data, error } = await sb.from('weekly_routines').select('id,week_ending,status,completed_by,completed_at')
    .eq('shop_id', shopId).order('week_ending', { ascending: false });
  if (error) { console.error('List weekly routines error:', error); return []; }
  return (data || []).map(r => ({
    id: r.id, weekEnding: r.week_ending, status: r.status || 'in_progress',
    completedBy: r.completed_by || '', completedAt: r.completed_at || null,
  }));
};

/* ── Price list changes made by an admin in ORBIT (table: price_overrides.sql). They sit on top of the price list in priceList.js.
   dbLoadPriceOverrides returns null if the table has not been created yet. net = ROS India Net price, uk = ROS Hairlines UK £ price. ── */
export const dbLoadPriceOverrides = async () => {
  if (!sb) return null;
  const { data, error } = await sb.from('price_overrides').select('*');
  if (error) { console.warn('Load price overrides error (run price_overrides.sql?):', error.message); return null; }
  return (data || []).map(r => ({
    id: r.id, net: r.net == null ? null : Number(r.net), uk: r.uk == null ? null : Number(r.uk),
    updatedBy: r.updated_by || '', updatedAt: r.updated_at || '',
  }));
};
export const dbSavePriceOverride = async ({ id, net = null, uk = null, by = '' }) => {
  if (!sb) return { error: 'No Supabase client' };
  const { error } = await sb.from('price_overrides').upsert({ id, net, uk, updated_by: by || '', updated_at: new Date().toISOString() });
  if (error) { console.error('Save price override error:', error); return { error: error.message }; }
  return { ok: true };
};
export const dbDeletePriceOverride = async (id) => {
  if (!sb) return { error: 'No Supabase client' };
  const { error } = await sb.from('price_overrides').delete().eq('id', id);
  if (error) { console.error('Delete price override error:', error); return { error: error.message }; }
  return { ok: true };
};

/* ── Despatch message wording changed by an admin in ORBIT (table: despatch_message_sections.sql).
   One row per shop + section; the text sits on top of the original wording in despatchMessage.js. Deleting a row = back to the original.
   dbLoadDespatchSections returns { sectionKey: text } (empty if none / table not created yet). ── */
export const dbLoadDespatchSections = async (shopId) => {
  if (!sb) return {};
  const { data, error } = await sb.from('despatch_message_sections').select('*').eq('shop_id', shopId);
  if (error) { console.warn('Load despatch sections error (run despatch_message_sections.sql?):', error.message); return {}; }
  const out = {};
  (data || []).forEach(r => { if (r.body && String(r.body).trim()) out[r.section_key] = r.body; });
  return out;
};
export const dbSaveDespatchSection = async (shopId, key, body, by = '') => {
  if (!sb) return { error: 'No Supabase client' };
  const { error } = await sb.from('despatch_message_sections').upsert(
    { shop_id: shopId, section_key: key, body, updated_by: by || '', updated_at: new Date().toISOString() },
    { onConflict: 'shop_id,section_key' });
  if (error) { console.error('Save despatch section error:', error); return { error: error.message }; }
  return { ok: true };
};
export const dbResetDespatchSection = async (shopId, key) => {
  if (!sb) return { error: 'No Supabase client' };
  const { error } = await sb.from('despatch_message_sections').delete().eq('shop_id', shopId).eq('section_key', key);
  if (error) { console.error('Reset despatch section error:', error); return { error: error.message }; }
  return { ok: true };
};

/* ── Returned stock that an admin could not find in a physical check, and staff must explain (table: return_stock_requests.sql).
   dbLoadReturnStockRequests returns null if the table has not been created yet. ── */
const retReqRow = (r) => ({
  id: r.id, returnId: r.return_id, itemName: r.item_name || '', customer: r.customer || '', status: r.status || 'PENDING',
  askedBy: r.asked_by || '', askedAt: r.asked_at || '', outcome: r.outcome || '', who: r.who || '', happenedOn: r.happened_on || '',
  explanation: r.explanation || '', explainedBy: r.explained_by || '', explainedAt: r.explained_at || '',
});
export const dbLoadReturnStockRequests = async (shopId) => {
  if (!sb) return null;
  const { data, error } = await sb.from('return_stock_requests').select('*').eq('shop_id', shopId).order('asked_at', { ascending: false }).limit(1000);
  if (error) { console.warn('Load return stock requests error (run return_stock_requests.sql?):', error.message); return null; }
  return (data || []).map(retReqRow);
};
export const dbAddReturnStockRequests = async (shopId, list = [], by = '') => {
  if (!sb) return { error: 'No Supabase client' };
  if (!list.length) return { ok: true };
  const stamp = Date.now().toString().slice(-8);
  const rows = list.map((x, i) => ({ id: `RSR-${stamp}-${i}-${Math.floor(Math.random() * 1000)}`, shop_id: shopId, return_id: x.returnId, item_name: x.itemName || '', customer: x.customer || '', status: 'PENDING', asked_by: by || '' }));
  const { error } = await sb.from('return_stock_requests').insert(rows);
  if (error) { console.error('Add return stock requests error:', error); return { error: error.message + ' (run return_stock_requests.sql in Supabase once)' }; }
  return { ok: true };
};
export const dbCancelReturnStockRequest = async (id) => {
  if (!sb) return { error: 'No Supabase client' };
  const { error } = await sb.from('return_stock_requests').update({ status: 'CANCELLED', closed_at: new Date().toISOString() }).eq('id', id);
  if (error) { console.error('Cancel return stock request error:', error); return { error: error.message }; }
  return { ok: true };
};
export const dbExplainReturnStockRequest = async (id, { outcome = '', who = '', happenedOn = '', explanation = '', by = '' } = {}) => {
  if (!sb) return { error: 'No Supabase client' };
  const now = new Date().toISOString();
  const { error } = await sb.from('return_stock_requests').update({ status: 'EXPLAINED', outcome, who, happened_on: happenedOn, explanation, explained_by: by, explained_at: now, closed_at: now }).eq('id', id);
  if (error) { console.error('Explain return stock request error:', error); return { error: error.message }; }
  return { ok: true };
};

/* "Verified in stock" — someone physically saw these returned items in the office on a date (returns.stock_verified_at / _by — run
   returns_stock_verified.sql once). Kept out of dbSaveReturn so it can never block a normal return save. */
export const dbVerifyReturnsStock = async (ids = [], date = '', by = '') => {
  if (!sb) return { error: 'No Supabase client' };
  if (!ids.length) return { ok: true };
  const { error } = await sb.from('returns').update({ stock_verified_at: date, stock_verified_by: by || '' }).in('id', ids);
  if (error) { console.error('Verify returns stock error:', error); return { error: error.message + ' (run returns_stock_verified.sql in Supabase once)' }; }
  return { ok: true };
};
