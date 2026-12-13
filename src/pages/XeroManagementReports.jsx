import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";

const money = value => new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP",maximumFractionDigits:0}).format(Number(value||0));
const dateISO = d => d.toISOString().slice(0,10);
const today = new Date();
const firstOfMonth = new Date(today.getFullYear(),today.getMonth(),1);
const defaultFrom = dateISO(new Date(today.getFullYear(),0,1));
const defaultTo = dateISO(today);
const excluded = ["DELETED","VOIDED","DRAFT"];

export default function XeroManagementReports({onSelectDeal}) {
  const [section,setSection]=useState("overview");
  const [from,setFrom]=useState(defaultFrom);
  const [to,setTo]=useState(defaultTo);
  const [cashView,setCashView]=useState(false);
  const [docs,setDocs]=useState([]);
  const [lines,setLines]=useState([]);
  const [deals,setDeals]=useState([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [search,setSearch]=useState("");
  const [selectedDeal,setSelectedDeal]=useState("");
  const [refresh,setRefresh]=useState(0);

  useEffect(()=>{let live=true; (async()=>{
    setLoading(true);setError("");
    try {
      const allDocs=[]; const size=1000;
      for(let offset=0;;offset+=size){
        const {data,error}=await supabase.from("xero_documents").select("id,document_type,document_number,reference,status,contact_name,document_date,due_date,fully_paid_on_date,sub_total,total_tax,total,amount_due,amount_paid,currency_code,raw_data").in("document_type",["ACCREC","ACCPAY","PURCHASEORDER"]).order("document_date",{ascending:false}).range(offset,offset+size-1);
        if(error) throw error; allDocs.push(...(data||[])); if(!data||data.length<size)break;
      }
      const allLines=[]; const ids=allDocs.map(x=>x.id);
      for(let i=0;i<ids.length;i+=100){
        const {data,error}=await supabase.from("xero_document_lines").select("id,document_id,deal_id,description,item_code,quantity,unit_amount,line_amount,account_code,tax_amount,tracking_categories").in("document_id",ids.slice(i,i+100));
        if(error) throw error; allLines.push(...(data||[]));
      }
      const allDeals=[];for(let offset=0;;offset+=size){const {data,error}=await supabase.from("deals").select("id,contract_number,customer_name,postcode,product,net_value,salesperson_name,branch,sale_date").order("sale_date",{ascending:false}).range(offset,offset+size-1);if(error)throw error;allDeals.push(...(data||[]));if(!data||data.length<size)break;}
      if(live){setDocs(allDocs);setLines(allLines);setDeals(allDeals);}
    }catch(e){if(live)setError(e?.message||"Unable to load Xero reporting data.");}
    finally{if(live)setLoading(false);}
  })();return()=>{live=false}},[refresh]);

  const validDocs=useMemo(()=>docs.filter(d=>!excluded.includes(String(d.status||"").toUpperCase())),[docs]);
  const docMap=useMemo(()=>new Map(validDocs.map(d=>[d.id,d])),[validDocs]);
  const inPeriod=d=>{const date=d.document_date;return date&&date>=from&&date<=to;};
  const periodDocs=validDocs.filter(inPeriod);
  const periodLines=lines.filter(l=>docMap.has(l.document_id)&&inPeriod(docMap.get(l.document_id)));
  const salesDocs=periodDocs.filter(d=>d.document_type==="ACCREC");
  const billDocs=periodDocs.filter(d=>d.document_type==="ACCPAY");
  const sumLines=(type)=>periodLines.filter(l=>docMap.get(l.document_id)?.document_type===type).reduce((s,l)=>s+Number(l.line_amount||0),0);
  const revenue=sumLines("ACCREC"), costs=sumLines("ACCPAY"), gross=revenue-costs;
  const cashCollected=salesDocs.reduce((s,d)=>s+Math.max(0,Number(d.amount_paid||0)),0);
  const cashPaid=billDocs.reduce((s,d)=>s+Math.max(0,Number(d.amount_paid||0)),0);
  const profitRows=useMemo(()=>{
    const groups=new Map();
    periodLines.filter(l=>["ACCREC","ACCPAY"].includes(docMap.get(l.document_id)?.document_type)).forEach(l=>{
      const d=docMap.get(l.document_id), type=d.document_type, code=l.account_code||"No nominal code";
      const key=type+"|"+code;const r=groups.get(key)||{type,code,amount:0,lines:0};
      r.amount+=Number(l.line_amount||0);r.lines++;groups.set(key,r);
    });
    return [...groups.values()].sort((a,b)=>a.type.localeCompare(b.type)||b.amount-a.amount);
  },[periodLines,docMap]);
  const dealRows=useMemo(()=>{
    const map=new Map(deals.map(d=>[d.id,{...d,revenue:0,billedCosts:0,orderedCosts:0,invoiceCount:0,billCount:0}]));
    lines.forEach(l=>{const d=docMap.get(l.document_id);if(!d||!l.deal_id||!map.has(l.deal_id))return;const row=map.get(l.deal_id);const amount=Number(l.line_amount||0);
      if(d.document_type==="ACCREC"){row.revenue+=amount;row.invoiceCount++;}
      if(d.document_type==="ACCPAY"){row.billedCosts+=amount;row.billCount++;}
      if(d.document_type==="PURCHASEORDER"&&!excluded.includes(String(d.status||"").toUpperCase()))row.orderedCosts+=amount;
    });
    return [...map.values()].filter(d=>d.revenue||d.billedCosts||d.orderedCosts).map(d=>({...d,profit:d.revenue-d.billedCosts,margin:d.revenue?((d.revenue-d.billedCosts)/d.revenue)*100:null})).sort((a,b)=>b.profit-a.profit);
  },[deals,lines,docMap]);
  const filteredDeals=dealRows.filter(d=>[d.customer_name,d.contract_number,d.postcode,d.product].join(" ").toLowerCase().includes(search.toLowerCase()));
  const chosenDeal=dealRows.find(d=>d.id===selectedDeal)||filteredDeals[0];
  const supplierRows=useMemo(()=>{const m=new Map();periodLines.filter(l=>docMap.get(l.document_id)?.document_type==="ACCPAY").forEach(l=>{const name=docMap.get(l.document_id)?.contact_name||"Unknown supplier";const r=m.get(name)||{name,spend:0,lines:0};r.spend+=Number(l.line_amount||0);r.lines++;m.set(name,r)});return [...m.values()].sort((a,b)=>b.spend-a.spend)},[periodLines,docMap]);
  const productRows=useMemo(()=>{const m=new Map();periodLines.filter(l=>docMap.get(l.document_id)?.document_type==="ACCPAY").forEach(l=>{const k=(l.item_code||l.description||"Unspecified").toLowerCase();const r=m.get(k)||{product:l.description||l.item_code||"Unspecified",supplier:docMap.get(l.document_id)?.contact_name||"Unknown",quantity:0,cost:0,count:0};r.quantity+=Number(l.quantity||0);r.cost+=Number(l.line_amount||0);r.count++;m.set(k,r)});return [...m.values()].sort((a,b)=>b.cost-a.cost)},[periodLines,docMap]);
  const departmentRows=useMemo(()=>{const m=new Map();periodLines.filter(l=>["ACCREC","ACCPAY"].includes(docMap.get(l.document_id)?.document_type)).forEach(l=>{const category=Array.isArray(l.tracking_categories)?l.tracking_categories.map(x=>x.option||x.name||"").filter(Boolean).join(" / "):"Uncategorised";const k=category||"Uncategorised";const r=m.get(k)||{name:k,revenue:0,cost:0};if(docMap.get(l.document_id)?.document_type==="ACCREC")r.revenue+=Number(l.line_amount||0);else r.cost+=Number(l.line_amount||0);m.set(k,r)});return [...m.values()].map(r=>({...r,profit:r.revenue-r.cost})).sort((a,b)=>b.profit-a.profit)},[periodLines,docMap]);
  const cashMode=section==="cashflow";
  const fmtPct=n=>Number.isFinite(n)?n.toFixed(1)+"%":"—";
  const tabs=[["overview","Overview"],["profit-loss","Profit & Loss"],["cashflow","Cashflow"],["jobs","Job Profitability"],["products","Product Performance"],["departments","Department Performance"],["suppliers","Supplier Analysis"]];
  const table=(headers,rows)=> <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{headers.map(h=><th key={h} className="text-left p-3 border-b font-semibold text-gray-500">{h}</th>)}</tr></thead><tbody>{rows.length?rows.map((r,i)=><tr key={i} className="border-b">{r.map((v,j)=><td key={j} className="p-3">{v}</td>)}</tr>):<tr><td className="p-4 text-gray-500" colSpan={headers.length}>No records in this period.</td></tr>}</tbody></table></div>;
  const card=(label,value,sub)=> <div className="rounded-xl border bg-white p-4 shadow-sm"><div className="text-sm text-gray-500">{label}</div><div className="text-2xl font-semibold mt-1">{money(value)}</div>{sub&&<div className="text-xs text-gray-500 mt-1">{sub}</div>}</div>;
  return <section className="p-5 space-y-5">
    <DigitalPageHeader title="Xero Management Reports" subtitle="Management reporting from imported Xero invoices, bills and purchase orders."/>
    <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4">
      <label className="text-sm">From<input type="date" value={from} onChange={e=>setFrom(e.target.value)} className="block border rounded-lg p-2 mt-1"/></label>
      <label className="text-sm">To<input type="date" value={to} onChange={e=>setTo(e.target.value)} className="block border rounded-lg p-2 mt-1"/></label>
      <button onClick={()=>setRefresh(x=>x+1)} className="px-4 py-2 rounded-lg bg-slate-900 text-white">Refresh Xero data</button>
      <span className="text-xs text-gray-500 ml-auto">Accrual reporting · GBP · Excluding VAT</span>
    </div>
    <div className="flex gap-2 overflow-x-auto pb-1">{tabs.map(([id,label])=><button key={id} onClick={()=>setSection(id)} className={`px-3 py-2 rounded-lg whitespace-nowrap text-sm ${section===id?"bg-slate-900 text-white":"bg-gray-100 text-gray-700"}`}>{label}</button>)}</div>
    {error&&<div className="rounded-lg bg-red-50 text-red-700 p-3">{error}</div>}
    {loading?<div className="p-10 text-center text-gray-500">Loading Xero financial data…</div>:<>
      {section==="overview"&&<>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">{card("Revenue",revenue)}{card("Billed costs",costs)}{card("Gross profit",gross,fmtPct(revenue?gross/revenue*100:NaN)+" gross margin")}{card("Purchase orders raised",periodLines.filter(l=>docMap.get(l.document_id)?.document_type==="PURCHASEORDER").reduce((s,l)=>s+Number(l.line_amount||0),0),"Committed costs — not included in P&L")}</div>
        <div className="rounded-xl border bg-white p-4"><h3 className="font-semibold mb-2">Profit & loss summary</h3>{table(["Measure","Amount"],[["Revenue",money(revenue)],["Cost of sales / supplier bills",money(costs)],["Gross profit",money(gross)],["Gross margin",fmtPct(revenue?gross/revenue*100:NaN)]])}</div>
        <p className="text-sm text-gray-500">This first version calculates revenue and supplier costs from imported invoice and bill lines. Overheads and operating profit require the complete Xero nominal ledger / trial balance import.</p>
      </>}
      {section==="profit-loss"&&<><div className="grid grid-cols-1 md:grid-cols-3 gap-3">{card("Revenue",revenue)}{card("Supplier costs",costs)}{card("Gross profit",gross)}</div><div className="rounded-xl border bg-white p-4"><h3 className="font-semibold mb-2">Nominal code breakdown</h3>{table(["Document type","Nominal code","Lines","Net amount"],profitRows.map(r=>[r.type==="ACCREC"?"Sales invoices":"Supplier bills",r.code,r.lines,money(r.amount)]))}</div><p className="text-sm text-gray-500">Operating profit and net profit will be added once the Xero chart of accounts and full nominal ledger balances are imported. This is not yet a complete statutory Profit & Loss.</p></>}
      {section==="cashflow"&&<><div className="grid grid-cols-1 md:grid-cols-3 gap-3">{card("Cash received (recorded paid)",cashCollected)}{card("Cash paid (recorded paid)",cashPaid)}{card("Net cash movement",cashCollected-cashPaid)}</div><div className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Cashflow data coverage</h3><p className="text-sm text-gray-600 mt-2">Based on the amount_paid field on imported Xero invoices and bills. The current import does not contain individual payment transactions or payment dates for partial payments, so this is a recorded-paid summary, not a fully date-accurate cashflow statement. We should import Xero Payments and Bank Transactions to complete this view.</p></div>{table(["Type","Documents","Amount recorded paid"],[["Customer invoices",salesDocs.length,money(cashCollected)],["Supplier bills",billDocs.length,money(cashPaid)]])}</>}
      {section==="jobs"&&<><div className="flex flex-wrap gap-3 items-center"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customer, contract or postcode" className="border rounded-lg p-2 min-w-64"/><span className="text-sm text-gray-500">{filteredDeals.length} jobs with allocated Xero lines</span></div><div className="rounded-xl border bg-white">{table(["Job","Revenue","Billed costs","Gross profit","Margin","PO value"],filteredDeals.map(d=>[<button className="text-blue-700 underline text-left" onClick={()=>setSelectedDeal(d.id)}>{d.contract_number||d.customer_name||"View job"}</button>,money(d.revenue),money(d.billedCosts),money(d.profit),fmtPct(d.margin),money(d.orderedCosts)]))}</div>{chosenDeal&&<div className="rounded-xl border bg-white p-4 space-y-3"><div className="flex justify-between items-start"><div><h3 className="font-semibold">{chosenDeal.customer_name} · {chosenDeal.contract_number}</h3><p className="text-sm text-gray-500">{chosenDeal.postcode} · {chosenDeal.product||"Product not specified"}</p></div>{onSelectDeal&&<button className="text-sm text-blue-700 underline" onClick={()=>onSelectDeal(chosenDeal)}>Open CRM deal</button>}</div><div className="grid grid-cols-2 md:grid-cols-4 gap-3">{card("Invoiced revenue",chosenDeal.revenue)}{card("Supplier bills",chosenDeal.billedCosts)}{card("Gross profit",chosenDeal.profit)}{card("Purchase orders",chosenDeal.orderedCosts,"Committed value, not actual cost")}</div><p className="text-xs text-gray-500">Only Xero lines explicitly allocated to this deal are included. Unallocated costs are excluded.</p></div>}</>}
      {section==="products"&&<div className="rounded-xl border bg-white p-4"><h3 className="font-semibold mb-2">Supplier bill spend by product</h3>{table(["Product / item","Supplier","Line count","Quantity","Cost ex VAT"],productRows.map(r=>[r.product,r.supplier,r.count,r.quantity,money(r.cost)]))}</div>}
      {section==="departments"&&<div className="rounded-xl border bg-white p-4"><h3 className="font-semibold mb-2">Tracking category performance</h3>{table(["Tracking category","Revenue","Costs","Contribution"],departmentRows.map(r=>[r.name,money(r.revenue),money(r.cost),money(r.profit)]))}<p className="text-xs text-gray-500 mt-3">Department reporting uses Xero tracking categories on invoice and bill lines. Lines without tracking categories appear as Uncategorised.</p></div>}
      {section==="suppliers"&&<div className="rounded-xl border bg-white p-4"><h3 className="font-semibold mb-2">Supplier spend</h3>{table(["Supplier","Bill lines","Spend ex VAT"],supplierRows.map(r=>[r.name,r.lines,money(r.spend)]))}</div>}
    </>}
  </section>;
}
