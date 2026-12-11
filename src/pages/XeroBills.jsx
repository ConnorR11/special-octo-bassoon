import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";

export default function XeroBills() {
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [connection, setConnection] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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

  return <section style={{maxWidth:1100}}>
    <DigitalPageHeader title="Xero Bills" subtitle="Connect Xero to review supplier bills, invoice attachments and allocate costs to CRM deals." />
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
      <div style={{marginTop:20,paddingTop:18,borderTop:"1px solid #eaecf0",fontSize:13,lineHeight:1.7,color:"#667085"}}>
        After connecting, supplier bills and credit notes can be synchronised here. Contract references will be used as suggested deal matches only; costs will not be allocated automatically. Existing Xero invoice attachments will be retrieved from Xero when opened.
      </div>
    </div>
  </section>;
}
