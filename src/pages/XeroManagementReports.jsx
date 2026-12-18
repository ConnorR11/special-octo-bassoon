import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import DigitalPageHeader from "../components/DigitalPageHeader";

const money = value => new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP",maximumFractionDigits:0}).format(Number(value||0));
const dateISO = d => d.toISOString().slice(0,10);
const today = new Date();

const defaultFrom = dateISO(new Date(today.getFullYear(),0,1));
const defaultTo = dateISO(today);
const excluded = ["DELETED","VOIDED","DRAFT"];
const isAdminFeeLine = line => String(line.account_code || "").trim().toUpperCase() === "4100" || /^admin\s*fee(s)?$/i.test(String(line.description || "").trim());

export default function XeroManagementReports({onSelectDeal}) {
  const [section,setSection]=useState("profit-loss");
  const [from,setFrom]=useState(defaultFrom);
  const [to,setTo]=useState(defaultTo);
  const [docs,setDocs]=useState([]);
  const [nominalCodes,setNominalCodes]=useState({});
  const [nominalRows,setNominalRows]=useState([]);
  const [nominalSearch,setNominalSearch]=useState("");
  const [savingCode,setSavingCode]=useState("");
  const [lines,setLines]=useState([]);
  const [deals,setDeals]=useState([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [search,setSearch]=useState("");
  const [selectedDeal,setSelectedDeal]=useState("");
  const [allocationSearch,setAllocationSearch]=useState("");
  const [allocationDealId,setAllocationDealId]=useState("");
  const [allocationSaving,setAllocationSaving]=useState("");
  const [autoAllocatingRevenue,setAutoAllocatingRevenue]=useState(false);
  const [autoAllocationResult,setAutoAllocationResult]=useState(null);
  const [refresh,setRefresh]=useState(0);

  const [profitLossRows,setProfitLossRows]=useState([]);
  const [expandedProfitLoss,setExpandedProfitLoss]=useState({});
  const [fullDataLoaded,setFullDataLoaded]=useState(false);
  const [lastFullRefresh,setLastFullRefresh]=useState(-1);

  useEffect(()=>{let live=true; (async()=>{
    setLoading(true);setError("");
    try {
      const {data:nominalRows,error:nominalError}=await supabase.from("xero_nominal_codes").select("code,name,category");
      if(nominalError) throw nominalError;
      if(live){setNominalCodes(Object.fromEntries((nominalRows||[]).map(row=>[String(row.code),row.name])));setNominalRows(nominalRows||[]);}
      if(section==="allocate-lines"){
        if(live){setDocs([]);setLines([]);setDeals([]);setFullDataLoaded(false);}
      } else if(section==="profit-loss"){
        const {data,error}=await supabase.from("xero_profit_loss_yearly").select("financial_year,section_key,category,amount,line_count,nominal_code,nominal_name").order("financial_year").order("section_key").order("category");
        if(error) throw error;
        if(live){setProfitLossRows(data||[]);}
      } else if(section==="jobs"){
        // Job profitability only needs documents in the selected period and the deals
        // referenced by their invoice/bill lines. Avoid downloading the entire Xero history.
        const {data:periodDocuments,error:periodError}=await supabase
          .from("xero_documents")
          .select("id,document_type,document_number,reference,status,contact_name,document_date,due_date,fully_paid_on_date,sub_total,total_tax,total,amount_due,amount_paid,currency_code,raw_data")
          .in("document_type",["ACCREC","ACCRECCREDIT","ACCPAY"])
          .gte("document_date",from).lte("document_date",to)
          .not("status","in","(DELETED,VOIDED,DRAFT)");
        if(periodError) throw periodError;
        const periodIds=(periodDocuments||[]).map(doc=>doc.id);
        const periodLines=[];
        for(let i=0;i<periodIds.length;i+=100){
          const {data,error}=await supabase.from("xero_document_lines")
            .select("id,document_id,deal_id,description,item_code,quantity,unit_amount,line_amount,account_code,tax_amount,tracking_categories")
            .in("document_id",periodIds.slice(i,i+100));
          if(error) throw error; periodLines.push(...(data||[]));
        }
        const linkedDealIds=[...new Set(periodLines.map(line=>line.deal_id).filter(Boolean))];
        const creditReferences=[...new Set((periodDocuments||[]).filter(doc=>doc.document_type==="ACCRECCREDIT").map(doc=>String(doc.reference||"").trim()).filter(Boolean))];
        const dealRows=[];
        for(let i=0;i<linkedDealIds.length;i+=200){
          const {data,error}=await supabase.from("deals").select("id,contract_number,customer_name,postcode,product,net_value,salesperson_name,branch,sale_date,pipedrive_stage").in("id",linkedDealIds.slice(i,i+200));
          if(error) throw error; dealRows.push(...(data||[]));
        }
        if(creditReferences.length){
          for(let i=0;i<creditReferences.length;i+=200){
            const {data,error}=await supabase.from("deals").select("id,contract_number,customer_name,postcode,product,net_value,salesperson_name,branch,sale_date").in("contract_number",creditReferences.slice(i,i+200));
            if(error) throw error;
            for(const deal of data||[]) if(!dealRows.some(existing=>existing.id===deal.id)) dealRows.push(deal);
          }
        }
        if(live){setDocs(periodDocuments||[]);setLines(periodLines);setDeals(dealRows);}
      } else if(!fullDataLoaded || lastFullRefresh!==refresh){
        const allDocs=[]; const size=1000;
        for(let offset=0;;offset+=size){
          const {data,error}=await supabase.from("xero_documents").select("id,document_type,document_number,reference,status,contact_name,document_date,due_date,fully_paid_on_date,sub_total,total_tax,total,amount_due,amount_paid,currency_code,raw_data").in("document_type",["ACCREC","ACCRECCREDIT","ACCPAY","ACCPAYCREDIT","PURCHASEORDER"]).order("document_date",{ascending:false}).range(offset,offset+size-1);
          if(error) throw error; allDocs.push(...(data||[])); if(!data||data.length<size)break;
        }
        const allLines=[]; const ids=allDocs.map(x=>x.id);
        for(let i=0;i<ids.length;i+=100){
          const {data,error}=await supabase.from("xero_document_lines").select("id,document_id,deal_id,description,item_code,quantity,unit_amount,line_amount,account_code,tax_amount,tracking_categories").in("document_id",ids.slice(i,i+100));
          if(error) throw error; allLines.push(...(data||[]));
        }
        const allDeals=[];for(let offset=0;;offset+=size){const {data,error}=await supabase.from("deals").select("id,contract_number,customer_name,postcode,product,net_value,salesperson_name,branch,sale_date,pipedrive_stage").order("sale_date",{ascending:false}).range(offset,offset+size-1);if(error)throw error;allDeals.push(...(data||[]));if(!data||data.length<size)break;}
        if(live){setDocs(allDocs);setLines(allLines);setDeals(allDeals);setFullDataLoaded(true);setLastFullRefresh(refresh);}
      }
    }catch(e){if(live)setError(e?.message||"Unable to load Xero reporting data.");}
    finally{if(live)setLoading(false);}
  })();return()=>{live=false}},[refresh,section]);

  const validDocs=useMemo(()=>docs.filter(d=>!excluded.includes(String(d.status||"").trim().toUpperCase())),[docs]);
  const docMap=useMemo(()=>new Map(validDocs.map(d=>[d.id,d])),[validDocs]);
  const inPeriod=d=>{const date=d.document_date;return date&&date>=from&&date<=to;};
  const periodDocs=validDocs.filter(inPeriod);
  const periodLines=lines.filter(l=>docMap.has(l.document_id)&&inPeriod(docMap.get(l.document_id)));
  const salesDocs=periodDocs.filter(d=>d.document_type==="ACCREC");
  const billDocs=periodDocs.filter(d=>d.document_type==="ACCPAY");
  const sumLines=(type)=>periodLines.filter(l=>docMap.get(l.document_id)?.document_type===type&&!isAdminFeeLine(l)).reduce((s,l)=>s+Number(l.line_amount||0),0);
  const revenue=sumLines("ACCREC"), costs=sumLines("ACCPAY"), gross=revenue-costs;
  const cashCollected=salesDocs.reduce((s,d)=>s+Math.max(0,Number(d.amount_paid||0)),0);
  const cashPaid=billDocs.reduce((s,d)=>s+Math.max(0,Number(d.amount_paid||0)),0);
  const profitLoss=useMemo(()=>{
    const years=[2024,2025,2026];
    const totals={turnover:new Map(),costOfSales:new Map(),adminCosts:new Map(),otherIncome:new Map()};
    const sums={}; years.forEach(year=>sums[year]={turnover:0,costOfSales:0,adminCosts:0,otherIncome:0});
    profitLossRows.forEach(row=>{
      const year=Number(row.financial_year);
      if(!years.includes(year)||!totals[row.section_key])return;
      const amount=Number(row.amount||0);
      const group=totals[row.section_key].get(row.category)||{category:row.category,byYear:{2024:0,2025:0,2026:0},nominals:new Map()};
      group.byYear[year]+=amount;
      const nominalKey=String(row.nominal_code||"Unassigned")+"|"+String(row.nominal_name||"Unknown nominal account");
      const nominal=group.nominals.get(nominalKey)||{code:row.nominal_code||"—",name:row.nominal_name||"Unknown nominal account",byYear:{2024:0,2025:0,2026:0}};
      nominal.byYear[year]+=amount;
      group.nominals.set(nominalKey,nominal);
      totals[row.section_key].set(row.category,group);
      sums[year][row.section_key]+=amount;
    });
    years.forEach(year=>{sums[year].grossProfit=sums[year].turnover-sums[year].costOfSales;sums[year].operatingProfit=sums[year].grossProfit-sums[year].adminCosts;});
    return {years,totals,sums};
  },[profitLossRows]);
  const jobCostCategories=["Survey","Product","Plastics","Fitter","Paperwork","Finance","Hotel","Sales","Marketing","Fixed"];
  const categories=["Turnover","Other Income",...jobCostCategories];
  const dealRows=useMemo(()=>{
    const map=new Map(deals.map(d=>[d.id,{...d,revenue:0,directCosts:0,billedCosts:0,invoiceCount:0,billCount:0,hasRevenueInPeriod:false,allocatedInvoiceBillLineCount:0,categoryCosts:Object.fromEntries(jobCostCategories.map(category=>[category,0]))}]));
    const categoryByCode=Object.fromEntries(nominalRows.map(row=>[String(row.code),String(row.category||"")]));
    let fixedCostPool=0;
    let marketingCostPool=0;
    const dealByContract=new Map(deals.map(deal=>[String(deal.contract_number||"").trim().toUpperCase(),deal]));
    lines.forEach(line=>{
      const doc=docMap.get(line.document_id);
      if(!doc||!["ACCREC","ACCRECCREDIT","ACCPAY"].includes(doc.document_type)||!inPeriod(doc)||isAdminFeeLine(line))return;
      const amount=Number(line.line_amount||0);
      const category=categoryByCode[String(line.account_code||"")];
      if(doc.document_type==="ACCRECCREDIT"){
        if(category!=="Turnover")return;
        const creditDeal=line.deal_id?map.get(line.deal_id):dealByContract.get(String(doc.reference||"").trim().toUpperCase());
        if(creditDeal){creditDeal.revenue-=amount;creditDeal.hasRevenueInPeriod=true;}
        return;
      }
      if(doc.document_type==="ACCPAY"&&category==="Fixed"){
        fixedCostPool+=amount;
        return;
      }
      if(doc.document_type==="ACCPAY"&&category==="Marketing"){
        marketingCostPool+=amount;
        return;
      }
      if(!line.deal_id||!map.has(line.deal_id))return;
      const row=map.get(line.deal_id);
      row.allocatedInvoiceBillLineCount++;
      if(doc.document_type==="ACCREC"){
        if(category==="Turnover"){
          row.revenue+=amount;
          row.hasRevenueInPeriod=true;
        }
        row.invoiceCount++;
      }else{
        if(jobCostCategories.includes(category)){
          row.categoryCosts[category]+=amount;
          row.directCosts+=amount;
        }
        row.billCount++;
      }
    });
    const qualifyingDeals=[...map.values()].filter(deal=>deal.hasRevenueInPeriod);
    const totalQualifyingRevenue=qualifyingDeals.reduce((sum,deal)=>sum+Math.max(0,deal.revenue),0);
    return qualifyingDeals.map(deal=>{
      const revenueShare=totalQualifyingRevenue>0?Math.max(0,deal.revenue)/totalQualifyingRevenue:0;
      const fixedAllocation=fixedCostPool*revenueShare;
      const marketingAllocation=marketingCostPool*revenueShare;
      const categoryCosts={...deal.categoryCosts,Fixed:fixedAllocation,Marketing:marketingAllocation};
      const billedCosts=deal.directCosts+fixedAllocation+marketingAllocation;
      const profit=deal.revenue-billedCosts;
      return {...deal,categoryCosts,fixedCostPool,marketingCostPool,revenueShare,fixedAllocation,marketingAllocation,billedCosts,profit,margin:deal.revenue?(profit/deal.revenue)*100:null};
    }).sort((a,b)=>b.profit-a.profit);
  },[deals,lines,docMap,nominalRows,from,to]);
  const jobTypeRows=useMemo(()=>{
    const grouped=new Map();
    dealRows.forEach(deal=>{
      const type=String(deal.product||"Unspecified").trim()||"Unspecified";
      const row=grouped.get(type)||{type,count:0,revenue:0,categoryCosts:Object.fromEntries(jobCostCategories.map(category=>[category,0])),profit:0};
      row.count++;
      row.revenue+=deal.revenue||0;
      jobCostCategories.forEach(category=>{row.categoryCosts[category]+=deal.categoryCosts?.[category]||0;});
      row.profit+=deal.profit||0;
      grouped.set(type,row);
    });
    return [...grouped.values()].map(row=>({
      ...row,
      revenue:row.revenue/row.count,
      categoryCosts:Object.fromEntries(jobCostCategories.map(category=>[category,row.categoryCosts[category]/row.count])),
      profit:row.profit/row.count
    })).sort((a,b)=>b.count-a.count);
  },[dealRows]);
  const filteredJobTypes=jobTypeRows.filter(row=>row.type.toLowerCase().includes(search.toLowerCase()));
  const filteredDeals=dealRows.filter(d=>[d.customer_name,d.contract_number,d.postcode,d.product].join(" ").toLowerCase().includes(search.toLowerCase()));
  const chosenDeal=dealRows.find(d=>d.id===selectedDeal)||filteredDeals[0];
  const supplierRows=useMemo(()=>{const m=new Map();periodLines.filter(l=>docMap.get(l.document_id)?.document_type==="ACCPAY").forEach(l=>{const name=docMap.get(l.document_id)?.contact_name||"Unknown supplier";const r=m.get(name)||{name,spend:0,lines:0};r.spend+=Number(l.line_amount||0);r.lines++;m.set(name,r)});return [...m.values()].sort((a,b)=>b.spend-a.spend)},[periodLines,docMap]);
  const productRows=useMemo(()=>{const m=new Map();periodLines.filter(l=>docMap.get(l.document_id)?.document_type==="ACCPAY").forEach(l=>{const k=(l.item_code||l.description||"Unspecified").toLowerCase();const r=m.get(k)||{product:l.description||l.item_code||"Unspecified",supplier:docMap.get(l.document_id)?.contact_name||"Unknown",quantity:0,cost:0,count:0};r.quantity+=Number(l.quantity||0);r.cost+=Number(l.line_amount||0);r.count++;m.set(k,r)});return [...m.values()].sort((a,b)=>b.cost-a.cost)},[periodLines,docMap]);
  const departmentRows=useMemo(()=>{const m=new Map();periodLines.filter(l=>["ACCREC","ACCPAY"].includes(docMap.get(l.document_id)?.document_type)).forEach(l=>{const category=Array.isArray(l.tracking_categories)?l.tracking_categories.map(x=>x.option||x.name||"").filter(Boolean).join(" / "):"Uncategorised";const k=category||"Uncategorised";const r=m.get(k)||{name:k,revenue:0,cost:0};if(docMap.get(l.document_id)?.document_type==="ACCREC")r.revenue+=Number(l.line_amount||0);else r.cost+=Number(l.line_amount||0);m.set(k,r)});return [...m.values()].map(r=>({...r,profit:r.revenue-r.cost})).sort((a,b)=>b.profit-a.profit)},[periodLines,docMap]);
  const [missingType,setMissingType]=useState("invoices");
  const invoiceMissingCategories=["Turnover","Admin Fees"];
  const billMissingCategories=jobCostCategories;
  const categoryByCode=Object.fromEntries(nominalRows.map(row=>[String(row.code),String(row.category||"")]));
  const missingRows=useMemo(()=>{
    const rows=deals.map(deal=>{
      const attachedInvoices=new Set();
      const unpaidInvoices=new Set();
      const attachedBills=new Set();
      lines.forEach(line=>{
        if(line.deal_id!==deal.id)return;
        const doc=docMap.get(line.document_id);
        if(!doc)return;
        const category=categoryByCode[String(line.account_code||"")];
        if(doc.document_type==="ACCREC"){
          const invoiceCategory=(isAdminFeeLine(line)||category==="Admin Fees")?"Admin Fees":category==="Turnover"?"Turnover":null;
          if(invoiceCategory){
            attachedInvoices.add(invoiceCategory);
            const unpaid=String(doc.status||"").toUpperCase()!=="PAID"&&Number(doc.amount_due||0)>0.01;
            if(unpaid)unpaidInvoices.add(invoiceCategory);
          }
        }
        if(doc.document_type==="ACCPAY"&&!isAdminFeeLine(line)&&jobCostCategories.includes(category)){
          attachedBills.add(category);
        }
      });
      const missingInvoices=invoiceMissingCategories.filter(category=>!attachedInvoices.has(category));
      const invoiceIssues=[
        ...missingInvoices.map(category=>({category,status:"Missing"})),
        ...[...unpaidInvoices].filter(category=>!missingInvoices.includes(category)).map(category=>({category,status:"Unpaid"}))
      ];
      return {
        ...deal,
        missingInvoices,
        unpaidInvoices:[...unpaidInvoices],
        invoiceIssues,
        missingBills:billMissingCategories.filter(category=>!attachedBills.has(category))
      };
    });
    return {
      invoices:rows.filter(deal=>deal.invoiceIssues.length>0).sort((a,b)=>b.invoiceIssues.length-a.invoiceIssues.length||String(a.contract_number||"").localeCompare(String(b.contract_number||""))),
      bills:rows.filter(deal=>deal.missingBills.length>0).sort((a,b)=>a.missingBills.length-b.missingBills.length||String(a.contract_number||"").localeCompare(String(b.contract_number||"")))
    };
  },[deals,lines,docMap,nominalRows]);
  const filteredMissingDeals=(missingRows[missingType]||[]).filter(d=>[d.customer_name,d.contract_number,d.postcode,d.product].join(" ").toLowerCase().includes(search.toLowerCase()));
  const cancelledDeclinedBills=useMemo(()=>{
    const dealMap=new Map(deals.map(deal=>[deal.id,deal]));
    const grouped=new Map();
    lines.forEach(line=>{
      if(!line.deal_id)return;
      const deal=dealMap.get(line.deal_id);
      if(!deal||!["customer cancelled","decline"].includes(String(deal.pipedrive_stage||"").trim().toLowerCase()))return;
      const doc=docMap.get(line.document_id);
      if(!doc||doc.document_type!=="ACCPAY"||excluded.includes(String(doc.status||"").trim().toUpperCase()))return;
      const key=deal.id+"|"+doc.id;
      const row=grouped.get(key)||{deal,doc,amount:0,lineCount:0};
      row.amount+=Number(line.line_amount||0);
      row.lineCount++;
      grouped.set(key,row);
    });
    return [...grouped.values()].sort((a,b)=>String(b.doc.document_date||"").localeCompare(String(a.doc.document_date||"")));
  },[deals,lines,docMap]);
  const filteredCancelledDeclinedBills=cancelledDeclinedBills.filter(row=>
    [row.deal.customer_name,row.deal.contract_number,row.deal.postcode,row.doc.contact_name,row.doc.document_number,row.doc.reference]
      .join(" ").toLowerCase().includes(search.toLowerCase())
  );
  const cancelledDeclinedBillTotal=cancelledDeclinedBills.reduce((sum,row)=>sum+row.amount,0);


  const invoiceReconciliationRows=useMemo(()=>{
    const totals=new Map();
    const dealByContract=new Map(deals.map(deal=>[String(deal.contract_number||"").trim().toUpperCase(),deal]));
    lines.forEach(line=>{
      const doc=docMap.get(line.document_id);
      if(!doc)return;
      const category=categoryByCode[String(line.account_code||"")];
      if(category!=="Turnover")return;
      if(doc.document_type==="ACCREC"){
        if(!line.deal_id)return;
        const current=totals.get(line.deal_id)||{value:0,documents:new Map()};
        current.value+=Number(line.line_amount||0);
        current.documents.set(doc.id,doc.document_number||doc.reference||doc.id);
        totals.set(line.deal_id,current);
      }else if(doc.document_type==="ACCRECCREDIT"){
        const dealId=line.deal_id||dealByContract.get(String(doc.reference||"").trim().toUpperCase())?.id;
        if(!dealId)return;
        const current=totals.get(dealId)||{value:0,documents:new Map()};
        current.value-=Number(line.line_amount||0);
        current.documents.set(doc.id,doc.document_number||doc.reference||doc.id);
        totals.set(dealId,current);
      }
    });
    return deals.map(deal=>{
      const invoice=totals.get(deal.id);
      const hasInvoice=!!invoice&&invoice.documents.size>0;
      const invoiceValue=hasInvoice?invoice.value:0;
      const dealValue=Number(deal.net_value||0);
      const variance=invoiceValue-dealValue;
      return {...deal,hasInvoice,invoiceValue,dealValue,variance,invoiceNumbers:hasInvoice?[...invoice.documents.values()].join(", "):""};
    }).filter(deal=>!deal.hasInvoice||Math.abs(deal.variance)>0.01)
      .sort((a,b)=>Number(!a.hasInvoice)-Number(!b.hasInvoice)||Math.abs(b.variance)-Math.abs(a.variance));
  },[deals,lines,docMap,nominalRows]);
  const filteredInvoiceReconciliation=invoiceReconciliationRows.filter(d=>[d.customer_name,d.contract_number,d.postcode,d.product,d.invoiceNumbers].join(" ").toLowerCase().includes(search.toLowerCase()));
  const [allocationMatches,setAllocationMatches]=useState([]);
  const [allocationSearching,setAllocationSearching]=useState(false);
  const [allocationLoading,setAllocationLoading]=useState(false);
  const searchAllocationDeals=async value=>{
    setAllocationSearch(value);setAllocationDealId("");setAllocationMatches([]);
    const term=String(value||"").trim();
    if(term.length<2)return;
    setAllocationSearching(true);
    try{
      const safe=term.replace(/[,%()]/g," ").trim();
      const {data,error}=await supabase.from("deals")
        .select("id,contract_number,customer_name,postcode,product,net_value,salesperson_name,branch,sale_date,pipedrive_stage")
        .or("contract_number.ilike.%"+safe+"%,customer_name.ilike.%"+safe+"%,postcode.ilike.%"+safe+"%")
        .order("sale_date",{ascending:false}).limit(25);
      if(error)throw error;
      setAllocationMatches(data||[]);
    }catch(e){setError(e?.message||"Unable to search CRM deals.");}
    finally{setAllocationSearching(false);}
  };
  const selectAllocationDeal=async deal=>{
    setAllocationDealId(deal.id);setAllocationSearch(deal.contract_number||deal.customer_name||"");
    setAllocationLoading(true);setError("");
    try{
      const {data:linkedLines,error:linkedError}=await supabase.from("xero_document_lines")
        .select("id,document_id,deal_id,description,item_code,quantity,unit_amount,line_amount,account_code,tax_amount,tracking_categories")
        .eq("deal_id",deal.id);
      if(linkedError)throw linkedError;
      const {data:referencedDocs,error:docsError}=await supabase.from("xero_documents")
        .select("id,document_type,document_number,reference,status,contact_name,document_date,due_date,fully_paid_on_date,sub_total,total_tax,total,amount_due,amount_paid,currency_code,raw_data")
        .in("document_type",["ACCREC","ACCRECCREDIT","ACCPAY","ACCPAYCREDIT"])
        .or("reference.ilike.%"+String(deal.contract_number||"").replace(/[,%()]/g," ")+"%,document_number.ilike.%"+String(deal.contract_number||"").replace(/[,%()]/g," ")+"%")
        .order("document_date",{ascending:false}).limit(500);
      if(docsError)throw docsError;
      const docIds=(referencedDocs||[]).map(doc=>doc.id);
      const referencedLines=[];
      for(let i=0;i<docIds.length;i+=100){
        const {data,error}=await supabase.from("xero_document_lines")
          .select("id,document_id,deal_id,description,item_code,quantity,unit_amount,line_amount,account_code,tax_amount,tracking_categories")
          .in("document_id",docIds.slice(i,i+100));
        if(error)throw error;
        referencedLines.push(...(data||[]));
      }
      const mergedLines=new Map();
      [...(linkedLines||[]),...referencedLines].forEach(line=>mergedLines.set(line.id,line));
      const mergedDocs=new Map((referencedDocs||[]).map(doc=>[doc.id,doc]));
      const missingIds=[...new Set((linkedLines||[]).map(line=>line.document_id).filter(id=>!mergedDocs.has(id)))];
      for(let i=0;i<missingIds.length;i+=100){
        const {data,error}=await supabase.from("xero_documents")
          .select("id,document_type,document_number,reference,status,contact_name,document_date,due_date,fully_paid_on_date,sub_total,total_tax,total,amount_due,amount_paid,currency_code,raw_data")
          .in("id",missingIds.slice(i,i+100));
        if(error)throw error;(data||[]).forEach(doc=>mergedDocs.set(doc.id,doc));
      }
      setDeals([deal]);setDocs([...mergedDocs.values()]);setLines([...mergedLines.values()]);
    }catch(e){setError(e?.message||"Unable to load lines for this deal.");}
    finally{setAllocationLoading(false);}
  };

  const exactRevenueInvoiceMatches=useMemo(()=>{
    const byContract=new Map();
    deals.forEach(deal=>{
      const key=String(deal.contract_number||"").trim();
      if(!key)return;
      const list=byContract.get(key)||[];
      list.push(deal);
      byContract.set(key,list);
    });
    return [...docMap.values()].filter(doc=>{
      if(doc.document_type!=="ACCREC")return false;
      const key=String(doc.reference||"").trim();
      return key&&byContract.get(key)?.length===1;
    }).map(doc=>({doc,deal:byContract.get(String(doc.reference||"").trim())[0],lines:lines.filter(line=>line.document_id===doc.id)}))
      .filter(item=>item.lines.some(line=>!line.deal_id));
  },[deals,docMap,lines]);
  const autoAllocateRevenueInvoices=async()=>{
    setAutoAllocatingRevenue(true);setAutoAllocationResult(null);setError("");
    let allocatedLines=0,allocatedInvoices=0,skippedConflicts=0;
    try{
      for(const item of exactRevenueInvoiceMatches){
        if(item.lines.some(line=>line.deal_id&&line.deal_id!==item.deal.id)){skippedConflicts++;continue;}
        const unallocated=item.lines.filter(line=>!line.deal_id);
        if(!unallocated.length)continue;
        const {error:updateError}=await supabase.from("xero_document_lines").update({deal_id:item.deal.id}).eq("document_id",item.doc.id).is("deal_id",null);
        if(updateError)throw updateError;
        allocatedLines+=unallocated.length;
        allocatedInvoices++;
      }
      const matchMap=new Map(exactRevenueInvoiceMatches.map(item=>[item.doc.id,item.deal.id]));
      setLines(current=>current.map(line=>matchMap.has(line.document_id)&&!line.deal_id?{...line,deal_id:matchMap.get(line.document_id)}:line));
      setAutoAllocationResult({allocatedInvoices,allocatedLines,skippedConflicts});
    }catch(e){setError(e?.message||"Unable to automatically allocate matching revenue invoices.");}
    finally{setAutoAllocatingRevenue(false);}
  };
  const allocationDeal=deals.find(deal=>deal.id===allocationDealId);
  const allocationLines=allocationDeal?lines.filter(line=>{
    const doc=docMap.get(line.document_id);
    const includesContract=[line.description,line.item_code,doc?.document_number,doc?.reference,doc?.contact_name]
      .some(value=>String(value||"").toLowerCase().includes(String(allocationDeal.contract_number||"").trim().toLowerCase()));
    return doc&&["ACCREC","ACCRECCREDIT","ACCPAY","ACCPAYCREDIT"].includes(doc.document_type)&&
      (line.deal_id===allocationDealId||( !line.deal_id && allocationDeal.contract_number && includesContract));
  }).map(line=>({...line,doc:docMap.get(line.document_id)})).sort((a,b)=>String(b.doc.document_date||"").localeCompare(String(a.doc.document_date||""))):[];
  const allocateToSelectedDeal=async(line,dealId)=>{
    setAllocationSaving(line.id);setError("");
    try{
      const {error:updateError}=await supabase.from("xero_document_lines").update({deal_id:dealId||null}).eq("id",line.id);
      if(updateError)throw updateError;
      setLines(current=>current.map(item=>item.id===line.id?{...item,deal_id:dealId||null}:item));
    }catch(e){setError(e?.message||"Unable to update line allocation.");}
    finally{setAllocationSaving("");}
  };
  const fmtPct=n=>Number.isFinite(n)?n.toFixed(1)+"%":"—";
  const tabs=[["profit-loss","Profit & Loss"],["cancelled-bills","Cancelled / Declined Bills"],["allocate-lines","Allocate Lines"],["cashflow","Cashflow"],["jobs","Job Profitability"],["invoices-missing","Invoices Missing"],["invoice-check","Invoice Value Check"],["products","Product Performance"],["departments","Department Performance"],["suppliers","Supplier Analysis"],["chart-of-accounts","Chart of Accounts"]];
  const saveNominalCategory=async(code,category)=>{setSavingCode(code);setError("");try{const {error}=await supabase.from("xero_nominal_codes").update({category:category||null}).eq("code",code);if(error)throw error;setNominalRows(rows=>rows.map(row=>row.code===code?{...row,category:category||null}:row));}catch(e){setError(e?.message||"Unable to save nominal code category.");}finally{setSavingCode("");}};
  const filteredNominalRows=nominalRows.filter(row=>(String(row.code)+" "+String(row.name)).toLowerCase().includes(nominalSearch.toLowerCase()));
  const table=(headers,rows)=> <div className="xr-table-wrap"><table className="xr-table"><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.length?rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>):<tr><td className="xr-empty" colSpan={headers.length}>No records in this period.</td></tr>}</tbody></table></div>;
  const card=(label,value,sub)=> <div className="rounded-xl border bg-white p-4 shadow-sm"><div className="xr-muted">{label}</div><div className="text-2xl font-semibold mt-1">{money(value)}</div>{sub&&<div className="text-xs text-gray-500 mt-1">{sub}</div>}</div>;
  return <section className="xero-reports">
    <DigitalPageHeader title="Xero Management Reports" subtitle="Management reporting from imported Xero invoices, bills and purchase orders."/>
    <div className="xr-toolbar">
      <label className="xr-date-label">From<input type="date" value={from} onChange={e=>setFrom(e.target.value)} className="xr-date-input"/></label>
      <label className="xr-date-label">To<input type="date" value={to} onChange={e=>setTo(e.target.value)} className="xr-date-input"/></label>
      <button onClick={()=>setRefresh(x=>x+1)} className="xr-primary-button">Refresh Xero data</button>
      <span className="xr-period-note">Accrual reporting · GBP · Excluding VAT</span>
    </div>
    <div className="xr-tabs">{tabs.map(([id,label])=><button key={id} onClick={()=>setSection(id)} className={`xr-tab ${section===id?"active":""}`}>{label}</button>)}</div>
    {error&&<div className="xr-error">{error}</div>}
    {loading?<div className="xr-loading">Loading Xero financial data…</div>:<>
      {section==="overview"&&<>
        <div className="xr-kpis">{card("Revenue",revenue)}{card("Billed costs",costs)}{card("Gross profit",gross,fmtPct(revenue?gross/revenue*100:NaN)+" gross margin")}{card("Purchase orders raised",periodLines.filter(l=>docMap.get(l.document_id)?.document_type==="PURCHASEORDER").reduce((s,l)=>s+Number(l.line_amount||0),0),"Committed costs — not included in P&L")}</div>
        <div className="xr-panel"><h3 className="font-semibold mb-2">Profit & loss summary</h3>{table(["Measure","Amount"],[["Revenue",money(revenue)],["Cost of sales / supplier bills",money(costs)],["Gross profit",money(gross)],["Gross margin",fmtPct(revenue?gross/revenue*100:NaN)]])}</div>
        <p className="xr-muted">This first version calculates revenue and supplier costs from imported invoice and bill lines. Overheads and operating profit require the complete Xero nominal ledger / trial balance import.</p>
      </>}
      {section==="allocate-lines"&&<>

        <div className="xr-panel">
          <h3 className="font-semibold mb-2">Find a contract</h3>
          <input value={allocationSearch} onChange={e=>searchAllocationDeals(e.target.value)} placeholder="Search contract number, customer or postcode" className="xr-search" style={{width:"min(100%,520px)"}}/>
          {allocationSearch.trim().length>=2&&!allocationDeal&&<div style={{marginTop:8,border:"1px solid #e5e7eb",borderRadius:8,overflow:"hidden",maxWidth:620}}>
            {allocationSearching?<div style={{padding:12}} className="xr-muted">Searching CRM deals…</div>:allocationMatches.length?allocationMatches.map(deal=><button key={deal.id} type="button" onClick={()=>selectAllocationDeal(deal)} style={{display:"block",width:"100%",textAlign:"left",padding:10,border:0,borderBottom:"1px solid #eee",background:"#fff",cursor:"pointer"}}><strong>{deal.contract_number||"No contract"}</strong> · {deal.customer_name||"Unknown customer"} · {deal.postcode||"—"}</button>):<div style={{padding:12}} className="xr-muted">No matching contracts.</div>}
          </div>}
        </div>
        {allocationLoading&&<div className="xr-panel xr-muted">Loading lines for selected deal…</div>}{allocationDeal&&!allocationLoading&&<div className="xr-panel">
          <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:12}}>
            <div><h3 className="font-semibold">{allocationDeal.contract_number} · {allocationDeal.customer_name}</h3><p className="xr-muted">{allocationDeal.postcode||"No postcode"} · {money(allocationDeal.net_value)} CRM net value</p></div>
            <button type="button" className="xr-link-button" onClick={()=>{setAllocationDealId("");setAllocationSearch("");}}>Change contract</button>
          </div>
          <p className="xr-muted xr-note">Showing invoice and supplier bill lines already allocated to this contract, plus unallocated lines where the contract number appears in the line description, item code, document number or reference. Lines allocated to another contract are not shown.</p>
          {table(["Type","Supplier","Document","Date","Status","Description","Nominal code","Amount ex VAT","Allocation"],allocationLines.map(line=>[
            line.doc.document_type==="ACCREC"?"Sales invoice":line.doc.document_type==="ACCRECCREDIT"?"Sales credit note":line.doc.document_type==="ACCPAYCREDIT"?"Supplier credit note":"Supplier bill",
            line.doc.contact_name||"—",
            line.doc.document_number||line.doc.reference||"—",
            line.doc.document_date||"—",
            line.doc.status||"—",
            line.description||line.item_code||"—",
            line.account_code||"—",
            money(["ACCRECCREDIT","ACCPAYCREDIT"].includes(line.doc.document_type)?-Math.abs(Number(line.line_amount)||0):line.line_amount),
            line.deal_id===allocationDealId
              ? <button type="button" className="xr-link-button" disabled={allocationSaving===line.id} onClick={()=>allocateToSelectedDeal(line,null)}>{allocationSaving===line.id?"Saving…":"Allocated · Remove"}</button>
              : <button type="button" className="xr-primary-button" disabled={allocationSaving===line.id} onClick={()=>allocateToSelectedDeal(line,allocationDealId)}>{allocationSaving===line.id?"Saving…":"Allocate to contract"}</button>
          ]))}
        </div>}
      </>}
      {section==="profit-loss"&&<>
        <div className="xr-panel" style={{padding:"28px 30px",maxWidth:1100,margin:"0 auto"}}>
          <h2 style={{fontSize:26,fontWeight:700,marginBottom:4}}>Profit and Loss</h2>
          <div style={{fontSize:14,marginBottom:3}}>Homeshield Scotland Limited</div>
          <div className="xr-muted" style={{marginBottom:34}}>Financial years 2024, 2025 and 2026</div>
          <div role="note" style={{color:"#dc2626",fontWeight:700,fontSize:13,marginTop:-22,marginBottom:22}}>PROVISIONAL FIGURES — These figures are provisional and may be subject to change.</div>
          <table className="xr-table" style={{width:"100%"}}>
            <thead><tr><th style={{textAlign:"left"}}>Account</th>{profitLoss.years.map(year=><React.Fragment key={year}><th style={{textAlign:"right"}}>{year}</th><th style={{textAlign:"right",whiteSpace:"nowrap"}}>% of turnover</th></React.Fragment>)}</tr></thead>
            <tbody>
              {[
                {title:"Turnover",key:"turnover"},
                {title:"Cost of Sales",key:"costOfSales"},
                {title:"Gross Profit",key:"grossProfit",subtotal:true},
                {title:"Administrative Costs",key:"adminCosts"},
                {title:"Operating Profit",key:"operatingProfit",subtotal:true},
                {title:"Other Income",key:"otherIncome"}
              ].map(sectionRow=><React.Fragment key={sectionRow.title}>
                <tr><td colSpan="7" style={{fontWeight:700,borderTop:"1px solid #b8b8b8",paddingTop:sectionRow.subtotal?10:8}}>{sectionRow.title}</td></tr>
                {sectionRow.key in profitLoss.totals&&[...profitLoss.totals[sectionRow.key].values()].sort((a,b)=>a.category.localeCompare(b.category)).map(row=>{
                  const expandKey=sectionRow.key+"|"+row.category;
                  const isExpanded=!!expandedProfitLoss[expandKey];
                  const nominalRows=[...row.nominals.values()].sort((a,b)=>String(a.code).localeCompare(String(b.code),undefined,{numeric:true}));
                  return <React.Fragment key={expandKey}>
                    <tr>
                      <td style={{paddingLeft:24}}>
                        <button type="button" onClick={()=>setExpandedProfitLoss(current=>({...current,[expandKey]:!current[expandKey]}))} aria-expanded={isExpanded} style={{display:"inline-flex",alignItems:"center",gap:7,border:0,background:"transparent",padding:0,cursor:"pointer",font:"inherit",color:"inherit",textAlign:"left"}}>
                          <span style={{display:"inline-flex",width:14,justifyContent:"center",fontSize:12,color:"#64748b"}}>{isExpanded?"▼":"▶"}</span>
                          <span>{row.category}</span>
                          <span style={{fontSize:11,color:"#64748b"}}>({nominalRows.length} nominal codes)</span>
                        </button>
                      </td>
                      {profitLoss.years.map(year=>{const amount=row.byYear[year]||0;const turnover=profitLoss.sums[year].turnover;return <React.Fragment key={year}><td style={{textAlign:"right",fontVariantNumeric:"tabular-nums"}}>{money(amount)}</td><td style={{textAlign:"right",color:"#64748b",fontVariantNumeric:"tabular-nums"}}>{turnover?((amount/turnover)*100).toFixed(1)+"%":"—"}</td></React.Fragment>;})}
                    </tr>
                    {isExpanded&&nominalRows.map(nominal=><tr key={expandKey+"|"+nominal.code+"|"+nominal.name} style={{background:"#f8fafc"}}>
                      <td style={{paddingLeft:58,color:"#475569"}}><span style={{fontVariantNumeric:"tabular-nums",marginRight:8}}>{nominal.code}</span>{nominal.name}</td>
                      {profitLoss.years.map(year=>{const amount=nominal.byYear[year]||0;const turnover=profitLoss.sums[year].turnover;return <React.Fragment key={year}><td style={{textAlign:"right",fontVariantNumeric:"tabular-nums",color:"#475569"}}>{money(amount)}</td><td style={{textAlign:"right",color:"#94a3b8",fontVariantNumeric:"tabular-nums"}}>{turnover?((amount/turnover)*100).toFixed(1)+"%":"—"}</td></React.Fragment>;})}
                    </tr>)}
                  </React.Fragment>;
                })}
                <tr><td style={{fontWeight:700,paddingLeft:24}}>Total {sectionRow.title}</td>{profitLoss.years.map(year=>{const amount=profitLoss.sums[year][sectionRow.key]||0;const turnover=profitLoss.sums[year].turnover;return <React.Fragment key={year}><td style={{textAlign:"right",fontWeight:700}}>{money(amount)}</td><td style={{textAlign:"right",fontWeight:700,color:"#64748b"}}>{turnover?((amount/turnover)*100).toFixed(1)+"%":"—"}</td></React.Fragment>;})}</tr>
              </React.Fragment>)}
            </tbody>
          </table>
          <p className="xr-muted xr-note" style={{marginTop:18}}>This is a CRM-calculated management report using imported sales invoice and supplier bill lines, grouped by the categories assigned in Chart of Accounts. Survey, Product, Plastics, Fitter and Paperwork are treated as Cost of Sales; remaining supplier bill categories are treated as Administrative Costs. Other Income, taxation and adjustments not represented by imported invoices or bills are not included, so Operating Profit is a partial management figure rather than a complete statutory result.</p>
        </div>
      </>}
      {section==="cashflow"&&<><div className="xr-kpis xr-kpis-three">{card("Cash received (recorded paid)",cashCollected)}{card("Cash paid (recorded paid)",cashPaid)}{card("Net cash movement",cashCollected-cashPaid)}</div><div className="xr-panel"><h3 className="font-semibold">Cashflow data coverage</h3><p className="xr-muted xr-note">Based on the amount_paid field on imported Xero invoices and bills. The current import does not contain individual payment transactions or payment dates for partial payments, so this is a recorded-paid summary, not a fully date-accurate cashflow statement. We should import Xero Payments and Bank Transactions to complete this view.</p></div>{table(["Type","Documents","Amount recorded paid"],[["Customer invoices",salesDocs.length,money(cashCollected)],["Supplier bills",billDocs.length,money(cashPaid)]])}</>}
      {section==="jobs"&&(
        <>
          <div className="xr-search-row">
            <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search job type" className="xr-search"/>
            <span className="xr-muted">Average per job · {filteredJobTypes.reduce((sum,row)=>sum+row.count,0).toLocaleString("en-GB")} jobs in selected period</span>
          </div>
          <div className="xr-panel xr-table-panel">
            {table(
              ["Job Type","Jobs","Avg Turnover","Avg Survey","Avg Product","Avg Plastics","Avg Fitter","Avg Paperwork","Avg Finance","Avg Hotel","Avg Sales","Avg Marketing","Avg Fixed","Avg Profit"],
              filteredJobTypes.map(row=>[
                row.type,
                row.count.toLocaleString("en-GB"),
                money(row.revenue),
                ...jobCostCategories.filter(category=>category!=="Fixed").map(category=>money(row.categoryCosts?.[category]||0)),
                money(row.categoryCosts?.Fixed||0),
                money(row.profit)
              ])
            )}
            <p className="xr-muted xr-note">Each figure is the arithmetic average per job of the jobs with allocated Turnover in the selected date range. Direct costs use allocated supplier bill lines; Fixed and Marketing overhead pools are allocated by each job's share of Turnover before averaging. Admin fee lines and purchase orders are excluded.</p>
          </div>
        </>
      )}
      {section==="invoices-missing"&&<>
        <div className="xr-tabs">
          <button onClick={()=>setMissingType("invoices")} className={`xr-tab ${missingType==="invoices"?"active":""}`}>Invoices ({missingRows.invoices.length})</button>
          <button onClick={()=>setMissingType("bills")} className={`xr-tab ${missingType==="bills"?"active":""}`}>Bills ({missingRows.bills.length})</button>
        </div>
        <div className="xr-search-row">
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customer, contract or postcode" className="xr-search"/>
          <span className="xr-muted">{filteredMissingDeals.length} deals with {missingType==="invoices"?"missing or unpaid invoices":"missing supplier bill categories"}</span>
        </div>
        <div className="xr-panel xr-table-panel">
          {table(
            ["Job","Customer","Postcode",missingType==="invoices"?"Missing invoice categories":"Missing bill categories"],
            filteredMissingDeals.map(deal=>[
              <button className="xr-link-button" onClick={()=>onSelectDeal&&onSelectDeal(deal)}>{deal.contract_number||deal.customer_name||"Open job"}</button>,
              deal.customer_name||"—",
              deal.postcode||"—",
              missingType==="invoices"?deal.invoiceIssues.map(issue=>issue.status==="Unpaid"?`${issue.category} (Unpaid)`:issue.category).join(", "):deal.missingBills.join(", ")
            ])
          )}
          <p className="xr-muted xr-note">Invoices shows categories with no allocated sales invoice as Missing, and categories with an outstanding balance on an allocated sales invoice as Unpaid. An invoice is treated as unpaid when its Xero status is not PAID and amount due is greater than 1p. Turnover and Admin Fees are checked separately. Bills checks the ten Job Profitability cost categories against allocated supplier bill lines. This includes all deals regardless of the report date range; purchase orders do not count as bills.</p>
        </div>
      </>}
      {section==="cancelled-bills"&&<>
        <div className="xr-kpis xr-kpis-three">
          {card("Bills attached to cancelled / declined jobs",cancelledDeclinedBills.length)}
          {card("Total supplier bill spend",cancelledDeclinedBillTotal)}
          {card("Affected jobs",new Set(cancelledDeclinedBills.map(row=>row.deal.id)).size)}
        </div>
        <div className="xr-search-row">
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customer, contract, supplier or bill number" className="xr-search"/>
          <span className="xr-muted">{filteredCancelledDeclinedBills.length} bills · sorted newest to oldest</span>
        </div>
        <div className="xr-panel xr-table-panel">
          {table(
            ["Job / Contract","Customer","Deal stage","Supplier","Bill number","Bill date","Bill amount ex VAT","Lines"],
            filteredCancelledDeclinedBills.map(row=>[
              <button className="xr-link-button" onClick={()=>onSelectDeal&&onSelectDeal(row.deal)}>{row.deal.contract_number||row.deal.customer_name||"Open job"}</button>,
              row.deal.customer_name||"—",
              row.deal.pipedrive_stage||"—",
              row.doc.contact_name||"—",
              row.doc.document_number||row.doc.reference||"—",
              row.doc.document_date||"—",
              money(row.amount),
              row.lineCount
            ])
          )}
          <p className="xr-muted xr-note">Shows supplier bills (Xero ACCPAY documents) with at least one bill line allocated to a CRM deal whose current Pipedrive stage is Customer Cancelled or Decline. Values are summed from the allocated bill lines, excluding draft, deleted and voided documents. Each bill is shown once per job.</p>
        </div>
      </>}
      {section==="invoice-check"&&<>
        <div className="xr-search-row">
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customer, contract, postcode or invoice number" className="xr-search"/>
          <span className="xr-muted">{filteredInvoiceReconciliation.length} deals with missing or mismatched invoices</span>
        </div>
        <div className="xr-panel xr-table-panel">
          {table(
            ["Job","Customer","Postcode","CRM deal value","Attached invoice value","Variance","Status","Invoice / credit note number(s)"],
            filteredInvoiceReconciliation.map(deal=>[
              <button className="xr-link-button" onClick={()=>onSelectDeal&&onSelectDeal(deal)}>{deal.contract_number||deal.customer_name||"Open job"}</button>,
              deal.customer_name||"—",
              deal.postcode||"—",
              money(deal.dealValue),
              deal.hasInvoice?money(deal.invoiceValue):"—",
              deal.hasInvoice?money(deal.variance):"—",
              deal.hasInvoice?"Value mismatch":"No invoice attached",
              deal.invoiceNumbers||"—"
            ])
          )}
          <p className="xr-muted xr-note">Compares each deal's net_value with allocated ACCREC Turnover lines, less sales credit note Turnover lines matched to the deal by exact contract reference (or existing line allocation). Admin Fees and all other categories are excluded. Multiple invoices and credit notes are netted together. A variance of more than 1p is flagged. Draft, voided and deleted documents are excluded. This check is not restricted by the report date range.</p>
        </div>
      </>}
      {section==="products"&&<div className="xr-panel"><h3 className="font-semibold mb-2">Supplier bill spend by product</h3>{table(["Product / item","Supplier","Line count","Quantity","Cost ex VAT"],productRows.map(r=>[r.product,r.supplier,r.count,r.quantity,money(r.cost)]))}</div>}
      {section==="departments"&&<div className="xr-panel"><h3 className="font-semibold mb-2">Tracking category performance</h3>{table(["Tracking category","Revenue","Costs","Contribution"],departmentRows.map(r=>[r.name,money(r.revenue),money(r.cost),money(r.profit)]))}<p className="xr-muted xr-note">Department reporting uses Xero tracking categories on invoice and bill lines. Lines without tracking categories appear as Uncategorised.</p></div>}
      {section==="suppliers"&&<div className="xr-panel"><h3 className="font-semibold mb-2">Supplier spend</h3>{table(["Supplier","Bill lines","Spend ex VAT"],supplierRows.map(r=>[r.name,r.lines,money(r.spend)]))}</div>}
      {section==="chart-of-accounts"&&<div className="xr-panel"><div className="flex items-center justify-between gap-3 flex-wrap mb-3"><div><h3 className="font-semibold">Chart of Accounts</h3><p className="xr-muted">Assign a management category to each Xero nominal code. Changes save immediately.</p></div><input value={nominalSearch} onChange={e=>setNominalSearch(e.target.value)} placeholder="Search code or account name" className="xr-search"/></div><div className="xr-table-wrap"><table className="xr-table"><thead><tr><th>Code</th><th>Account name</th><th>Category</th><th>Status</th></tr></thead><tbody>{filteredNominalRows.map(row=><tr key={row.code}><td>{row.code}</td><td>{row.name}</td><td><select value={row.category||""} onChange={e=>saveNominalCategory(row.code,e.target.value)} className="xr-date-input" style={{minWidth:190}}><option value="">Select category…</option>{categories.map(category=><option key={category} value={category}>{category}</option>)}</select></td><td>{savingCode===row.code?"Saving…":row.category?"Categorised":"Needs category"}</td></tr>)}{!filteredNominalRows.length&&<tr><td colSpan="4" className="xr-empty">No nominal codes found.</td></tr>}</tbody></table></div><p className="xr-muted xr-note">{nominalRows.filter(row=>row.category).length} of {nominalRows.length} nominal codes categorised.</p></div>}
    </>}
  </section>;
}
