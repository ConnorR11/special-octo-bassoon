import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";

export default function XeroBills() {
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [connection, setConnection] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [orders, setOrders] = useState([]);
  const [orderCount, setOrderCount] = useState(0);
  const [syncResult, setSyncResult] = useState(null);
  const [activeTab, setActiveTab] = useState("unlinked");
  const [poLines, setPoLines] = useState([]);
  const [supplierBills, setSupplierBills] = useState([]);

  async function loadOrders() {
    const { count } = await supabase.from("xero_documents").select("*", { count: "exact", head: true }).eq("document_type","PURCHASEORDER").neq("status","DELETED");
    const { data, error: queryError } = await supabase
      .from("xero_documents")
      .select("id,xero_document_id,document_number,reference,status,contact_name,document_date,delivery_date,currency_code,total,has_attachments").eq("document_type","PURCHASEORDER").neq("status","DELETED")
      .order("document_date", { ascending: false })
      .limit(100);
    if (queryError) throw queryError;
    setOrders(data || []);
    setOrderCount(count || 0);
    const poIds = (data || []).map(row => row.id);
    if (poIds.length) {
      const { data: lines, error: linesError } = await supabase.from("xero_document_lines").select("document_id,deal_id").in("document_id", poIds);
      if (linesError) throw linesError;
      setPoLines(lines || []);
    } else setPoLines([]);
    const { data: bills, error: billsError } = await supabase.from("xero_documents")
      .select("id,document_number,reference,status,contact_id,contact_name,document_date,currency_code,total")
      .eq("document_type", "ACCPAY").order("document_date", { ascending: false }).limit(500);
    if (billsError) throw billsError;
    setSupplierBills(bills || []);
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
        : data.message || "Batch imported. Click again for the next 20 purchase orders.");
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
  const findInvoice = po => supplierBills.find(bill => {
    if (!po.contact_id || bill.contact_id !== po.contact_id) return false;
    const ref = String(bill.reference || "").toLowerCase();
    return (po.document_number && ref.includes(String(po.document_number).toLowerCase())) ||
      (po.reference && ref.includes(String(po.reference).toLowerCase()));
  });
  const invoiceOrders = orders.map(po => ({...po, matchedInvoice: findInvoice(po)})).filter(po => po.matchedInvoice);
  const matchedOrders = invoiceOrders.filter(po => cents(po.total) === cents(po.matchedInvoice.total));
  const mismatchedOrders = invoiceOrders.filter(po => cents(po.total) !== cents(po.matchedInvoice.total));
  const visibleOrders = activeTab === "unlinked" ? unlinkedOrders : activeTab === "mismatch" ? mismatchedOrders : matchedOrders;
  const money = (value, currency) => new Intl.NumberFormat("en-GB", { style: "currency", currency: currency || "GBP" }).format(Number(value || 0));

  return <section style={{maxWidth:1400}}>
    <DigitalPageHeader title="Xero Bills" subtitle="Connect Xero and review purchase orders, supplier bills and invoice documents." />
    {notice && <div style={{margin:"16px 0",padding:14,borderRadius:8,background:"#eaf7ef",color:"#17643a"}}>{notice}</div>}
    {error && <div role="alert" style={{margin:"16px 0",padding:14,borderRadius:8,background:"#fff0f0",color:"#a12626"}}>{error}</div>}
    <div style={{marginTop:18,padding:24,border:"1px solid #e5e7eb",borderRadius:12,background:"#fff"}}>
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
    </div>

    {connection?.connected && <div style={{marginTop:18,padding:24,border:"1px solid #e5e7eb",borderRadius:12,background:"#fff"}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,flexWrap:"wrap"}}>
        <div>
          <div style={{fontSize:18,fontWeight:700,color:"#172b3a"}}>Purchase orders</div>
          <div style={{fontSize:13,color:"#667085",marginTop:5}}>Import purchase orders in batches of 20, including every line item. Each click imports the next batch until all pages have been processed.</div>
        </div>
        <button type="button" onClick={syncPurchaseOrders} disabled={syncing||loading} style={{border:0,borderRadius:8,padding:"11px 16px",background:"#13a06f",color:"#fff",fontWeight:700,cursor:"pointer",opacity:syncing?0.65:1}}>{syncing?"Importing 20 purchase orders…":"Import next 20 POs"}</button>
      </div>
      <div style={{display:"flex",gap:24,flexWrap:"wrap",marginTop:20}}>
        <div><div style={{fontSize:12,color:"#667085"}}>Purchase orders in CRM</div><div style={{fontSize:26,fontWeight:700,color:"#172b3a"}}>{orderCount.toLocaleString("en-GB")}</div></div>
        {syncResult && <div><div style={{fontSize:12,color:"#667085"}}>Imported this run</div><div style={{fontSize:26,fontWeight:700,color:"#172b3a"}}>{syncResult.imported}</div></div>}
        {syncResult && <div><div style={{fontSize:12,color:"#667085"}}>API calls this run</div><div style={{fontSize:26,fontWeight:700,color:"#172b3a"}}>{syncResult.apiCalls}</div></div>}
      </div>
      {syncResult && <div style={{marginTop:10,fontSize:12,color:"#667085"}}>{syncResult.complete ? "Sync complete" : "Batch complete — next batch available"} · {syncResult.lineCount || 0} line items processed</div>}
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:22,borderBottom:"1px solid #e5e7eb"}}>
        {[
          ["unlinked","POs Not Linked to Deal",unlinkedOrders.length],
          ["mismatch","POs with Invoices That Don't Match",mismatchedOrders.length],
          ["matched","POs That Match",matchedOrders.length],
        ].map(([key,label,count])=><button key={key} type="button" onClick={()=>setActiveTab(key)} style={{padding:"11px 14px",border:0,borderBottom:activeTab===key?"3px solid #13a06f":"3px solid transparent",background:"transparent",color:activeTab===key?"#13734f":"#667085",fontWeight:700,cursor:"pointer"}}>{label} ({count})</button>)}
      </div>
      <div style={{overflowX:"auto",marginTop:20}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{textAlign:"left",background:"#f8fafc",color:"#475467"}}>
            {["PO number","Supplier","Reference","Order date","Delivery date","Status","Total"].map(h=><th key={h} style={{padding:"11px 10px",whiteSpace:"nowrap",borderBottom:"1px solid #e5e7eb"}}>{h}</th>)}
          </tr></thead>
          <tbody>
            {visibleOrders.length ? visibleOrders.map(po=><tr key={po.id}>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",fontWeight:650,whiteSpace:"nowrap"}}>{po.document_number || "—"}</td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2"}}>{po.contact_name || "—"}</td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2"}}>{po.reference || "—"}</td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{po.document_date || "—"}</td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{po.delivery_date || "—"}</td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2"}}>{po.status || "—"}</td>
              <td style={{padding:"12px 10px",borderBottom:"1px solid #eef0f2",whiteSpace:"nowrap"}}>{money(po.total,po.currency_code)}</td>
            </tr>) : <tr><td colSpan="7" style={{padding:20,textAlign:"center",color:"#667085"}}>{loading ? "Loading purchase orders…" : activeTab === "unlinked" ? "No unlinked purchase orders." : activeTab === "mismatch" ? "No invoices with a different total found." : "No matching invoices found."}</td></tr>}
          </tbody>
        </table>
      </div>
      {orderCount>orders.length && <div style={{marginTop:10,fontSize:12,color:"#667085"}}>Showing the latest {orders.length} of {orderCount} purchase orders.</div>}
    </div>}
  </section>;
}
