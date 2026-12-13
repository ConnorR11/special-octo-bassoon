import React, { useEffect, useMemo, useState } from "react"
import { Download, RefreshCw } from "lucide-react"
import * as XLSX from "xlsx"
import { supabase } from "../lib/supabase"
import { useVisibility } from "../context/VisibilityContext"
import { money, formatDate } from "../utils/formatters"

const ADMIN_CODES = new Set(["4100"])
const COMMS_CODES = new Set(["6100"])
const today = new Date()
const yearStart = `${today.getFullYear()}-01-01`
const todayISO = today.toISOString().slice(0, 10)

export default function SalesCommission({ setSelected }) {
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
      let dealQuery = supabase.from("deals").select("id,contract_number,customer_name,net_value,sale_date,salesperson,branch")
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
      const dealMap = new Map((dealRows || []).map(d => [d.id, d]))
      setSales(dealRows || [])

      let lineQuery = supabase.from("xero_document_lines")
        .select("id,deal_id,description,line_amount,account_code,tracking_categories,xero_documents!inner(document_date,document_number,contact_name,status,document_type)")
        .gte("xero_documents.document_date", fromDate)
        .lte("xero_documents.document_date", toDate)
        .eq("xero_documents.document_type", "ACCPAY")
        .not("xero_documents.status", "in", "(DELETED,VOIDED,DRAFT)")
        .in("account_code", ["4100", "6100"])
        .order("created_at", { ascending: false })
        .limit(5000)
      const { data: lineRows, error: lineError } = await lineQuery
      if (lineError) throw lineError
      const visibleLines = (lineRows || []).filter(line => {
        if (!line.deal_id) return canSeeAllDeals
        return dealMap.has(line.deal_id)
      }).map(line => ({ ...line, deal: dealMap.get(line.deal_id) || null }))
      setLines(visibleLines)
    } catch (e) {
      console.error("Sales commission report failed:", e)
      setError(e?.message || "Unable to load Xero commission lines.")
      setLines([])
      setSales([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadData() }, [fromDate, toDate, canSeeAllDeals, visibleSalespersonIds, visibilityLoading])

  const totals = useMemo(() => {
    const admin = lines.filter(l => ADMIN_CODES.has(String(l.account_code))).reduce((s,l) => s + Number(l.line_amount || 0), 0)
    const comms = lines.filter(l => COMMS_CODES.has(String(l.account_code))).reduce((s,l) => s + Number(l.line_amount || 0), 0)
    const salesValue = sales.reduce((s,d) => s + Number(d.net_value || 0), 0)
    return { admin, comms, salesValue, salesPercent: salesValue ? ((admin + comms) / salesValue) * 100 : 0 }
  }, [lines, sales])

  const exportRows = () => {
    const rows = lines.map(l => ({
      Date: l.xero_documents?.document_date || "",
      Type: ADMIN_CODES.has(String(l.account_code)) ? "Admin" : "Comms",
      "Xero document": l.xero_documents?.document_number || "",
      Payee: l.xero_documents?.contact_name || "",
      Contract: l.deal?.contract_number || "",
      Customer: l.deal?.customer_name || "",
      Branch: l.deal?.branch || "",
      Description: l.description || "",
      Amount: Number(l.line_amount || 0),
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    XLSX.utils.book_append_sheet(XLSX.utils.book_new(), ws, "Commissions")
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, "Commissions")
    XLSX.writeFile(wb, "sales-commission.xlsx")
  }

  const cardStyle = { background: "#fff", border: "1px solid #e4e9ee", borderRadius: 10, padding: "16px 18px" }
  const labelStyle = { color: "#71808c", fontSize: 11, fontWeight: 700, marginBottom: 8 }
  const valueStyle = { color: "#263645", fontSize: 25, fontWeight: 800 }

  return (
    <section style={{ padding: "18px 24px 28px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 18 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, color: "#263645" }}>Sales Commission</h1>
          <p style={{ margin: "5px 0 0", fontSize: 11, color: "#8b969e" }}>Admin and commission costs from Xero, compared with net sales.</p>
        </div>
        <div style={{ display: "flex", alignItems: "end", gap: 9, flexWrap: "wrap" }}>
          <label style={{ display: "grid", gap: 4, color: "#64748b", fontSize: 10, fontWeight: 700 }}>From
            <input type="date" value={fromDate} max={toDate} onChange={e => setFromDate(e.target.value)} style={{ border: "1px solid #d7dee8", borderRadius: 7, padding: "8px 9px", fontSize: 12 }} />
          </label>
          <label style={{ display: "grid", gap: 4, color: "#64748b", fontSize: 10, fontWeight: 700 }}>To
            <input type="date" value={toDate} min={fromDate} max={todayISO} onChange={e => setToDate(e.target.value)} style={{ border: "1px solid #d7dee8", borderRadius: 7, padding: "8px 9px", fontSize: 12 }} />
          </label>
          <button onClick={loadData} disabled={loading} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid #d7dee8", background: "#fff", borderRadius: 7, padding: "9px 11px", cursor: "pointer", fontSize: 11 }}><RefreshCw size={14}/> Refresh</button>
          <button onClick={exportRows} disabled={!lines.length} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid #d7dee8", background: "#fff", borderRadius: 7, padding: "9px 11px", cursor: "pointer", fontSize: 11 }}><Download size={14}/> Export</button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 12, marginBottom: 16 }}>
        <div style={{ ...cardStyle, background: "#fff7f1", borderColor: "#f4dfd0" }}><div style={labelStyle}>ADMIN</div><div style={{ ...valueStyle, color: "#bd642b" }}>{money(totals.admin)}</div><div style={{ color: "#8b969e", fontSize: 10, marginTop: 6 }}>Xero nominal code 4100</div></div>
        <div style={{ ...cardStyle, background: "#eef7fd", borderColor: "#d5eaf8" }}><div style={labelStyle}>COMMS</div><div style={{ ...valueStyle, color: "#1676b8" }}>{money(totals.comms)}</div><div style={{ color: "#8b969e", fontSize: 10, marginTop: 6 }}>Xero nominal code 6100</div></div>
        <div style={cardStyle}><div style={labelStyle}>SALES %</div><div style={valueStyle}>{totals.salesPercent.toFixed(2)}%</div><div style={{ color: "#8b969e", fontSize: 10, marginTop: 6 }}>Admin + Comms ÷ net sales ({money(totals.salesValue)})</div></div>
      </div>

      {error && <div style={{ padding: 12, marginBottom: 12, background: "#fff7f1", border: "1px solid #f4dfd0", borderRadius: 8, color: "#9a4b16", fontSize: 12 }}>{error}</div>}
      <div style={{ background: "#fff", border: "1px solid #e4e9ee", borderRadius: 10, overflow: "hidden" }}>
        <div style={{ padding: "12px 15px", display: "flex", justifyContent: "space-between", borderBottom: "1px solid #eef1f3", color: "#64748b", fontSize: 11 }}>
          <strong style={{ color: "#263645" }}>Xero commission lines</strong><span>{lines.length} lines · {formatDate(fromDate)} – {formatDate(toDate)}</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 850, fontSize: 11 }}>
            <thead><tr style={{ background: "#f8fafc", color: "#71808c", textAlign: "left" }}>{["Date","Type","Payee","Contract","Customer","Branch","Description","Amount"].map(h => <th key={h} style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{h}</th>)}</tr></thead>
            <tbody>
              {loading ? <tr><td colSpan="8" style={{ padding: 32, textAlign: "center", color: "#8b969e" }}>Loading Xero commission lines…</td></tr> : !lines.length ? <tr><td colSpan="8" style={{ padding: 32, textAlign: "center", color: "#8b969e" }}>No Xero admin or commission lines found for this date range.</td></tr> : lines.map(line => <tr key={line.id} style={{ borderTop: "1px solid #eef1f3" }}>
                <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{formatDate(line.xero_documents?.document_date)}</td>
                <td style={{ padding: "10px 12px" }}><span style={{ color: ADMIN_CODES.has(String(line.account_code)) ? "#bd642b" : "#1676b8", fontWeight: 800 }}>{ADMIN_CODES.has(String(line.account_code)) ? "ADMIN" : "COMMS"}</span></td>
                <td style={{ padding: "10px 12px" }}>{line.xero_documents?.contact_name || "—"}</td>
                <td style={{ padding: "10px 12px" }}>{line.deal?.contract_number || "Unlinked"}</td>
                <td style={{ padding: "10px 12px" }}>{line.deal?.customer_name || "—"}</td>
                <td style={{ padding: "10px 12px" }}>{line.deal?.branch || "—"}</td>
                <td style={{ padding: "10px 12px", maxWidth: 300 }}>{line.description || "—"}</td>
                <td style={{ padding: "10px 12px", textAlign: "right", fontWeight: 800 }}>{money(line.line_amount)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
