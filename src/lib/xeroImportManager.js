// Central client-side coordinator for the resource-specific Xero import functions.
// Each resource keeps its own server-side mapping; this module owns sequencing,
// batch continuation, progress reporting and failure boundaries.

export const XERO_IMPORT_TYPES = [
  { key: "ACCREC", label: "Sales invoices", fn: "xero-sync-sales-invoices", event: "sales_invoice_sync" },
  { key: "ACCPAY", label: "Supplier bills", fn: "xero-sync-supplier-bills", event: "supplier_bill_sync" },
  { key: "PURCHASEORDER", label: "Purchase orders", fn: "xero-sync-purchase-orders", event: "purchase_order_sync" },
  { key: "ACCRECCREDIT", label: "Sales credit notes", fn: "xero-sync-sales-credit-notes", event: "sales_credit_note_sync" },
  { key: "ACCPAYCREDIT", label: "Supplier credit notes", fn: "xero-sync-supplier-credit-notes", event: "supplier_credit_note_sync" },
  { key: "MANUALJOURNAL", label: "Manual journals", fn: "xero-sync-financial-records", event: "manual_journal_sync", generic: true },
];

const MAX_BATCHES_PER_RESOURCE = 20;

export async function invokeXeroImport(supabase, type, token, options = {}) {
  const { data, error } = await supabase.functions.invoke(type.fn, {
    body: type.generic
      ? { action: "sync", documentType: type.key }
      : { action: "sync", ...(type.key === "ACCPAYCREDIT" ? { batchSize: 250 } : {}), ...(options.maxPages ? { maxPages: options.maxPages } : {}) },
    headers: { Authorization: "Bearer " + token },
  });
  if (error) throw new Error(type.label + ": " + error.message);
  if (data?.error) throw new Error(type.label + ": " + data.error);
  return data || {};
}

export async function runXeroImportSequence({ supabase, token, onProgress }) {
  const summaries = [];
  for (const type of XERO_IMPORT_TYPES) {
    let complete = false;
    let batches = 0;
    let imported = 0;
    while (!complete && batches < MAX_BATCHES_PER_RESOURCE) {
      const data = await invokeXeroImport(supabase, type, token);
      complete = data.complete === true;
      imported += Number(data.imported || 0);
      batches += 1;
      onProgress?.({
        type,
        imported,
        batches,
        complete,
        pageCount: Number(data.pageCount || 0),
        remainingEstimate: data.remainingEstimate ?? null,
      });
    }
    if (!complete) {
      throw new Error(type.label + " still has records remaining after " + MAX_BATCHES_PER_RESOURCE + " batches. Run Import all again to resume.");
    }
    summaries.push({ key: type.key, label: type.label, imported, batches });
  }
  return summaries;
}
