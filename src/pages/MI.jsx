import React, { useEffect, useState } from "react"
import MISection from "../components/mi/MISection"
import DataResults from "./DataResults"
import CanvasserKPI from "./CanvasserKPI"
import SalesMI from "../components/mi/SalesMI"
import Balances from "./XeroBalances"
import ReviewsMI from "../components/mi/ReviewsMI"

const DEPARTMENTS = [
  { name: "Marketing", reports: [{ name: "Date Results", component: () => <DataResults embedded reportTitle="Date Results" /> }, { name: "Canvasser KPI", component: () => <CanvasserKPI /> }, { name: "General Reports" }]},
  { name: "Sales", reports: [{ name: "Sales KPI", component: () => <SalesMI /> }, { name: "Late Rep Report" }, { name: "General Reports" }]},
  { name: "Procurement", reports: [{ name: "Cover Calls" }, { name: "Surveyors KPI" }, { name: "Not Ordered" }, { name: "Ordered Last Week" }]},
  { name: "Windows Installations", reports: [{ name: "Fitter KPI" }, { name: "Revisits" }]},
  { name: "Renewable Installations", reports: [{ name: "Deals Missing EPVS" }, { name: "Deals Missing DNO" }, { name: "Deals Missing Export MPAN" }]},
  { name: "ECO4", reports: [{ name: "TBC" }]},
  { name: "Remedials", reports: [{ name: "General Reports" }, { name: "Remedials with Previous visits" }]},
  { name: "Accounts", reports: [{ name: "Balances", component: () => <Balances overdueOnly /> }]},
  { name: "Head Office", reports: [{ name: "IWA / Warranties to Send" }, { name: "Open Complaints" }, { name: "Vulnerable Customers" }, { name: "ECOFS" }]},
  { name: "Survey QA", reports: [{ name: "Post Appointment Surveys" }, { name: "Post Survey Questionaire" }, { name: "Finance Customer Survey" }, { name: "After Fit Survey" }]},
  { name: "Reviews", reports: [{ name: "Reviews Page", component: () => <ReviewsMI /> }]},
]
const REPORTS = DEPARTMENTS.flatMap(department => department.reports.map(report => ({
  ...report, department: department.name, key: department.name + "::" + report.name, available: Boolean(report.component),
})))

export default function MI() {
  const [selectedSections, setSelectedSections] = useState(Object.fromEntries(REPORTS.map(report => [report.key, report.available])))
  const [preparePdf, setPreparePdf] = useState(false)
  useEffect(() => {
    if (!preparePdf) return
    const timer = window.setTimeout(() => { window.print(); setPreparePdf(false) }, 1800)
    return () => window.clearTimeout(timer)
  }, [preparePdf])
  useEffect(() => {
    const afterPrint = () => setPreparePdf(false)
    window.addEventListener("afterprint", afterPrint)
    return () => window.removeEventListener("afterprint", afterPrint)
  }, [])

  return (
    <section className="mi-page" style={{ maxWidth: 1200, width: "100%", margin: "0 auto", padding: "8px 4px 40px" }}>
      <style>{`
        .mi-page { box-sizing: border-box; }
        .mi-sections { display: none; flex-direction: column; gap: 10px; }
        .mi-section { background: #fff; border: 1px solid #dce4ea; border-radius: 11px; overflow: hidden; }
        .mi-section-header {
          width: 100%; border: 0; padding: 15px 16px; background: #f3f6f8; color: #263645;
          font-size: 13px; font-weight: 800; display: flex; align-items: center;
          justify-content: space-between; gap: 12px; cursor: pointer; text-align: left;
        }
        .mi-section-header:hover { background: #edf2f5; }
        .mi-section-title { display: flex; align-items: center; gap: 9px; }
        .mi-section-body { min-height: 130px; border-top: 1px solid #dce4ea; padding: 16px; }
        .mi-section-print-title { display: none; }
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          html, body { background: #fff !important; border: 0 !important; box-shadow: none !important; }
          #root, #root > div, main, .main-content, .app-content, .page-content { border-left: 0 !important; box-shadow: none !important; outline: 0 !important; }
          .mi-page, .mi-sections, .mi-section, .mi-section-body { border-left: 0 !important; box-shadow: none !important; outline: 0 !important; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .mi-page { max-width: none !important; width: 100% !important; padding: 0 !important; margin: 0 !important; }
          .mi-export-controls, .mi-section-header { display: none !important; }
          .mi-section-print-title { display: block !important; font-size: 22px !important; font-weight: 800 !important; color: #263645 !important; margin: 0 0 14px !important; padding: 0 0 8px !important; border-bottom: 2px solid #0877bd !important; }
          .mi-section .sales-mi-refresh { display: none !important; }
          .mi-sections { display: block !important; }
          .mi-section { display: block !important; border: 0 !important; border-radius: 0 !important; overflow: visible !important; break-before: page; page-break-before: always; }
          .mi-section:first-child { break-before: auto; page-break-before: auto; }
          .mi-section-body { display: block !important; min-height: 0 !important; padding: 0 !important; border: 0 !important; overflow: visible !important; }
          .mi-section-body > * { max-width: 100% !important; }
          .mi-section table { width: 100% !important; max-width: 100% !important; min-width: 0 !important; table-layout: fixed !important; }
          .mi-section th, .mi-section td { white-space: normal !important; overflow-wrap: anywhere !important; word-break: normal !important; padding: 3px 4px !important; font-size: 8px !important; }
          .mi-section [class*="scroll"], .mi-section [class*="Scroll"], .mi-section [style*="overflow-x"], .mi-section [style*="overflow: auto"] { overflow: visible !important; max-width: 100% !important; }
          .mi-section .sales-mi-scroll { width: 100% !important; overflow: visible !important; }
          .mi-section .sales-mi-table { width: 100% !important; min-width: 0 !important; table-layout: fixed !important; font-size: 8px !important; }
          .mi-section .sales-mi-table th:first-child, .mi-section .sales-mi-table td:first-child { width: 17% !important; }
          .mi-section .sales-mi-table th:not(:first-child), .mi-section .sales-mi-table td:not(:first-child) { width: 9.222% !important; }
          .mi-section:has(.sales-mi) { break-inside: avoid !important; page-break-inside: avoid !important; }
          .mi-section:has(.sales-mi) .mi-section-print-title { font-size: 18px !important; margin-bottom: 7px !important; padding-bottom: 4px !important; }
          .mi-section .sales-mi-top { margin-bottom: 4px !important; }
          .mi-section .sales-mi-period { font-size: 7px !important; }
          .mi-section .sales-mi-report { margin-top: 4px !important; }
          .mi-section .sales-mi-report-title { font-size: 11px !important; padding: 3px 6px !important; line-height: 1 !important; }
          .mi-section .sales-mi-spacer { height: 3px !important; }
          .mi-section .sales-mi-table { font-size: 10px !important; }
          .mi-section .sales-mi-table th, .mi-section .sales-mi-table td { white-space: nowrap !important; padding: 2.5px 3px !important; font-size: 10px !important; border-width: 0.5px !important; line-height: 1.15 !important; }
          .mi-section .sales-mi-table th:nth-child(2), .mi-section .sales-mi-table td:nth-child(2), .mi-section .sales-mi-table th:nth-child(3), .mi-section .sales-mi-table td:nth-child(3), .mi-section .sales-mi-table th:nth-child(4), .mi-section .sales-mi-table td:nth-child(4) { width: 5% !important; padding-left: 1px !important; padding-right: 1px !important; text-align: center !important; }
          .mi-section button, .mi-section input, .mi-section select { }
          .mi-section, .mi-section-body { break-inside: auto; page-break-inside: auto; }
        }
        @media (max-width: 900px) {
          .mi-page { padding: 4px 0 28px !important; }
          .mi-sections { gap: 8px; }
          .mi-section-body { min-height: 105px; padding: 12px; }
        }
      `}</style>

      <div style={{ marginBottom: 22 }}>
        <h1 style={{ margin: 0, fontSize: 26, lineHeight: 1.15, color: "#263645" }}>
          Management Information
        </h1>
        <p style={{ margin: "7px 0 0", color: "#74808a", fontSize: 12 }}>
          Senior management information
        </p>
      </div>
      <div className="mi-export-panel" style={{ background: "#fff", border: "1px solid #dce4ea", borderRadius: 12, padding: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 15, color: "#263645" }}>Report sections</h2>
            <p style={{ margin: "4px 0 0", color: "#74808a", fontSize: 11 }}>Choose which available reports to include in the management information PDF. Reports marked Coming Soon cannot be selected yet.</p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={() => setSelectedSections(Object.fromEntries(REPORTS.map(report => [report.key, report.available])))} style={{ border: "1px solid #d0d5dd", background: "#fff", borderRadius: 7, padding: "7px 10px", fontSize: 11, cursor: "pointer" }}>Select all</button>
            <button type="button" onClick={() => setSelectedSections(Object.fromEntries(REPORTS.map(report => [report.key, false])))} style={{ border: "1px solid #d0d5dd", background: "#fff", borderRadius: 7, padding: "7px 10px", fontSize: 11, cursor: "pointer" }}>Clear all</button>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {DEPARTMENTS.map(department => (
            <div key={department.name} style={{ borderTop: "1px solid #edf0f2", paddingTop: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#263645", padding: "4px 2px 7px" }}>{department.name}</div>
              {department.reports.map(report => {
                const key = department.name + "::" + report.name
                const available = Boolean(report.component)
                return <div key={key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 2px" }}>
                  <input type="checkbox" checked={Boolean(selectedSections[key])} disabled={!available} onChange={event => setSelectedSections(current => ({ ...current, [key]: event.target.checked }))} aria-label={`Include ${report.name}`} style={{ width: 16, height: 16, cursor: available ? "pointer" : "not-allowed" }}/>
                  <div style={{ flex: 1, minWidth: 0, fontSize: 11, fontWeight: 650, color: available ? "#263645" : "#98a2b3" }}>{report.name}</div>
                  {!available && <span style={{ fontSize: 9, fontWeight: 750, color: "#98a2b3", background: "#f2f4f7", borderRadius: 5, padding: "3px 6px" }}>Coming Soon</span>}
                </div>
              })}
            </div>
          ))}
        </div>
        <div style={{ borderTop: "1px solid #dce4ea", marginTop: 4, paddingTop: 14, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11, color: "#667085" }}>{REPORTS.filter(report => selectedSections[report.key]).length} of {REPORTS.filter(report => report.available).length} available reports selected</span>
          <button type="button" disabled={preparePdf || !REPORTS.some(report => selectedSections[report.key])} onClick={() => setPreparePdf(true)} style={{ border: 0, borderRadius: 8, padding: "10px 16px", background: "#175cd3", color: "#fff", fontSize: 12, fontWeight: 750, cursor: "pointer", opacity: preparePdf || !REPORTS.some(report => selectedSections[report.key]) ? 0.55 : 1 }}>
            {preparePdf ? "Preparing PDF…" : "Export MI report"}
          </button>
        </div>
      </div>

      {preparePdf && <div className="mi-sections">
        {DEPARTMENTS.map(department => department.reports.filter(report => report.component && selectedSections[department.name + "::" + report.name]).map(report => (
          <MISection key={department.name + "::" + report.name} title={`${department.name} — ${report.name}`} open={true} onToggle={() => {}}>
            {report.component()}
          </MISection>
        )))}
      </div>}
    </section>
  )
}
