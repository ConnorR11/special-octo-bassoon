import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";

export default function XeroBills({ embeddedPurchaseOrdersOnly = false }) {
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [connection, setConnection] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [orders, setOrders] = useState([]);
  const [orderCount, setOrderCount] = useState(0);
  const [syncResult, setSyncResult] = useState(null);
  const [activeTab, setActiveTab] = useState("purchase_orders");
  const [activePoTab, setActivePoTab] = useState("allocate");
  const [salesInvoices, setSalesInvoices] = useState([]);
  const [salesInvoiceLines, setSalesInvoiceLines] = useState([]);
  const [invoiceSyncing, setInvoiceSyncing] = useState(false);
  const [invoiceSyncResult, setInvoiceSyncResult] = useState(null);
  const [poLines, setPoLines] = useState([]);
  const [supplierBills, setSupplierBills] = useState([]);
  const [supplierBillLines, setSupplierBillLines] = useState([]);
  const [billSyncing, setBillSyncing] = useState(false);
  const [billSyncResult, setBillSyncResult] = useState(null);
  const [productView, setProductView] = useState("purchase_orders");
  const [productSearch, setProductSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [deals, setDeals] = useState([]);
  const [nominalCodes, setNominalCodes] = useState({});
  const [nominalCategories, setNominalCategories] = useState({});
  const [expandedPo, setExpandedPo] = useState({});
  const [expandedFinancialDoc, setExpandedFinancialDoc] = useState({});
  const [savingLine, setSavingLine] = useState(null);
  const [allocationSearch, setAllocationSearch] = useState("");
  const [activeAllocationPo, setActiveAllocationPo] = useState(null);
  const [selectedAllocationDeal, setSelectedAllocationDeal] = useState(null);
  const [allocationResults, setAllocationResults] = useState([]);
  const [allocationSearching, setAllocationSearching] = useState(false);

  async function loadOrders() {
    const pageSize = 1000;
    const { count, error: countError } = await supabase.from("xero_documents")
      .select("*", { count: "exact", head: true })
      .eq("document_type", "PURCHASEORDER")
      .neq("status", "DELETED");
    if (countError) throw countError;

    const allOrders = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error: queryError } = await supabase
        .from("xero_documents")
        .select("id,xero_document_id,document_number,reference,status,contact_id,contact_name,document_date,delivery_date,currency_code,sub_total,total_tax,total,has_attachments")
        .eq("document_type", "PURCHASEORDER")
        .neq("status", "DELETED")
        .order("document_date", { ascending: false })
        .range(from, from + pageSize - 1);
      if (queryError) throw queryError;
      allOrders.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    setOrders(allOrders);
    setOrderCount(count || allOrders.length);

    const allLines = [];
    const poIds = allOrders.map(row => row.id);
    for (let i = 0; i < poIds.length; i += 100) {
      const idBatch = poIds.slice(i, i + 100);
      for (let from = 0; ; from += pageSize) {
        const { data: lines, error: linesError } = await supabase
          .from("xero_document_lines")
          .select("id,document_id,deal_id,description,item_code,quantity,unit_amount,line_amount,stock_allocated_at,stock_allocated_by")
          .in("document_id", idBatch)
          .range(from, from + pageSize - 1);
        if (linesError) throw linesError;
        allLines.push(...(lines || []));
        if (!lines || lines.length < pageSize) break;
      }
    }
    setPoLines(allLines);

    if (embeddedPurchaseOrdersOnly) {
      setSupplierBillLines([]);
      setSalesInvoices([]);
      setSalesInvoiceLines([]);
      // Only Product-category supplier bill/credit-note lines allocated to deals
      // should contribute to PO invoice reporting. Fitter, sales and other categories are excluded.
      const {data:productNominals,error:nominalError}=await supabase.from("xero_nominal_codes")
        .select("code").eq("category","Product");
      if(nominalError) throw nominalError;
      const productCodes=(productNominals||[]).map(row=>String(row.code));
      const allocatedDealIds=[...new Set(allLines.map(line=>line.deal_id).filter(Boolean))];
      const relevantBillLines=[];
      for(let i=0;i<allocatedDealIds.length;i+=100){
        const {data:lines,error:linesError}=await supabase.from("xero_document_lines")
          .select("id,document_id,deal_id,description,item_code,line_amount,account_code")
          .in("deal_id",allocatedDealIds.slice(i,i+100))
          .in("account_code",productCodes);
        if(linesError) throw linesError;
        relevantBillLines.push(...(lines||[]));
      }
      const relevantBillIds=[...new Set(relevantBillLines.map(line=>line.document_id).filter(Boolean))];
      const relevantBills=[];
      for(let i=0;i<relevantBillIds.length;i+=100){
        const {data:bills,error:billsError}=await supabase.from("xero_documents")
          .select("id,document_type,document_number,reference,status,contact_id,contact_name,document_date,due_date,currency_code,sub_total,total_tax,total")
          .in("id",relevantBillIds.slice(i,i+100))
          .in("document_type",["ACCPAY","ACCPAYCREDIT"]);
        if(billsError) throw billsError;
        relevantBills.push(...(bills||[]));
      }
      const relevantBillDocIds=new Set(relevantBills.map(bill=>bill.id));
      setSupplierBills(relevantBills);
      setSupplierBillLines(relevantBillLines.filter(line=>relevantBillDocIds.has(line.document_id)));
    } else {
      const allBills = [];
      for (let from = 0; ; from += pageSize) {
        const { data: bills, error: billsError } = await supabase.from("xero_documents")
          .select("id,document_number,reference,status,contact_id,contact_name,document_date,due_date,currency_code,sub_total,total_tax,total")
          .eq("document_type", "ACCPAY")
          .order("document_date", { ascending: false })
          .range(from, from + pageSize - 1);
        if (billsError) throw billsError;
        allBills.push(...(bills || []));
        if (!bills || bills.length < pageSize) break;
      }
      setSupplierBills(allBills);

      const allBillLines = [];
      const billIds = allBills.map(row => row.id);
      for (let i = 0; i < billIds.length; i += 100) {
        const idBatch = billIds.slice(i, i + 100);
        for (let from = 0; ; from += pageSize) {
          const { data: lines, error: linesError } = await supabase
            .from("xero_document_lines")
            .select("id,document_id,deal_id,description,item_code,quantity,unit_amount,line_amount,tax_amount,account_code")
            .in("document_id", idBatch)
            .range(from, from + pageSize - 1);
          if (linesError) throw linesError;
          allBillLines.push(...(lines || []));
          if (!lines || lines.length < pageSize) break;
        }
      }
      setSupplierBillLines(allBillLines);

      const allInvoices = [];
      for (let from = 0; ; from += pageSize) {
        const { data: invoices, error: invoicesError } = await supabase.from("xero_documents")
          .select("id,document_number,reference,status,contact_id,contact_name,document_date,due_date,currency_code,sub_total,total_tax,total")
          .eq("document_type", "ACCREC")
          .neq("status", "DELETED")
          .order("document_date", { ascending: false })
          .range(from, from + pageSize - 1);
        if (invoicesError) throw invoicesError;
        allInvoices.push(...(invoices || []));
        if (!invoices || invoices.length < pageSize) break;
      }
      setSalesInvoices(allInvoices);

      const allInvoiceLines = [];
      const invoiceIds = allInvoices.map(row => row.id);
      for (let i = 0; i < invoiceIds.length; i += 100) {
        const idBatch = invoiceIds.slice(i, i + 100);
        for (let from = 0; ; from += pageSize) {
          const { data: lines, error: linesError } = await supabase
            .from("xero_document_lines")
            .select("id,document_id,deal_id,description,item_code,quantity,unit_amount,line_amount,tax_amount")
            .in("document_id", idBatch)
            .range(from, from + pageSize - 1);
          if (linesError) throw linesError;
          allInvoiceLines.push(...(lines || []));
          if (!lines || lines.length < pageSize) break;
        }
      }
      setSalesInvoiceLines(allInvoiceLines);
    }

    const allDeals = [];
    for (let from = 0; ; from += pageSize) {
      const { data: dealRows, error: dealsError } = await supabase.from("deals")
        .select("id,contract_number,customer_name,postcode,net_value")
        .order("sale_date", { ascending: false })
        .range(from, from + pageSize - 1);
      if (dealsError) throw dealsError;
      allDeals.push(...(dealRows || []));
      if (!dealRows || dealRows.length < pageSize) break;
    }
    setDeals(allDeals);
    if (!embeddedPurchaseOrdersOnly) {
      const { data: nominalRows, error: nominalError } = await supabase.from("xero_nominal_codes").select("code,name,category");
      if (nominalError) throw nominalError;
      setNominalCodes(Object.fromEntries((nominalRows || []).map(row => [String(row.code), row.name])));
      setNominalCategories(Object.fromEntries((nominalRows || []).filter(row => row.category && String(row.category).trim()).map(row => [String(row.code), row.category])));
    }
  }

  async function loadStatus() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams(window.location.search);
    if (params.get("xero_connected") === "1") {
      setNotice("Xero has authorised the connection successfully.");
      window.history.replaceState({}, "", "/xero");
    } else if (params.get("xero_error")) {
      setError(params.get("xero_error"));
      window.history.replaceState({}, "", "/xero");
    }
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("xero-oauth", { body: { action: "status" } });
      if (invokeError) throw invokeError;
      setConnection(data || { connected: false });
      if (data?.connected) await loadOrders();
    } catch (e) {
      setError(e?.message || "Unable to check the Xero connection.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadStatus(); }, []);

  async function connectXero() {
    setConnecting(true);
    setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("xero-oauth", { body: { action: "start" } });
      if (invokeError) throw invokeError;
      if (!data?.authorizationUrl) throw new Error(data?.error || "Xero did not return an authorisation link.");
      window.location.assign(data.authorizationUrl);
    } catch (e) {
      setError(e?.message || "Unable to start the Xero connection.");
      setConnecting(false);
    }
  }

  async function syncSupplierBills() {
    setBillSyncing(true);
    setError("");
    setNotice("");
    setBillSyncResult(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("xero-sync-supplier-bills", { body: { action: "sync" } });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setBillSyncResult(data);
      setNotice(data.complete
        ? "Supplier bills and invoice lines have been imported successfully."
        : data.message || "Supplier bill batch imported. Click again for the next 100.");
      await loadOrders();
    } catch (e) {
      setError(e?.message || "Unable to import supplier bills.");
    } finally {
      setBillSyncing(false);
    }
  }

  async function syncSalesInvoices() {
    setInvoiceSyncing(true);
    setError("");
    setNotice("");
    setInvoiceSyncResult(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("xero-sync-sales-invoices", { body: { action: "sync" } });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setInvoiceSyncResult(data);
      setNotice(data.complete ? "Sales invoices have been imported successfully." : data.message || "Invoice batch imported. Click again for the next 100.");
      await loadOrders();
    } catch (e) {
      setError(e?.message || "Unable to import sales invoices.");
    } finally {
      setInvoiceSyncing(false);
    }
  }

  async function syncPurchaseOrders() {
    setSyncing(true);
    setError("");
    setNotice("");
    setSyncResult(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("xero-sync-purchase-orders", { body: { action: "sync" } });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setSyncResult(data);
      setNotice(data.complete
        ? "All purchase orders have been imported successfully."
        : data.message || "Batch imported. Click again for the next 100 purchase orders.");
      await loadOrders();
    } catch (e) {
      setError(e?.message || "Unable to import purchase orders.");
    } finally {
      setSyncing(false);
    }
  }


  const linkedPoIds = new Set(poLines.filter(line => line.deal_id).map(line => line.document_id));
  const unlinkedOrders = orders.filter(po => !linkedPoIds.has(po.id));
  const cents = value => Math.round(Number(value || 0) * 100);
  const findInvoices = (po, dealId = null) => {
    if (dealId) {
      const allocatedBillIds = new Set(supplierBillLines
        .filter(line => line.deal_id === dealId)
        .map(line => line.document_id));
      return supplierBills.filter(bill => allocatedBillIds.has(bill.id));
    }
    return supplierBills.filter(bill => {
      if (!po.contact_id || bill.contact_id !== po.contact_id) return false;
      const ref = String(bill.reference || "").toLowerCase();
      return (po.document_number && ref.includes(String(po.document_number).toLowerCase())) ||
        (po.reference && ref.includes(String(po.reference).toLowerCase()));
    });
  };
  const findInvoice = po => findInvoices(po)[0] || null;
  const invoiceOrders = orders.map(po => ({...po, matchedInvoice: findInvoice(po)})).filter(po => po.matchedInvoice);
  const matchedOrders = invoiceOrders.filter(po => cents(po.total) === cents(po.matchedInvoice.total));
  const mismatchedOrders = invoiceOrders.filter(po => cents(po.total) !== cents(po.matchedInvoice.total));
  const allocatedPoIds = new Set(poLines.filter(line => line.deal_id).map(line => line.document_id));
  const stockAllocatedPoIds = new Set(poLines.filter(line => line.stock_allocated_at).map(line => line.document_id));
  const eligiblePoIdsForStock = new Set(orders.filter(po => !["DRAFT","DELETED"].includes(String(po.status || "").trim().toUpperCase())).map(po => po.id));

  const visibleOrders = orders.filter(po => !allocatedPoIds.has(po.id) && !stockAllocatedPoIds.has(po.id) && !["DRAFT","DELETED"].includes(String(po.status || "").trim().toUpperCase()));
  // Deal-to-PO reporting uses only the explicit deal_id stored on PO lines.
  const stockAllocatedOrders = [...new Map(poLines.filter(line => line.stock_allocated_at && eligiblePoIdsForStock.has(line.document_id)).map(line => [line.document_id, orders.find(po => po.id === line.document_id)])).values()].filter(Boolean).map(po => {
    const lines = poLines.filter(line => line.document_id === po.id && line.stock_allocated_at);
    return { ...po, stockLineCount: lines.length, stockAllocatedValue: lines.reduce((sum, line) => sum + Number(line.line_amount || 0), 0) };
  }).sort((a,b) => String(b.document_date || "").localeCompare(String(a.document_date || "")));
  const stockAllocatedTotal = stockAllocatedOrders.reduce((sum, po) => sum + po.stockAllocatedValue, 0);
  const dealAllocatedOrders = [...new Map(poLines.filter(line => (line.deal_id || line.stock_allocated_at) && eligiblePoIdsForStock.has(line.document_id)).map(line => [line.document_id, orders.find(po => po.id === line.document_id)])).values()].filter(Boolean).map(po => {
    const lines = poLines.filter(line => line.document_id === po.id && (line.deal_id || line.stock_allocated_at));
    const dealIds = [...new Set(lines.map(line => line.deal_id).filter(Boolean))];
    return { ...po, allocatedLines: lines, allocatedDeals: dealIds.map(id => deals.find(deal => deal.id === id)).filter(Boolean), allocatedValue: lines.reduce((sum, line) => sum + Number(line.line_amount || 0), 0) };
  }).sort((a,b) => String(b.document_number || "").localeCompare(String(a.document_number || ""), "en-GB", {numeric:true, sensitivity:"base"}));
  const dealAllocatedTotal = dealAllocatedOrders.reduce((sum, po) => sum + po.allocatedValue, 0);

  const eligibleOrders = orders.filter(po => String(po.status || "").trim().toUpperCase() !== "DELETED");
  const eligiblePoById = new Map(eligibleOrders.map(po => [po.id, po]));
  const dealTotals = new Map();
  // Guard against the same Xero line being returned more than once across
  // paginated/batched loads. A line's primary key is its unique identity.
  const countedLineIds = new Set();
  poLines.forEach(line => {
    if (!line.id || countedLineIds.has(line.id)) return;
    countedLineIds.add(line.id);
    if (!eligiblePoById.has(line.document_id)) return;
    const dealId = line.deal_id;
    if (!dealId) return;
    const total = dealTotals.get(dealId) || { poIds: new Set(), poCost: 0, poLineCosts: new Map() };
    total.poIds.add(line.document_id);
    const lineAmount = Number(line.line_amount || 0);
    total.poCost += lineAmount;
    total.poLineCosts.set(line.document_id, (total.poLineCosts.get(line.document_id) || 0) + lineAmount);
    dealTotals.set(dealId, total);
  });
  const dealCostRows = deals.map(deal => {
    const total = dealTotals.get(deal.id) || { poIds: new Set(), poCost: 0, poLineCosts: new Map() };
    const netValue = Number(deal.net_value || 0);
    const purchaseOrders = [...total.poIds].map(poId => {
      const po = eligiblePoById.get(poId);
      if (!po) return null;
      const invoices = findInvoices(po, deal.id);
      return { ...po, lineCost: total.poLineCosts.get(poId) || 0, supplierInvoices: invoices };
    }).filter(Boolean).sort((a,b) => String(b.document_date || "").localeCompare(String(a.document_date || "")));
    const invoiceMap = new Map();
    purchaseOrders.forEach(po => po.supplierInvoices.forEach(invoice => invoiceMap.set(invoice.id, invoice)));
    const supplierInvoices = [...invoiceMap.values()];
    const productLineTotals = new Map();
    supplierBillLines.filter(line=>line.deal_id===deal.id).forEach(line=>{
      productLineTotals.set(line.document_id,(productLineTotals.get(line.document_id)||0)+Number(line.line_amount||0));
    });
    const supplierInvoiceTotal = supplierInvoices.reduce((sum, invoice) => {
      const amount=productLineTotals.get(invoice.id)||0;
      return sum + (invoice.document_type==="ACCPAYCREDIT" ? -Math.abs(amount) : amount);
    },0);
    return { ...deal, poCount: total.poIds.size, poCost: total.poCost, poLineCosts: total.poLineCosts, purchaseOrders, supplierInvoices, productLineTotals, supplierInvoiceTotal, poCostPercent: netValue > 0 ? total.poCost / netValue * 100 : null };
  }).filter(deal => deal.poCount > 0).map(deal => ({
    ...deal,
    poInvoiceDifference: deal.poCost - deal.supplierInvoiceTotal
  })).sort((a,b) => b.poInvoiceDifference - a.poInvoiceDifference);
  // Supplier summary: count distinct linked jobs and sum each eligible PO's
  // net subtotal once (never sum line values to avoid duplicate inflation).
  const supplierTotals = new Map();
  const supplierLineSeen = new Set();
  const supplierJobsByPo = new Map();
  const supplierOrders = orders.filter(po => String(po.status || "").trim().toUpperCase() !== "DELETED");
  const supplierStatuses = [...new Set(supplierOrders.map(po => String(po.status || "UNKNOWN").trim().toUpperCase()))].sort();
  poLines.forEach(line => {
    if (!line.id || supplierLineSeen.has(line.id)) return;
    supplierLineSeen.add(line.id);
    if (!line.deal_id || !supplierOrders.some(po => po.id === line.document_id)) return;
    const jobs = supplierJobsByPo.get(line.document_id) || new Set();
    jobs.add(line.deal_id);
    supplierJobsByPo.set(line.document_id, jobs);
  });
  supplierOrders.forEach(po => {
    const supplier = String(po.contact_name || "Unknown supplier").trim() || "Unknown supplier";
    const row = supplierTotals.get(supplier) || { jobs: new Set(), poValue: 0, matchedPoValue: 0, statusCounts: {} };
    const netPoValue = po.sub_total != null ? Number(po.sub_total) : Math.max(0, Number(po.total || 0) - Number(po.total_tax || 0));
    row.poValue += netPoValue;
    const linkedJobs = supplierJobsByPo.get(po.id) || new Set();
    if (linkedJobs.size > 0) row.matchedPoValue += netPoValue;
    const status = String(po.status || "UNKNOWN").trim().toUpperCase();
    row.statusCounts[status] = (row.statusCounts[status] || 0) + 1;
    linkedJobs.forEach(dealId => row.jobs.add(dealId));
    supplierTotals.set(supplier, row);
  });
  const supplierSummary = [...supplierTotals.entries()].map(([supplier, row]) => ({
    supplier, jobs: row.jobs.size, statusCounts: row.statusCounts, poValue: row.poValue, matchedPoValue: row.matchedPoValue,
    valuePerMatchedJob: row.jobs.size > 0 ? row.matchedPoValue / row.jobs.size : null
  })).sort((a,b) => b.poValue - a.poValue);
  const unallocatedFinancialLines = [
    ...salesInvoiceLines.map(line => ({...line, sourceType:"Sales invoice", doc:salesInvoices.find(doc=>doc.id===line.document_id)})),
    ...supplierBillLines.map(line => ({...line, sourceType:"Supplier bill", doc:supplierBills.find(doc=>doc.id===line.document_id)}))
  ].filter(line => line.doc && !line.deal_id && line.account_code && nominalCategories[String(line.account_code)])
    .sort((a,b)=>String(b.doc.document_date||"").localeCompare(String(a.doc.document_date||"")));
  const productSourceLines = productView === "purchase_orders" ? poLines : supplierBillLines;
  const productSourceDocs = productView === "purchase_orders" ? orders : supplierBills;
  const productDocMap = new Map(productSourceDocs.map(doc => [doc.id, doc]));
  const productGroups = new Map();
  const productLineIds = new Set();
  productSourceLines.forEach(line => {
    if (!line.id || productLineIds.has(line.id)) return;
    productLineIds.add(line.id);
    const doc = productDocMap.get(line.document_id);
    if (!doc) return;
    const supplier = String(doc.contact_name || "Unknown supplier").trim() || "Unknown supplier";
    const itemCode = String(line.item_code || "").trim();
    const description = String(line.description || "").trim() || "Unspecified product";
    const productKey = itemCode ? "code:" + itemCode.toLowerCase() : "description:" + description.toLowerCase().replace(/\\s+/g, " ");
    const key = supplier.toLowerCase() + "|" + productKey;
    const row = productGroups.get(key) || { supplier, product: description, itemCode, timesOrdered: 0, quantity: 0, totalCost: 0, currency: doc.currency_code || "GBP" };
    row.timesOrdered += 1;
    row.quantity += Number(line.quantity || 0);
    row.totalCost += Number(line.line_amount || 0);
    if (!row.itemCode && itemCode) row.itemCode = itemCode;
    if (description.length > row.product.length) row.product = description;
    productGroups.set(key, row);
  });
  const productRows = [...productGroups.values()]
    .filter(row => (supplierFilter === "all" || row.supplier === supplierFilter) &&
      (row.product.toLowerCase().includes(productSearch.toLowerCase()) || row.itemCode.toLowerCase().includes(productSearch.toLowerCase())))
    .sort((a,b) => a.supplier.localeCompare(b.supplier) || b.totalCost - a.totalCost);
  const productSuppliers = [...new Set([...productGroups.values()].map(row => row.supplier))].sort();
  const overallProducts = new Map();
  productRows.forEach(row => {
    const key = row.itemCode ? "code:" + row.itemCode.toLowerCase() : "description:" + row.product.toLowerCase().replace(/\\s+/g, " ");
    const total = overallProducts.get(key) || { product: row.product, itemCode: row.itemCode, timesOrdered: 0, quantity: 0, totalCost: 0, suppliers: new Set() };
    total.timesOrdered += row.timesOrdered;
    total.quantity += row.quantity;
    total.totalCost += row.totalCost;
    total.suppliers.add(row.supplier);
    overallProducts.set(key, total);
  });
  const overallProductRows = [...overallProducts.values()].sort((a,b) => b.totalCost - a.totalCost);

  async function searchAllocationDeals(value, poId) {
    setActiveAllocationPo(poId);
    setAllocationSearch(value);
    setSelectedAllocationDeal(null);
    const term = value.trim().replace(/[(),]/g, " ");
    if (term.length < 2) {
      setAllocationResults([]);
      return;
    }
    setAllocationSearching(true);
    try {
      const pattern = `%${term}%`;
      const { data, error: searchError } = await supabase.from("deals")
        .select("id,contract_number,customer_name,postcode")
        .or(`customer_name.ilike.${pattern},contract_number.ilike.${pattern},postcode.ilike.${pattern}`)
        .order("sale_date", { ascending: false, nullsFirst: false })
        .limit(20);
      if (searchError) throw searchError;
      setAllocationResults(data || []);
    } catch (e) {
      setAllocationResults([]);
      setError(e?.message || "Unable to search deals.");
    } finally {
      setAllocationSearching(false);
    }
  }

  async function allocateWholePo(poId, dealId) {
    const lines = poLines.filter(line => line.document_id === poId);
    if (!lines.length) {
      setError("This purchase order has no imported lines available in the CRM. Refresh the page or re-import the PO lines.");
      return;
    }
    setSavingLine("po:" + poId);
    setError("");
    try {
      const { error: updateError } = await supabase
        .from("xero_document_lines")
        .update({ deal_id: dealId || null, stock_allocated_at: null, stock_allocated_by: null })
        .eq("document_id", poId);
      if (updateError) throw updateError;
      await loadOrders();
      setNotice("All " + lines.length + " lines on this purchase order have been allocated to the selected deal. Any previous Stock allocations were cleared.");
    } catch (e) {
      setError(e?.message || "Unable to allocate this purchase order.");
    } finally {
      setSavingLine(null);
    }
  }


  async function unallocateWholePo(poId) {
    const lines = poLines.filter(line => line.document_id === poId && (line.deal_id || line.stock_allocated_at));
    if (!lines.length) return;
    setSavingLine("unallocate:" + poId);
    setError("");
    setNotice("");
    try {
      const { error: updateError } = await supabase.from("xero_document_lines")
        .update({ deal_id: null, stock_allocated_at: null, stock_allocated_by: null })
        .eq("document_id", poId);
      if (updateError) throw updateError;
      await loadOrders();
      setNotice("Removed deal and stock allocations from the PO and all " + lines.length + " allocated lines. The PO and line data were preserved.");
    } catch (e) {
      setError(e?.message || "Unable to remove the purchase order allocations.");
    } finally {
      setSavingLine(null);
    }
  }

  async function allocateWholePoToStock(poId) {
    const lines=poLines.filter(line=>line.document_id===poId);
    if(!lines.length){setError("This purchase order has no imported lines to allocate.");return;}
    setSavingLine("po:"+poId);setError("");
    try {
      const {data:{user}}=await supabase.auth.getUser();
      const {error:updateError}=await supabase.from("xero_document_lines")
        .update({deal_id:null,stock_allocated_at:new Date().toISOString(),stock_allocated_by:user?.id||null})
        .eq("document_id",poId);
      if(updateError) throw updateError;
      await loadOrders();
      setNotice("All "+lines.length+" lines on this purchase order have been allocated to Stock.");
    } catch(e){setError(e?.message||"Unable to allocate this PO to Stock.");}
    finally{setSavingLine(null);}
  }

  async function allocateLineToStock(lineId) {
    setSavingLine(lineId);setError("");
    try {
      const {data:{user}}=await supabase.auth.getUser();
      const {error:updateError}=await supabase.from("xero_document_lines")
        .update({deal_id:null,stock_allocated_at:new Date().toISOString(),stock_allocated_by:user?.id||null})
        .eq("id",lineId);
      if(updateError) throw updateError;
      await loadOrders();
      setNotice("PO line allocated to Stock.");
    } catch(e){setError(e?.message||"Unable to allocate this PO line to Stock.");}
    finally{setSavingLine(null);}
  }

  async function allocateLine(lineId, dealId) {
    setSavingLine(lineId); setError("");
    try {
      const { error: updateError } = await supabase.from("xero_document_lines").update({ deal_id: dealId || null, stock_allocated_at: null, stock_allocated_by: null }).eq("id", lineId);
      if (updateError) throw updateError;
      await loadOrders();
      setNotice("PO line allocation saved.");
    } catch (e) { setError(e?.message || "Unable to allocate this PO line."); }
    finally { setSavingLine(null); }
  }
  const money = (value, currency) => new Intl.NumberFormat("en-GB", { style: "currency", currency: currency || "GBP" }).format(Number(value || 0));
  const poNetAmount = po => po.sub_total != null ? Number(po.sub_total) : Math.max(0, Number(po.total || 0) - Number(po.total_tax || 0));

  const dealCostTotals = dealCostRows.reduce((totals, deal) => ({
    poCount: totals.poCount + deal.poCount,
    poCost: totals.poCost + deal.poCost,
    invoiceCount: totals.invoiceCount + deal.supplierInvoices.length,
    invoiceTotal: totals.invoiceTotal + deal.supplierInvoiceTotal,
    difference: totals.difference + deal.poInvoiceDifference
  }), {poCount:0,poCost:0,invoiceCount:0,invoiceTotal:0,difference:0});
  return <section style={{maxWidth:1400}}>
    <DigitalPageHeader title={embeddedPurchaseOrdersOnly ? "Purchase Orders" : "Xero Bills"} subtitle={embeddedPurchaseOrdersOnly ? "Manage supplier purchase orders, match invoices and allocate order lines to CRM deals." : "Manage money in, money out, purchase orders and supplier product costs from Xero."} />
    {notice && <div style={{margin:"16px 0",padding:14,borderRadius:8,background:"#eaf7ef",color:"#17643a"}}>{notice}</div>}
    {error && <div role="alert" style={{margin:"16px 0",padding:14,borderRadius:8,background:"#fff0f0",color:"#a12626"}}>{error}</div>}
    {!embeddedPurchaseOrdersOnly && <div style={{marginTop:18,padding:24,border:"1px solid #e5e7eb",borderRadius:12,background:"#fff"}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,flexWrap:"wrap"}}>
        <div>
          <div style={{fontSize:17,fontWeight:700,color:"#172b3a"}}>Xero organisation</div>
          <div style={{fontSize:13,color:"#667085",marginTop:5}}>{loading ? "Checking connection…" : connection?.connected ? connection.tenantName : "No Xero organisation connected"}</div>
        </div>
        <span style={{fontSize:12,fontWeight:700,padding:"6px 10px",borderRadius:20,background:connection?.connected?"#e8f7ee":"#f2f4f7",color:connection?.connected?"#167344":"#667085"}}>{loading?"Checking":connection?.connected?"Connected":"Not connected"}</span>
      </div>
      <div style={{marginTop:20,display:"flex",gap:10,flexWrap:"wrap"}}>
        <button type="button" onClick={connectXero} disabled={loading||connecting} style={{border:0,borderRadius:8,padding:"11px 16px",background:"#13a06f",color:"#fff",fontWeight:700,cursor:"pointer",opacity:loading || connecting ? 0.65 : 1}}>{connecting?"Opening Xero…":connection?.connected?"Reconnect Xero":"Connect to Xero"}</button>
        <button type="button" onClick={loadStatus} disabled={loading} style={{border:"1px solid #d0d5dd",borderRadius:8,padding:"11px 16px",background:"#fff",color:"#344054",fontWeight:600,cursor:"pointer"}}>Refresh status</button>
      </div>
    </div>}

    {connection?.connected && <div style={{marginTop:18,padding:24,border:"1px solid #e5e7eb",borderRadius:12,background:"#fff"}}>
      {!embeddedPurchaseOrdersOnly && <div style={{display:"flex",gap:8,flexWrap:"wrap",borderBottom:"1px solid #e5e7eb"}}>
        {[
          ["purchase_orders","Purchase Orders",orders.length],
          ["deals",`Deals with POs (${dealCostRows.length} deals · ${dealCostRows.reduce((sum,deal)=>sum+deal.poCount,0)} POs)`,dealCostRows.length],
          ["products","Product Ordering",productRows.length],
        ].map(([key,label,count])=><button key={key} type="button" onClick={()=>setActiveTab(key)} style={{padding:"11px 14px",border:0,borderBottom:activeTab===key?"3px solid #13a06f":"3px solid transparent",background:"transparent",color:activeTab===key?"#13734f":"#667085",fontWeight:700,cursor:"pointer"}}>{label} ({count})</button>)}
      </div>}
      {activeTab === "invoices" && <div style={{marginTop:18}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:14}}>
          <div><div style={{fontSize:18,fontWeight:700,color:"#172b3a"}}>Sales invoices · Money in</div><div style={{fontSize:13,color:"#667085",marginTop:4}}>Invoices issued to customers and money owed to Homeshield.</div></div>
          <button type="button" onClick={syncSalesInvoices} disabled={invoiceSyncing||loading} style={{border:0,borderRadius:8,padding:"10px 14px",background:"#13a06f",color:"#fff",fontWeight:700,cursor:"pointer",opacity:invoiceSyncing?0.65:1}}>{invoiceSyncing?"Importing 100 invoices…":"Import next 100 invoices"}</button>
        </div>
        {invoiceSyncResult && <div style={{fontSize:12,color:"#667085",marginBottom:10}}>{invoiceSyncResult.complete?"Invoice import complete":"Batch imported"} · {invoiceSyncResult.imported||0} invoices · {invoiceSyncResult.lineCount||0} lines</div>}
        <div style={{overflowX:"auto",border:"1px solid #e5e7eb",borderRadius:8}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>{["Invoice number","Customer","Reference","Date","Due date","Status","Amount (ex VAT)","Total"].map(h=><th key={h} style={{padding:"10px 12px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead>
            <tbody>{salesInvoices.length?salesInvoices.map(inv=><React.Fragment key={inv.id}><tr><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2",fontWeight:650}}>{inv.document_number||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2"}}>{inv.contact_name||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2"}}>{inv.reference||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{inv.document_date||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{inv.due_date||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2"}}>{inv.status||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{money(inv.sub_total,inv.currency_code)}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}><button type="button" onClick={()=>setExpandedFinancialDoc(p=>({...p,[inv.id]:!p[inv.id]}))} style={{border:"1px solid #d0d5dd",borderRadius:6,padding:"5px 8px",background:"#fff",cursor:"pointer"}}>{expandedFinancialDoc[inv.id]?"Hide lines":`Allocate lines (${salesInvoiceLines.filter(l=>l.document_id===inv.id).length})`}</button></td></tr>{expandedFinancialDoc[inv.id]&&<tr><td colSpan="8" style={{padding:14,background:"#f8fafc"}}><FinancialLineAllocations lines={salesInvoiceLines.filter(l=>l.document_id===inv.id)} doc={inv} deals={deals} savingLine={savingLine} onAllocate={allocateLine} money={money}/></td></tr>}</React.Fragment>):<tr><td colSpan="8" style={{padding:20,textAlign:"center",color:"#667085"}}>No sales invoices imported yet. Use Import next 100 invoices to start.</td></tr>}</tbody>
          </table>
        </div>
      </div>}
      {activeTab === "bills" && <div style={{marginTop:18}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:14}}>
          <div><div style={{fontSize:18,fontWeight:700,color:"#172b3a"}}>Supplier bills · Money out</div><div style={{fontSize:13,color:"#667085",marginTop:4}}>Bills received from suppliers and money Homeshield owes.</div></div>
          <button type="button" onClick={syncSupplierBills} disabled={billSyncing||loading} style={{border:0,borderRadius:8,padding:"10px 14px",background:"#13a06f",color:"#fff",fontWeight:700,cursor:"pointer",opacity:billSyncing?0.65:1}}>{billSyncing?"Importing 100 bills…":"Import next 100 bills"}</button>
        </div>
        {billSyncResult && <div style={{fontSize:12,color:"#667085",marginBottom:10}}>{billSyncResult.complete?"Bill import complete":"Batch imported"} · {billSyncResult.imported||0} bills · {billSyncResult.lineCount||0} lines</div>}
        <div style={{overflowX:"auto",border:"1px solid #e5e7eb",borderRadius:8}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>{["Bill number","Supplier","Reference","Date","Due date","Status","Amount (ex VAT)","Total"].map(h=><th key={h} style={{padding:"10px 12px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead>
            <tbody>{supplierBills.length?supplierBills.map(bill=><React.Fragment key={bill.id}><tr><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2",fontWeight:650}}>{bill.document_number||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2"}}>{bill.contact_name||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2"}}>{bill.reference||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{bill.document_date||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{bill.due_date||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2"}}>{bill.status||"—"}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{money(bill.sub_total,bill.currency_code)}</td><td style={{padding:"10px 12px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}><button type="button" onClick={()=>setExpandedFinancialDoc(p=>({...p,[bill.id]:!p[bill.id]}))} style={{border:"1px solid #d0d5dd",borderRadius:6,padding:"5px 8px",background:"#fff",cursor:"pointer"}}>{expandedFinancialDoc[bill.id]?"Hide lines":`Allocate lines (${supplierBillLines.filter(l=>l.document_id===bill.id).length})`}</button></td></tr>{expandedFinancialDoc[bill.id]&&<tr><td colSpan="8" style={{padding:14,background:"#f8fafc"}}><FinancialLineAllocations lines={supplierBillLines.filter(l=>l.document_id===bill.id)} doc={bill} deals={deals} savingLine={savingLine} onAllocate={allocateLine} money={money}/></td></tr>}</React.Fragment>):<tr><td colSpan="8" style={{padding:20,textAlign:"center",color:"#667085"}}>No supplier bills imported yet. Use Import next 100 invoices to start.</td></tr>}</tbody>
          </table>
        </div>
      </div>}
      {activeTab === "purchase_orders" && <>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,flexWrap:"wrap",marginTop:18}}>
          <div><div style={{fontSize:18,fontWeight:700,color:"#172b3a"}}>Purchase orders</div><div style={{fontSize:13,color:"#667085",marginTop:5}}>All purchase orders except deleted, including Draft, Authorised and Billed.</div></div>
          <button type="button" onClick={syncPurchaseOrders} disabled={syncing||loading} style={{border:0,borderRadius:8,padding:"11px 16px",background:"#13a06f",color:"#fff",fontWeight:700,cursor:"pointer",opacity:syncing?0.65:1}}>{syncing?"Importing 100 purchase orders…":"Import next 100 POs"}</button>
        </div>
        <div style={{display:"flex",gap:24,flexWrap:"wrap",marginTop:20}}>
          <div><div style={{fontSize:12,color:"#667085"}}>Purchase orders in CRM</div><div style={{fontSize:26,fontWeight:700,color:"#172b3a"}}>{orderCount.toLocaleString("en-GB")}</div></div>
          {syncResult && <div><div style={{fontSize:12,color:"#667085"}}>Imported this run</div><div style={{fontSize:26,fontWeight:700,color:"#172b3a"}}>{syncResult.imported}</div></div>}
          {syncResult && <div><div style={{fontSize:12,color:"#667085"}}>API calls this run</div><div style={{fontSize:26,fontWeight:700,color:"#172b3a"}}>{syncResult.apiCalls}</div></div>}
        </div>
        {syncResult && <div style={{marginTop:10,fontSize:12,color:"#667085"}}>{syncResult.complete ? "Sync complete" : "Batch complete — next batch available"} · {syncResult.lineCount || 0} line items processed</div>}
        <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:22,borderBottom:"1px solid #e5e7eb"}}>
          {[
            ["allocate","Allocate POs",visibleOrders.length],
            ["deals","Deals with POs",dealCostRows.length],
            ["stock","Stock POs",stockAllocatedOrders.length],
            ["allocated","Allocated POs",dealAllocatedOrders.length],
          ].map(([key,label,count])=><button key={key} type="button" onClick={()=>setActivePoTab(key)} style={{padding:"11px 14px",border:0,borderBottom:activePoTab===key?"3px solid #13a06f":"3px solid transparent",background:"transparent",color:activePoTab===key?"#13734f":"#667085",fontWeight:700,cursor:"pointer"}}>{label} ({count})</button>)}
        </div>
      </>}
      {activeTab === "products" && <div style={{marginTop:20}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:12}}>
          <div>
            <div style={{fontSize:18,fontWeight:700,color:"#172b3a"}}>Product ordering summary</div>
            <div style={{fontSize:12,color:"#667085",marginTop:4}}>Product totals grouped by supplier. Times ordered counts invoice/PO line entries; total cost uses line net amounts excluding VAT.</div>
          </div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            <button type="button" onClick={syncSupplierBills} disabled={billSyncing||loading} style={{border:0,borderRadius:8,padding:"9px 13px",background:"#13a06f",color:"#fff",fontWeight:700,cursor:"pointer",opacity:billSyncing?0.65:1}}>{billSyncing?"Importing 100 supplier bills…":"Import next 100 supplier bills"}</button>
            <button type="button" onClick={()=>setProductView("purchase_orders")} style={{border:"1px solid #d0d5dd",borderRadius:7,padding:"8px 11px",background:productView==="purchase_orders"?"#eaf7ef":"#fff",color:"#344054",fontWeight:650}}>Purchase orders ({poLines.length.toLocaleString("en-GB")} lines)</button>
            <button type="button" onClick={()=>setProductView("supplier_bills")} style={{border:"1px solid #d0d5dd",borderRadius:7,padding:"8px 11px",background:productView==="supplier_bills"?"#eaf7ef":"#fff",color:"#344054",fontWeight:650}}>Supplier invoices ({supplierBillLines.length.toLocaleString("en-GB")} lines)</button>
          </div>
        </div>
        {billSyncResult && <div style={{fontSize:12,color:"#667085",marginBottom:10}}>{billSyncResult.complete?"Supplier bill import complete": "Batch imported"} · {billSyncResult.imported || 0} bills · {billSyncResult.lineCount || 0} lines</div>}
        <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>
          <input value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Search product or item code…" style={{padding:8,border:"1px solid #d0d5dd",borderRadius:7,minWidth:220}} />
          <select value={supplierFilter} onChange={e=>setSupplierFilter(e.target.value)} style={{padding:8,border:"1px solid #d0d5dd",borderRadius:7}}>
            <option value="all">All suppliers</option>
            {productSuppliers.map(supplier=><option key={supplier} value={supplier}>{supplier}</option>)}
          </select>
        </div>
        <div style={{fontSize:14,fontWeight:700,color:"#172b3a",marginBottom:8}}>By supplier</div>
        <div style={{overflowX:"auto",border:"1px solid #e5e7eb",borderRadius:8}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>{["Supplier","Product","Item code","Times ordered","Total quantity","Total cost (ex VAT)"].map(h=><th key={h} style={{padding:"10px 12px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead>
            <tbody>{productRows.length ? productRows.map((row,i)=><tr key={row.supplier+"|"+(row.itemCode||row.product)}>
              <td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2",fontWeight:600}}>{row.supplier}</td>
              <td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2"}}>{row.product}</td>
              <td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2"}}>{row.itemCode || "—"}</td>
              <td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2",textAlign:"right"}}>{row.timesOrdered.toLocaleString("en-GB")}</td>
              <td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2",textAlign:"right"}}>{row.quantity.toLocaleString("en-GB",{maximumFractionDigits:2})}</td>
              <td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2",textAlign:"right",whiteSpace:"nowrap"}}>{money(row.totalCost,row.currency)}</td>
            </tr>) : <tr><td colSpan="6" style={{padding:18,textAlign:"center",color:"#667085"}}>{productView==="supplier_bills"?"No supplier invoice lines imported yet. Use Import next 100 supplier bills to start.":"No purchase order lines found."}</td></tr>}</tbody>
            {productRows.length>0 && <tfoot><tr style={{background:"#f8fafc",fontWeight:700}}><td colSpan="3" style={{padding:"10px 12px"}}>Total</td><td style={{padding:"10px 12px",textAlign:"right"}}>{productRows.reduce((n,r)=>n+r.timesOrdered,0).toLocaleString("en-GB")}</td><td style={{padding:"10px 12px",textAlign:"right"}}>{productRows.reduce((n,r)=>n+r.quantity,0).toLocaleString("en-GB",{maximumFractionDigits:2})}</td><td style={{padding:"10px 12px",textAlign:"right",whiteSpace:"nowrap"}}>{money(productRows.reduce((n,r)=>n+r.totalCost,0),"GBP")}</td></tr></tfoot>}
          </table>
        </div>
        <div style={{fontSize:14,fontWeight:700,color:"#172b3a",margin:"18px 0 8px"}}>Overall product totals across suppliers</div>
        <div style={{overflowX:"auto",border:"1px solid #e5e7eb",borderRadius:8}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>{["Product","Item code","Suppliers","Times ordered","Total quantity","Total cost (ex VAT)"].map(h=><th key={h} style={{padding:"10px 12px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead>
            <tbody>{overallProductRows.length ? overallProductRows.map(row=><tr key={row.itemCode||row.product}>
              <td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2"}}>{row.product}</td><td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2"}}>{row.itemCode||"—"}</td>
              <td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2"}}>{row.suppliers.size}</td><td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2",textAlign:"right"}}>{row.timesOrdered.toLocaleString("en-GB")}</td>
              <td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2",textAlign:"right"}}>{row.quantity.toLocaleString("en-GB",{maximumFractionDigits:2})}</td><td style={{padding:"9px 12px",borderBottom:"1px solid #eef0f2",textAlign:"right",whiteSpace:"nowrap"}}>{money(row.totalCost,"GBP")}</td>
            </tr>) : <tr><td colSpan="6" style={{padding:18,textAlign:"center",color:"#667085"}}>No product totals for this selection.</td></tr>}</tbody>
          </table>
        </div>
      </div>}
      {activeTab === "unallocated" && <div style={{marginTop:18}}>
        <div style={{marginBottom:14}}>
          <div style={{fontSize:18,fontWeight:700,color:"#172b3a"}}>Unallocated invoice and bill lines</div>
          <div style={{fontSize:13,color:"#667085",marginTop:4}}>Only unallocated sales invoice and supplier bill lines whose nominal code has a category assigned in the Chart of Accounts. Purchase order lines and uncategorised nominal codes are excluded.</div>
        </div>
        <div style={{overflowX:"auto",border:"1px solid #e5e7eb",borderRadius:8}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>
              {["Type","Document","Customer / Supplier","Date","Description","Nominal code","Amount (ex VAT)","Allocate to contract"].map(h=><th key={h} style={{padding:"11px 10px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}
            </tr></thead>
            <tbody>{unallocatedFinancialLines.length ? unallocatedFinancialLines.map(line=><tr key={line.id}>
              <td style={{padding:"10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{line.sourceType}</td>
              <td style={{padding:"10px",borderBottom:"1px solid #eef0f2",fontWeight:650,whiteSpace:"nowrap"}}>{line.doc.document_number||"—"}</td>
              <td style={{padding:"10px",borderBottom:"1px solid #eef0f2"}}>{line.doc.contact_name||"—"}</td>
              <td style={{padding:"10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{line.doc.document_date||"—"}</td>
              <td style={{padding:"10px",borderBottom:"1px solid #eef0f2",minWidth:180}}>{line.description||line.item_code||"—"}</td>
              <td style={{padding:"10px",borderBottom:"1px solid #eef0f2",minWidth:180}}>{line.account_code ? (nominalCodes[String(line.account_code)] ? nominalCodes[String(line.account_code)]+" ("+line.account_code+")" : String(line.account_code)) : "—"}</td>
              <td style={{padding:"10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{money(line.line_amount,line.doc.currency_code)}</td>
              <td style={{padding:"10px",borderBottom:"1px solid #eef0f2",minWidth:280}}><ContractDealSearch deals={deals} selectedDealId={line.deal_id} disabled={savingLine===line.id} onSelect={dealId=>allocateLine(line.id,dealId)} /></td>
            </tr>) : <tr><td colSpan="8" style={{padding:20,textAlign:"center",color:"#667085"}}>No unallocated lines have a nominal code with a category assigned.</td></tr>}</tbody>
          </table>
        </div>
      </div>}
      {activeTab === "deals" && <div style={{overflowX:"auto",marginTop:20}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>
            {["Contract","Customer","PO count","Net value","PO cost","PO Cost %"].map(h=><th key={h} style={{padding:"11px 10px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}
          </tr></thead>
          <tbody>{dealCostRows.length ? dealCostRows.map(deal=><React.Fragment key={deal.id}>
            <tr>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",fontWeight:650}}>
                <button type="button" onClick={()=>setExpandedPo(prev=>({...prev,["deal:"+deal.id]:!prev["deal:"+deal.id]}))} aria-expanded={!!expandedPo["deal:"+deal.id]} style={{display:"inline-flex",alignItems:"center",gap:7,border:0,padding:0,background:"transparent",color:"#13734f",fontWeight:700,cursor:"pointer"}}>
                  <span style={{fontSize:11}}>{expandedPo["deal:"+deal.id] ? "▼" : "▶"}</span>{deal.contract_number || "—"}
                </button>
              </td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2"}}>{deal.customer_name || "—"}</td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2"}}>{deal.poCount}</td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{money(deal.net_value,"GBP")}</td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{money(deal.poCost,"GBP")}</td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",fontWeight:700}}>{deal.poCostPercent == null ? "—" : deal.poCostPercent.toFixed(1)+"%"}</td>
            </tr>
            {expandedPo["deal:"+deal.id] && <tr><td colSpan="6" style={{padding:"12px 16px 16px",background:"#f8fafc",borderBottom:"1px solid #e5e7eb"}}>
              <div style={{fontSize:12,fontWeight:700,color:"#475467",marginBottom:8}}>PURCHASE ORDERS FOR {deal.contract_number || deal.customer_name}</div>
              <table style={{width:"100%",borderCollapse:"collapse",fontSize:12,background:"#fff"}}>
                <thead><tr style={{textAlign:"left",color:"#475467",background:"#f1f5f9"}}>
                  {["PO number","Supplier","Reference","Order date","Status","PO amount","Line cost"].map(h=><th key={h} style={{padding:"9px 10px",borderBottom:"1px solid #e5e7eb",whiteSpace:"nowrap"}}>{h}</th>)}
                </tr></thead>
                <tbody>{deal.purchaseOrders.map(po=><tr key={po.id}>
                  <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2",fontWeight:650}}>{po.document_number || "—"}</td>
                  <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2"}}>{po.contact_name || "—"}</td>
                  <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2"}}>{po.reference || "—"}</td>
                  <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{po.document_date || "—"}</td>
                  <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2"}}>{po.status || "—"}</td>
                  <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{money(poNetAmount(po),po.currency_code)}</td>
                  <td style={{padding:"9px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{money(po.lineCost,"GBP")}</td>
                </tr>)}</tbody>
              </table>
            </td></tr>}
          </React.Fragment>) : <tr><td colSpan="6" style={{padding:20,textAlign:"center",color:"#667085"}}>No deals have PO lines allocated yet.</td></tr>}</tbody>
        </table>
      </div>}
      {activeTab === "purchase_orders" && activePoTab === "allocate" && <div style={{marginTop:20}}>
        <div style={{marginBottom:14}}><div style={{fontSize:18,fontWeight:700,color:"#172b3a"}}>Allocate purchase orders to deals</div><div style={{fontSize:13,color:"#667085",marginTop:5}}>Expand a PO to allocate the whole order or individual lines to a CRM deal or Stock.</div></div>
        <div style={{overflowX:"auto",border:"1px solid #e5e7eb",borderRadius:8}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>{["PO number","Supplier","Reference","Order date","Status","PO total (ex VAT)","Current allocation","Allocate whole PO"].map(h=><th key={h} style={{padding:"11px 10px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead>
          <tbody>{visibleOrders.length?visibleOrders.map(po=>{
            const lines=poLines.filter(line=>line.document_id===po.id);
            const dealIds=[...new Set(lines.map(line=>line.deal_id).filter(Boolean))];
            const allocatedDeals=dealIds.map(id=>deals.find(deal=>deal.id===id)).filter(Boolean);
            const stockLineCount=lines.filter(line=>line.stock_allocated_at).length;
            const expanded=!!expandedPo["allocation:"+po.id];
            return <React.Fragment key={po.id}>
              <tr>
                <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",fontWeight:650,whiteSpace:"nowrap"}}><button type="button" onClick={()=>setExpandedPo(prev=>({...prev,["allocation:"+po.id]:!prev["allocation:"+po.id]}))} style={{border:0,padding:0,background:"transparent",color:"#13734f",fontWeight:700,cursor:"pointer"}}>{expanded?"▼":"▶"} {po.document_number||"—"}</button></td>
                <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{po.contact_name||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{po.reference||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{po.document_date||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{po.status||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap",fontWeight:650}}>{money(poNetAmount(po),po.currency_code)}</td>
                <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",minWidth:170}}>{[...allocatedDeals.map(d=>d.contract_number||d.customer_name),...(stockLineCount?[`Stock (${stockLineCount}/${lines.length} lines)`]:[])].join(", ")||<span style={{color:"#b54708"}}>Not allocated</span>}</td>
                <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",minWidth:260}}><div style={{display:"grid",gap:6}}><ContractDealSearch selectedDealId={allocatedDeals.length===1?allocatedDeals[0].id:null} disabled={savingLine==="po:"+po.id} searching={allocationSearching&&activeAllocationPo===po.id} results={activeAllocationPo===po.id?allocationResults:[]} onSearch={value=>searchAllocationDeals(value,po.id)} onSelect={dealId=>allocateWholePo(po.id,dealId)}/><button type="button" disabled={savingLine==="po:"+po.id||!lines.length} onClick={()=>allocateWholePoToStock(po.id)} style={{padding:"7px 9px",border:"1px solid #b7d8ca",borderRadius:6,background:"#eef8f2",color:"#13734f",fontWeight:650,cursor:"pointer"}}>Allocate whole PO to Stock</button></div></td>
              </tr>
              {expanded&&<tr><td colSpan="8" style={{padding:14,background:"#f8fafc",borderBottom:"1px solid #e5e7eb"}}><div style={{fontSize:12,fontWeight:700,color:"#475467",marginBottom:8}}>PO LINES ({lines.length}) · Allocate individually below</div><FinancialLineAllocations lines={lines} doc={po} deals={deals} savingLine={savingLine} onAllocate={allocateLine} onAllocateStock={allocateLineToStock} money={money}/></td></tr>}
            </React.Fragment>;
          }):<tr><td colSpan="8" style={{padding:20,textAlign:"center",color:"#667085"}}>{loading?"Loading purchase orders…":"No purchase orders found."}</td></tr>}</tbody>
        </table></div>
      </div>}

      {activeTab === "purchase_orders" && activePoTab === "allocated" && <div style={{marginTop:20}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-end",gap:16,flexWrap:"wrap",marginBottom:14}}>
          <div><div style={{fontSize:18,fontWeight:700,color:"#172b3a"}}>Purchase orders with deal or stock allocations</div><div style={{fontSize:13,color:"#667085",marginTop:5}}>Review every PO with lines allocated to a deal or to stock. Removing allocations clears both allocation types from all lines while preserving the PO and line data.</div></div>
          <div style={{display:"flex",gap:28,flexWrap:"wrap"}}>
            <div><div style={{fontSize:12,color:"#667085"}}>Allocated POs</div><div style={{fontSize:24,fontWeight:750,color:"#172b3a"}}>{dealAllocatedOrders.length.toLocaleString("en-GB")}</div></div>
            <div><div style={{fontSize:12,color:"#667085"}}>Allocated value (ex VAT)</div><div style={{fontSize:24,fontWeight:750,color:"#172b3a"}}>{money(dealAllocatedTotal,"GBP")}</div></div>
          </div>
        </div>
        <div style={{overflowX:"auto",border:"1px solid #e5e7eb",borderRadius:8}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>{["PO number","Supplier","Reference","Allocated to","Order date","Allocated lines","Allocated value (ex VAT)","Action"].map(h=><th key={h} style={{padding:"11px 10px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead>
            <tbody>
              <tr style={{background:"#f0f5f3",fontWeight:750,borderBottom:"2px solid #d0d5dd"}}><td colSpan="5" style={{padding:"12px 10px"}}>TOTAL ({dealAllocatedOrders.length} POs)</td><td style={{padding:"12px 10px"}}>{dealAllocatedOrders.reduce((sum,po)=>sum+po.allocatedLines.length,0)}</td><td style={{padding:"12px 10px"}}>{money(dealAllocatedTotal,"GBP")}</td><td></td></tr>
              {dealAllocatedOrders.length ? dealAllocatedOrders.map(po=>{
                const expanded=!!expandedPo["allocated:"+po.id];
                return <React.Fragment key={po.id}>
                  <tr>
                    <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",fontWeight:650}}><button type="button" onClick={()=>setExpandedPo(prev=>({...prev,["allocated:"+po.id]:!prev["allocated:"+po.id]}))} style={{border:0,padding:0,background:"transparent",color:"#13734f",fontWeight:700,cursor:"pointer"}}>{expanded?"▼":"▶"} {po.document_number||"—"}</button></td>
                    <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{po.contact_name||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{po.reference||"—"}</td>
                    <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{[...po.allocatedDeals.map(deal=>deal.contract_number||deal.customer_name),...(po.allocatedLines.some(line=>line.stock_allocated_at)?["Stock"]:[])].join(", ")||"—"}</td>
                    <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{po.document_date||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{po.allocatedLines.length}</td>
                    <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",fontWeight:700}}>{money(po.allocatedValue,po.currency_code)}</td>
                    <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}><button type="button" disabled={savingLine==="unallocate:"+po.id} onClick={()=>unallocateWholePo(po.id)} style={{padding:"7px 10px",border:"1px solid #f0b8b5",borderRadius:6,background:"#fff5f4",color:"#b42318",fontWeight:700,cursor:"pointer",whiteSpace:"nowrap"}}>{savingLine==="unallocate:"+po.id?"Unallocating…":"Remove allocations"}</button></td>
                  </tr>
                  {expanded&&<tr><td colSpan="8" style={{padding:14,background:"#f8fafc",borderBottom:"1px solid #e5e7eb"}}>
                    <div style={{fontSize:12,fontWeight:700,color:"#475467",marginBottom:8}}>ALLOCATED LINES ({po.allocatedLines.length})</div>
                    <table style={{width:"100%",borderCollapse:"collapse",fontSize:12,background:"#fff"}}><thead><tr>{["Description","Item code","Quantity","Line value (ex VAT)","Allocated to"].map(h=><th key={h} style={{padding:8,textAlign:"left",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead><tbody>{po.allocatedLines.map(line=>{const deal=deals.find(d=>d.id===line.deal_id);return <tr key={line.id}><td style={{padding:8,borderBottom:"1px solid #eef0f2"}}>{line.description||"—"}</td><td style={{padding:8,borderBottom:"1px solid #eef0f2"}}>{line.item_code||"—"}</td><td style={{padding:8,borderBottom:"1px solid #eef0f2"}}>{line.quantity??"—"}</td><td style={{padding:8,borderBottom:"1px solid #eef0f2"}}>{money(line.line_amount,po.currency_code)}</td><td style={{padding:8,borderBottom:"1px solid #eef0f2"}}>{deal?.contract_number||deal?.customer_name||(line.stock_allocated_at?"Stock":"—")}</td></tr>})}</tbody></table>
                  </td></tr>}
                </React.Fragment>;
              }) : <tr><td colSpan="8" style={{padding:20,textAlign:"center",color:"#667085"}}>No purchase orders are currently allocated to deals or stock.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>}
      {activeTab === "purchase_orders" && activePoTab === "stock" && <div style={{marginTop:20}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-end",gap:16,flexWrap:"wrap",marginBottom:14}}>
          <div><div style={{fontSize:18,fontWeight:700,color:"#172b3a"}}>Purchase orders allocated to Stock</div><div style={{fontSize:13,color:"#667085",marginTop:5}}>Purchase orders with one or more lines explicitly allocated to stock. Values are the allocated line totals excluding VAT.</div></div>
          <div style={{display:"flex",gap:28,flexWrap:"wrap"}}>
            <div><div style={{fontSize:12,color:"#667085"}}>Stock POs</div><div style={{fontSize:24,fontWeight:750,color:"#172b3a"}}>{stockAllocatedOrders.length.toLocaleString("en-GB")}</div></div>
            <div><div style={{fontSize:12,color:"#667085"}}>Total allocated value (ex VAT)</div><div style={{fontSize:24,fontWeight:750,color:"#172b3a"}}>{money(stockAllocatedTotal,"GBP")}</div></div>
          </div>
        </div>
        <div style={{overflowX:"auto",border:"1px solid #e5e7eb",borderRadius:8}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>{["PO number","Supplier","Reference","Order date","Status","Stock lines","Allocated value (ex VAT)"].map(h=><th key={h} style={{padding:"11px 10px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead>
            <tbody><tr style={{background:"#f0f5f3",fontWeight:750,borderBottom:"2px solid #d0d5dd"}}><td colSpan="5" style={{padding:"12px 10px"}}>TOTAL ({stockAllocatedOrders.length} POs)</td><td style={{padding:"12px 10px"}}>{stockAllocatedOrders.reduce((sum,po)=>sum+po.stockLineCount,0)}</td><td style={{padding:"12px 10px"}}>{money(stockAllocatedTotal,"GBP")}</td></tr>
              {stockAllocatedOrders.length ? stockAllocatedOrders.map(po=><tr key={po.id}>
                <td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",fontWeight:650}}>{po.document_number||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{po.contact_name||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{po.reference||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{po.document_date||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{po.status||"—"}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2"}}>{po.stockLineCount}</td><td style={{padding:"11px 10px",borderBottom:"1px solid #eef0f2",fontWeight:700}}>{money(po.stockAllocatedValue,po.currency_code)}</td>
              </tr>) : <tr><td colSpan="7" style={{padding:20,textAlign:"center",color:"#667085"}}>No purchase orders are currently allocated to Stock.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>}
      {activeTab === "purchase_orders" && activePoTab === "deals" && <div style={{marginTop:20}}>
        <div style={{display:"flex",alignItems:"flex-end",justifyContent:"space-between",gap:16,flexWrap:"wrap",marginBottom:14}}><div><div style={{fontSize:18,fontWeight:700,color:"#172b3a"}}>Deals with allocated purchase orders</div><div style={{fontSize:13,color:"#667085",marginTop:5}}>Purchase order and Product-category supplier invoice totals allocated to each deal. Difference = PO total minus invoice total. Values exclude VAT.</div></div><div style={{display:"flex",gap:22,flexWrap:"wrap"}}><div><div style={{fontSize:11,color:"#667085"}}>Deals</div><div style={{fontSize:21,fontWeight:750,color:"#172b3a"}}>{dealCostRows.length.toLocaleString("en-GB")}</div></div><div><div style={{fontSize:11,color:"#667085"}}>Allocated POs</div><div style={{fontSize:21,fontWeight:750,color:"#172b3a"}}>{dealCostTotals.poCount.toLocaleString("en-GB")}</div></div><div><div style={{fontSize:11,color:"#667085"}}>PO value (ex VAT)</div><div style={{fontSize:21,fontWeight:750,color:"#172b3a"}}>{money(dealCostTotals.poCost,"GBP")}</div></div></div></div>
        <div style={{overflowX:"auto",border:"1px solid #e5e7eb",borderRadius:8}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>{["Contract","Customer","Purchase orders","PO total (ex VAT)","Supplier invoices","Invoice total (ex VAT)","Difference (ex VAT)"].map(h=><th key={h} style={{padding:"11px 10px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead>
          <tbody><tr style={{background:"#f0f5f3",fontWeight:750,borderBottom:"2px solid #d0d5dd"}}>
            <td colSpan="2" style={{padding:"12px 10px"}}>TOTAL ({dealCostRows.length} deals)</td>
            <td style={{padding:"12px 10px",textAlign:"center"}}>{dealCostTotals.poCount.toLocaleString("en-GB")}</td>
            <td style={{padding:"12px 10px"}}>{money(dealCostTotals.poCost,"GBP")}</td>
            <td style={{padding:"12px 10px",textAlign:"center"}}>{dealCostTotals.invoiceCount.toLocaleString("en-GB")}</td>
            <td style={{padding:"12px 10px"}}>{money(dealCostTotals.invoiceTotal,"GBP")}</td>
            <td style={{padding:"12px 10px",color:dealCostTotals.difference>0?"#b54708":dealCostTotals.difference<0?"#13734f":"#475467"}}>{money(dealCostTotals.difference,"GBP")}</td>
          </tr>{dealCostRows.length?dealCostRows.map(deal=>{
            const expanded=!!expandedPo["deal:"+deal.id];
            return <React.Fragment key={deal.id}><tr>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",fontWeight:650}}><button type="button" onClick={()=>setExpandedPo(prev=>({...prev,["deal:"+deal.id]:!prev["deal:"+deal.id]}))} style={{border:0,padding:0,background:"transparent",color:"#13734f",fontWeight:700,cursor:"pointer"}}>{expanded?"▼":"▶"} {deal.contract_number||"—"}</button></td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2"}}>{deal.customer_name||"—"}</td><td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",textAlign:"center"}}>{deal.poCount}</td><td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",fontWeight:650}}>{money(deal.poCost,"GBP")}</td><td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",textAlign:"center"}}>{deal.supplierInvoices.length}</td><td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",fontWeight:650}}>{money(deal.supplierInvoiceTotal,"GBP")}</td><td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",fontWeight:700,color:deal.poInvoiceDifference>0?"#b54708":deal.poInvoiceDifference<0?"#13734f":"#475467"}}>{money(deal.poInvoiceDifference,"GBP")}</td>
            </tr>
            {expanded&&<tr><td colSpan="7" style={{padding:14,background:"#f8fafc",borderBottom:"1px solid #e5e7eb"}}>
              <div style={{fontWeight:700,marginBottom:8}}>PURCHASE ORDERS ({deal.purchaseOrders.length})</div><table style={{width:"100%",borderCollapse:"collapse",fontSize:12,background:"#fff"}}><thead><tr>{["PO number","Supplier","Reference","Order date","Status","Allocated amount (ex VAT)"].map(h=><th key={h} style={{padding:8,textAlign:"left",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead><tbody>{deal.purchaseOrders.map(po=><tr key={po.id}><td style={{padding:8}}>{po.document_number||"—"}</td><td style={{padding:8}}>{po.contact_name||"—"}</td><td style={{padding:8}}>{po.reference||"—"}</td><td style={{padding:8}}>{po.document_date||"—"}</td><td style={{padding:8}}>{po.status||"—"}</td><td style={{padding:8}}>{money(po.lineCost,po.currency_code)}</td></tr>)}</tbody></table>
              <div style={{fontWeight:700,margin:"14px 0 8px"}}>SUPPLIER INVOICES & CREDIT NOTES ({deal.supplierInvoices.length})</div><table style={{width:"100%",borderCollapse:"collapse",fontSize:12,background:"#fff"}}><thead><tr>{["Type","Number","Supplier","Reference","Date","Status","Amount (ex VAT)"].map(h=><th key={h} style={{padding:8,textAlign:"left",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead><tbody>{deal.supplierInvoices.length?deal.supplierInvoices.map(inv=>{const isCredit=inv.document_type==="ACCPAYCREDIT";const productAmount=deal.productLineTotals.get(inv.id)||0;const signedAmount=isCredit?-Math.abs(productAmount):productAmount;return <tr key={inv.id}><td style={{padding:8}}>{isCredit?"Credit note":"Invoice"}</td><td style={{padding:8}}>{inv.document_number||"—"}</td><td style={{padding:8}}>{inv.contact_name||"—"}</td><td style={{padding:8}}>{inv.reference||"—"}</td><td style={{padding:8}}>{inv.document_date||"—"}</td><td style={{padding:8}}>{inv.status||"—"}</td><td style={{padding:8,color:isCredit?"#13734f":undefined,fontWeight:isCredit?700:400}}>{money(signedAmount,inv.currency_code)}</td></tr>}):<tr><td colSpan="7" style={{padding:10}}>No supplier invoices or credit notes matched.</td></tr>}</tbody></table>
            </td></tr>}
            </React.Fragment>;
          }):<tr><td colSpan="6" style={{padding:20,textAlign:"center",color:"#667085"}}>No deals have purchase orders allocated yet.</td></tr>}</tbody>
        </table></div>
      </div>}
      {activeTab === "purchase_orders" && orderCount>orders.length && <div style={{marginTop:10,fontSize:12,color:"#667085"}}>Showing the latest {orders.length} of {orderCount} purchase orders.</div>}
    </div>}
  </section>;
}


function FinancialLineAllocations({lines,doc,deals,savingLine,onAllocate,onAllocateStock,money}) {
  return lines.length ? <table style={{width:"100%",borderCollapse:"collapse",fontSize:12,background:"#fff"}}><thead><tr style={{textAlign:"left",color:"#475467"}}>{["Description","Item code","Qty","Unit amount","Line total","Allocate to contract"].map(h=><th key={h} style={{padding:8,borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}</tr></thead><tbody>{lines.map(line=><tr key={line.id}><td style={{padding:8,borderBottom:"1px solid #e5e7eb"}}>{line.description||"—"}</td><td style={{padding:8,borderBottom:"1px solid #e5e7eb"}}>{line.item_code||"—"}</td><td style={{padding:8,borderBottom:"1px solid #e5e7eb"}}>{line.quantity??"—"}</td><td style={{padding:8,borderBottom:"1px solid #e5e7eb"}}>{money(line.unit_amount,doc.currency_code)}</td><td style={{padding:8,borderBottom:"1px solid #e5e7eb"}}>{money(line.line_amount,doc.currency_code)}</td><td style={{padding:8,borderBottom:"1px solid #e5e7eb",minWidth:280}}><div style={{display:"grid",gap:6}}><ContractDealSearch deals={deals} selectedDealId={line.deal_id} disabled={savingLine===line.id} onSelect={dealId=>onAllocate(line.id,dealId)} /><button type="button" disabled={savingLine===line.id} onClick={()=>onAllocateStock(line.id)} style={{padding:"6px 8px",border:"1px solid #b7d8ca",borderRadius:6,background:"#eef8f2",color:"#13734f",fontWeight:650,cursor:"pointer"}}>Allocate to Stock</button>{line.stock_allocated_at&&<span style={{fontSize:11,color:"#13734f",fontWeight:650}}>Allocated to Stock</span>}</div></td></tr>)}</tbody></table> : <div style={{color:"#667085"}}>No imported line items for this document.</div>;
}

function ContractDealSearch({selectedDealId,disabled,searching,results,onSearch,onSelect}) {
  const [query,setQuery]=React.useState("");
  const [open,setOpen]=React.useState(false);
  const [selected,setSelected]=React.useState(null);
  React.useEffect(()=>{ if(!selectedDealId) setSelected(null); },[selectedDealId]);
  return <div style={{width:"100%",minWidth:240}}>
    <input value={query} disabled={disabled} onFocus={()=>{setOpen(true);if(query.trim().length>=2)onSearch(query)}} onChange={e=>{const value=e.target.value;setQuery(value);setOpen(true);onSearch(value)}} placeholder={selected? [selected.contract_number||"No contract",selected.customer_name||"Unknown customer",selected.postcode||""].filter(Boolean).join(" · "):"Search name, postcode or contract number"} style={{width:"100%",padding:"8px 9px",border:"1px solid #d0d5dd",borderRadius:6,boxSizing:"border-box",fontSize:12}} />
    {selectedDealId&&<button type="button" disabled={disabled} onClick={()=>{onSelect("");setSelected(null);setQuery("");setOpen(false)}} style={{marginTop:4,border:0,background:"transparent",color:"#b42318",fontSize:11,cursor:"pointer",padding:0}}>Remove allocation</button>}
    {open&&query.trim().length>=2&&<div style={{marginTop:5,maxHeight:220,overflowY:"auto",background:"#fff",border:"1px solid #d0d5dd",borderRadius:7,boxShadow:"0 4px 12px rgba(16,24,40,.10)"}}>
      {searching?<div style={{padding:10,fontSize:12,color:"#667085"}}>Searching deals…</div>:results.length?results.map(d=><button key={d.id} type="button" disabled={disabled} onClick={()=>{setSelected(d);onSelect(d.id);setQuery("");setOpen(false)}} style={{display:"block",width:"100%",textAlign:"left",padding:"9px 10px",border:0,borderBottom:"1px solid #f0f1f3",background:"#fff",cursor:"pointer",fontSize:12}}><strong>{d.contract_number||"No contract"}</strong><div>{d.customer_name||"Unknown customer"} · {d.postcode||"No postcode"}</div></button>):<div style={{padding:10,fontSize:12,color:"#667085"}}>No matching contracts found.</div>}
      <button type="button" onClick={()=>{setOpen(false);setQuery("")}} style={{width:"100%",padding:7,border:0,background:"#f8fafc",fontSize:11,cursor:"pointer"}}>Close results</button>
    </div>}
  </div>;
}
