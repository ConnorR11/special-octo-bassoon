import React, { useEffect, useMemo, useState } from "react"
import { Download, RefreshCw } from "lucide-react"
import * as XLSX from "xlsx"
import { supabase } from "../lib/supabase"
import { useVisibility } from "../context/VisibilityContext"
import { money, formatDate } from "../utils/formatters"

const ADMIN_CODES = new Set(["4100"])
const COMMS_CODES = new Set(["6100"])
const todayISO = new Date().toISOString().slice(0, 10)
const yearStart = `${new Date().getFullYear()}-01-01`

export default function SalesPercentByBranch() {
  const { canSeeAllDeals, visibleSalespersonIds, loading: visibilityLoading } = useVisibility()
  const [fromDate, setFromDate] = useState(yearStart)
  const [toDate, setToDate] = useState(todayISO)
  const [lines, setLines] = useState([])
  const [sales, setSales] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const loadData = async () => {
    if (!supabase || visibilityLoading) return
    setLoading(true)
    setError("")
    try {
      let dealQuery = supabase.from("deals")
        .select("id,contract_number,customer_name,net_value,sale_date,commission_paid_date,salesperson,branch")
        .not("commission_paid_date", "is", null)
        .gte("sale_date", fromDate).lte("sale_date", toDate)
      if (!canSeeAllDeals) {
        if (!visibleSalespersonIds?.length) {
          setSales([])
          setLines([])
          setLoading(false)
          return
        }
        dealQuery = dealQuery.in("salesperson", visibleSalespersonIds)
      }
      const { data: dealRows, error: dealError } = await dealQuery
      if (dealError) throw dealError
      const dealMap = new Map((dealRows || []).map(deal => [deal.id, deal]))
      setSales(dealRows || [])

      const { data: lineRows, error: lineError } = await supabase.from("xero_document_lines")
        .select("id,deal_id,description,line_amount,account_code,xero_documents!inner(document_date,document_number,contact_name,status,document_type)")
        .gte("xero_documents.document_date", fromDate)
        .lte("xero_documents.document_date", toDate)
        .eq("xero_documents.document_type", "ACCPAY")
        .not("xero_documents.status", "in", "(DELETED,VOIDED,DRAFT)")
        .in("account_code", ["4100", "6100"])
        .order("created_at", { ascending: false })
        .limit(5000)
      if (lineError) throw lineError
      setLines((lineRows || []).filter(line => {
        if (!line.deal_id) return canSeeAllDeals
        return dealMap.has(line.deal_id)
      }).map(line => ({ ...line, deal: dealMap.get(line.deal_id) || null })))
    } catch (e) {
      console.error("Sales % by branch report failed:", e)
      setError(e?.message || "Unable to load Xero commission lines.")
      setLines([])
      setSales([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadData() }, [fromDate, toDate, canSeeAllDeals, visibleSalespersonIds, visibilityLoading])

  const branchRows = useMemo(() => {
    const grouped = new Map()
    sales.forEach(deal => {
      const branch = String(deal.branch || "Unallocated").trim() || "Unallocated"
      if (!grouped.has(branch)) grouped.set(branch, { branch, salesValue: 0, admin: 0, comms: 0, deals: 0 })
      const row = grouped.get(branch)
      row.salesValue += Number(deal.net_value || 0)
      row.deals += 1
    })
    lines.forEach(line => {
      const branch = String(line.deal?.branch || "Unallocated").trim() || "Unallocated"
      if (!grouped.has(branch)) grouped.set(branch, { branch, salesValue: 0, admin: 0, comms: 0, deals: 0 })
      const row = grouped.get(branch)
      if (ADMIN_CODES.has(String(line.account_code))) row.admin += Number(line.line_amount || 0)
      if (COMMS_CODES.has(String(line.account_code))) row.comms += Number(line.line_amount || 0)
    })
    return [...grouped.values()].map(row => ({
      ...row,
      totalCost: row.admin + row.comms,
      salesPercent: row.salesValue ? ((row.admin + row.comms) / row.salesValue) * 100 : null,
    })).sort((a, b) => b.salesValue - a.salesValue)
  }, [sales, lines])

  const totals = useMemo(() => branchRows.reduce((t, row) => ({
    salesValue: t.salesValue + row.salesValue,
    admin: t.admin + row.admin,
    comms: t.comms + row.comms,
    deals: t.deals + row.deals,
  }), { salesValue: 0, admin: 0, comms: 0, deals: 0 }), [branchRows])
  const totalPercent = totals.salesValue ? ((totals.admin + totals.comms) / totals.salesValue) * 100 : 0

  const exportRows = () => {
    const summary = branchRows.map(row => ({
      Branch: row.branch, Deals: row.deals, "Net sales": row.salesValue,
      Admin: row.admin, Comms: row.comms, "Admin + Comms": row.totalCost,
      "Sales %": row.salesPercent == null ? "" : row.salesPercent / 100,
    }))
    const detail = lines.map(line => ({
      Date: line.xero_documents?.document_date || "",
      Type: ADMIN_CODES.has(String(line.account_code)) ? "Admin" : "Comms",
      "Xero document": line.xero_documents?.document_number || "",
      Payee: line.xero_documents?.contact_name || "",
      Contract: line.deal?.contract_number || "",
      Customer: line.deal?.customer_name || "",
      Branch: line.deal?.branch || "Unallocated",
      Description: line.description || "",
      Amount: Number(line.line_amount || 0),
    }))
    const wb = XLSX.utils.book_new()
    const summarySheet = XLSX.utils.json_to_sheet(summary)
    summarySheet["!cols"] = [{ wch: 22 }, { wch: 10 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 12 }]
    XLSX.utils.book_append_sheet(wb, summarySheet, "Sales % by Branch")
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detail), "Xero Lines")
    XLSX.writeFile(wb, "sales-percent-by-branch.xlsx")
  }

  const cardStyle = { background: "#fff", border: "1px solid #e4e9ee", borderRadius: 10, padding: "16px 18px" }
  const labelStyle = { color: "#71808c", fontSize: 11, fontWeight: 700, marginBottom: 8 }
  const valueStyle = { color: "#263645", fontSize: 25, fontWeight: 800 }
  const cellStyle = { padding: "10px 12px", borderTop: "1px solid #eef1f3", whiteSpace: "nowrap" }

  return (
    <section style={{ padding: "18px 24px 28px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 16, flexWrap: "wrap", marginBottom: 18 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, color: "#263645" }}>Sales % by Branch</h1>
          <p style={{ margin: "5px 0 0", fontSize: 11, color: "#8b969e" }}>Xero admin and comms costs as a percentage of net sales for deals with commission paid out, split by branch.</p>
        </div>
        <div style={{ display: "flex", alignItems: "end", gap: 9, flexWrap: "wrap" }}>
          <label style={{ display: "grid", gap: 4, color: "#64748b", fontSize: 10, fontWeight: 700 }}>From
            <input type="date" value={fromDate} max={toDate} onChange={e => setFromDate(e.target.value)} style={{ border: "1px solid #d7dee8", borderRadius: 7, padding: "8px 9px", fontSize: 12 }} />
          </label>
          <label style={{ display: "grid", gap: 4, color: "#64748b", fontSize: 10, fontWeight: 700 }}>To
            <input type="date" value={toDate} min={fromDate} max={todayISO} onChange={e => setToDate(e.target.value)} style={{ border: "1px solid #d7dee8", borderRadius: 7, padding: "8px 9px", fontSize: 12 }} />
          </label>
          <button onClick={loadData} disabled={loading} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid #d7dee8", background: "#fff", borderRadius: 7, padding: "9px 11px", cursor: "pointer", fontSize: 11 }}><RefreshCw size={14}/> Refresh</button>
          <button onClick={exportRows} disabled={!branchRows.length} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid #d7dee8", background: "#fff", borderRadius: 7, padding: "9px 11px", cursor: "pointer", fontSize: 11 }}><Download size={14}/> Export</button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 12, marginBottom: 16 }}>
        <div style={cardStyle}><div style={labelStyle}>NET SALES</div><div style={valueStyle}>{money(totals.salesValue)}</div><div style={{ color: "#8b969e", fontSize: 10, marginTop: 6 }}>{totals.deals.toLocaleString("en-GB")} deals</div></div>
        <div style={{ ...cardStyle, background: "#fff7f1", borderColor: "#f4dfd0" }}><div style={labelStyle}>ADMIN + COMMS</div><div style={{ ...valueStyle, color: "#bd642b" }}>{money(totals.admin + totals.comms)}</div><div style={{ color: "#8b969e", fontSize: 10, marginTop: 6 }}>Admin {money(totals.admin)} · Comms {money(totals.comms)}</div></div>
        <div style={cardStyle}><div style={labelStyle}>OVERALL SALES %</div><div style={valueStyle}>{totalPercent.toFixed(2)}%</div><div style={{ color: "#8b969e", fontSize: 10, marginTop: 6 }}>Admin + Comms ÷ net sales</div></div>
      </div>

      {error && <div style={{ padding: 12, marginBottom: 12, background: "#fff7f1", border: "1px solid #f4dfd0", borderRadius: 8, color: "#9a4b16", fontSize: 12 }}>{error}</div>}
      <div style={{ background: "#fff", border: "1px solid #e4e9ee", borderRadius: 10, overflow: "hidden", marginBottom: 16 }}>
        <div style={{ padding: "12px 15px", borderBottom: "1px solid #eef1f3", color: "#263645", fontSize: 12, fontWeight: 800 }}>Sales % by branch <span style={{ color: "#71808c", fontWeight: 400, marginLeft: 8 }}>{formatDate(fromDate)} – {formatDate(toDate)}</span></div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760, fontSize: 11 }}>
            <thead><tr style={{ background: "#f8fafc", color: "#71808c", textAlign: "left" }}>{["Branch", "Deals", "Net sales", "Admin", "Comms", "Admin + Comms", "Sales %"].map(h => <th key={h} style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{h}</th>)}</tr></thead>
            <tbody>
              {loading ? <tr><td colSpan="7" style={{ padding: 30, textAlign: "center", color: "#8b969e" }}>Loading branch figures…</td></tr> : !branchRows.length ? <tr><td colSpan="7" style={{ padding: 30, textAlign: "center", color: "#8b969e" }}>No deals with commission paid out found for this sale-date range.</td></tr> : branchRows.map(row => <tr key={row.branch}>
                <td style={{ ...cellStyle, fontWeight: 700 }}>{row.branch}</td><td style={cellStyle}>{row.deals}</td><td style={cellStyle}>{money(row.salesValue)}</td><td style={cellStyle}>{money(row.admin)}</td><td style={cellStyle}>{money(row.comms)}</td><td style={{ ...cellStyle, fontWeight: 700 }}>{money(row.totalCost)}</td><td style={{ ...cellStyle, fontWeight: 800, color: row.salesPercent == null ? "#8b969e" : "#1676b8" }}>{row.salesPercent == null ? "—" : `${row.salesPercent.toFixed(2)}%`}</td>
              </tr>)}
              {!loading && branchRows.length > 0 && <tr style={{ background: "#f8fafc", fontWeight: 800 }}><td style={cellStyle}>TOTAL</td><td style={cellStyle}>{totals.deals}</td><td style={cellStyle}>{money(totals.salesValue)}</td><td style={cellStyle}>{money(totals.admin)}</td><td style={cellStyle}>{money(totals.comms)}</td><td style={cellStyle}>{money(totals.admin + totals.comms)}</td><td style={cellStyle}>{totalPercent.toFixed(2)}%</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ background: "#fff", border: "1px solid #e4e9ee", borderRadius: 10, overflow: "hidden" }}>
        <div style={{ padding: "12px 15px", display: "flex", justifyContent: "space-between", borderBottom: "1px solid #eef1f3", color: "#64748b", fontSize: 11 }}>
          <strong style={{ color: "#263645" }}>Xero commission lines</strong><span>{lines.length} lines · {formatDate(fromDate)} – {formatDate(toDate)}</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 850, fontSize: 11 }}>
            <thead><tr style={{ background: "#f8fafc", color: "#71808c", textAlign: "left" }}>{["Date", "Type", "Payee", "Contract", "Customer", "Branch", "Description", "Amount"].map(h => <th key={h} style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{h}</th>)}</tr></thead>
            <tbody>
              {loading ? <tr><td colSpan="8" style={{ padding: 32, textAlign: "center", color: "#8b969e" }}>Loading Xero commission lines…</td></tr> : !lines.length ? <tr><td colSpan="8" style={{ padding: 32, textAlign: "center", color: "#8b969e" }}>No Xero admin or commission lines found for this date range.</td></tr> : lines.map(line => <tr key={line.id} style={{ borderTop: "1px solid #eef1f3" }}>
                <td style={cellStyle}>{formatDate(line.xero_documents?.document_date)}</td><td style={cellStyle}><span style={{ color: ADMIN_CODES.has(String(line.account_code)) ? "#bd642b" : "#1676b8", fontWeight: 800 }}>{ADMIN_CODES.has(String(line.account_code)) ? "ADMIN" : "COMMS"}</span></td><td style={cellStyle}>{line.xero_documents?.contact_name || "—"}</td><td style={cellStyle}>{line.deal?.contract_number || "Unlinked"}</td><td style={cellStyle}>{line.deal?.customer_name || "—"}</td><td style={cellStyle}>{line.deal?.branch || "Unallocated"}</td><td style={{ ...cellStyle, maxWidth: 300 }}>{line.description || "—"}</td><td style={{ ...cellStyle, textAlign: "right", fontWeight: 800 }}>{money(line.line_amount)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </div>
      <p style={{ margin: "10px 2px 0", color: "#8b969e", fontSize: 10 }}>Sales % = (Xero Admin nominal 4100 + Comms nominal 6100) ÷ net sales of deals with a commission paid-out date. The date range filters deal sale date. Only Xero lines linked to a deal can be attributed to a branch.</p>
    </section>
  )
}
