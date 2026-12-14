import React, { useEffect, useState } from "react"
import MISection from "../components/mi/MISection"
import MarketingMI from "../components/mi/MarketingMI"
import SalesMI from "../components/mi/SalesMI"
import ProcurementMI from "../components/mi/ProcurementMI"
import WindowInstallationsMI from "../components/mi/WindowInstallationsMI"
import RenewableInstallationsMI from "../components/mi/RenewableInstallationsMI"
import ECO4MI from "../components/mi/ECO4MI"
import RemedialsMI from "../components/mi/RemedialsMI"
import AccountsMI from "../components/mi/AccountsMI"
import HeadOfficeMI from "../components/mi/HeadOfficeMI"
import ReviewsMI from "../components/mi/ReviewsMI"

const SECTIONS = [
  ["Marketing", MarketingMI],
  ["Sales", SalesMI],
  ["Procurement", ProcurementMI],
  ["Window Installations", WindowInstallationsMI],
  ["Renewable Installations", RenewableInstallationsMI],
  ["ECO4", ECO4MI],
  ["Remedials", RemedialsMI],
  ["Accounts", AccountsMI],
  ["Head Office", HeadOfficeMI],
  ["Reviews", ReviewsMI],
]

export default function MI() {
  const [openSections, setOpenSections] = useState({})
  const [selectedSections, setSelectedSections] = useState(Object.fromEntries(SECTIONS.map(([title]) => [title, true])))
  const [preparePdf, setPreparePdf] = useState(false)

  useEffect(() => {
    if (!preparePdf) return
    const timer = window.setTimeout(() => {
      window.print()
      setPreparePdf(false)
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [preparePdf])

  useEffect(() => {
    const afterPrint = () => setPreparePdf(false)
    window.addEventListener("afterprint", afterPrint)
    return () => window.removeEventListener("afterprint", afterPrint)
  }, [])

  const toggleSection = (section) => {
    setOpenSections((current) => ({
      ...current,
      [section]: !current[section],
    }))
  }

  return (
    <section className="mi-page" style={{ maxWidth: 1200, width: "100%", margin: "0 auto", padding: "8px 4px 40px" }}>
      <style>{`
        .mi-page { box-sizing: border-box; }
        .mi-sections { display: flex; flex-direction: column; gap: 10px; }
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
            <p style={{ margin: "4px 0 0", color: "#74808a", fontSize: 11 }}>Choose which existing CRM reports to include in the management information PDF.</p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={() => setSelectedSections(Object.fromEntries(SECTIONS.map(([title]) => [title, true])))} style={{ border: "1px solid #d0d5dd", background: "#fff", borderRadius: 7, padding: "7px 10px", fontSize: 11, cursor: "pointer" }}>Select all</button>
            <button type="button" onClick={() => setSelectedSections(Object.fromEntries(SECTIONS.map(([title]) => [title, false])))} style={{ border: "1px solid #d0d5dd", background: "#fff", borderRadius: 7, padding: "7px 10px", fontSize: 11, cursor: "pointer" }}>Clear all</button>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {SECTIONS.map(([title]) => (
            <div key={title} style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 2px", borderTop: "1px solid #edf0f2" }}>
              <input type="checkbox" checked={Boolean(selectedSections[title])} onChange={event => setSelectedSections(current => ({ ...current, [title]: event.target.checked }))} aria-label={`Include ${title}`} style={{ width: 16, height: 16, cursor: "pointer" }}/>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#263645" }}>{title}</div>
                <div style={{ fontSize: 10, color: "#74808a", marginTop: 2 }}>Existing CRM report</div>
              </div>
              <button type="button" onClick={() => toggleSection(title)} style={{ border: "1px solid #d0d5dd", background: "#fff", borderRadius: 7, padding: "6px 9px", fontSize: 10, cursor: "pointer" }}>{openSections[title] ? "Hide preview" : "Preview"}</button>
            </div>
          ))}
        </div>
        <div style={{ borderTop: "1px solid #dce4ea", marginTop: 4, paddingTop: 14, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11, color: "#667085" }}>{SECTIONS.filter(([title]) => selectedSections[title]).length} of {SECTIONS.length} sections selected</span>
          <button type="button" disabled={preparePdf || !SECTIONS.some(([title]) => selectedSections[title])} onClick={() => {
            setOpenSections(Object.fromEntries(SECTIONS.filter(([title]) => selectedSections[title]).map(([title]) => [title, true])))
            setPreparePdf(true)
          }} style={{ border: 0, borderRadius: 8, padding: "10px 16px", background: "#175cd3", color: "#fff", fontSize: 12, fontWeight: 750, cursor: "pointer", opacity: preparePdf || !SECTIONS.some(([title]) => selectedSections[title]) ? 0.55 : 1 }}>
            {preparePdf ? "Preparing PDF…" : "Export MI report"}
          </button>
        </div>
      </div>

      <div className="mi-sections" style={{ marginTop: 14 }}>
        {SECTIONS.filter(([title]) => openSections[title]).map(([title, Component]) => (
          <MISection key={title} title={title} open={true} onToggle={() => toggleSection(title)}>
            <Component />
          </MISection>
        ))}
      </div>
    </section>
  )
}
