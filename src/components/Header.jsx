import React from "react"
import { Menu } from "lucide-react"

function Header({ page, setMobile }) {
  // SMS Inbox renders its own page heading and subtitle within the component.
  if (["sms", "email-sms-campaigns", "website", "digital-team", "paid-ads"].includes(page)) return null

  if (page === "dashboard" || page === "pronto") {
    return (
      <div className="home-mobile-menu">
        <button
          className="mobile-menu"
          onClick={() => setMobile((current) => !current)}
          aria-label="Open menu"
          type="button"
        >
          <Menu size={20} />
        </button>
      </div>
    )
  }

  const pageTitle = {
    pronto: "Pronto",
    "email-sms-campaigns": "Email/SMS Campaigns",
    website: "Website",
    "paid-ads": "Paid Ads",
    sms: "SMS Inbox",
    facebook: "Facebook",
    hotkeys: "Watts Marketing",
    "sales-performance": "Sales Performance",
    "installations-performance": "Installations Performance",
    "xero-invoices-to-make": "Xero Invoices to Make",
    "unit-work": "Unit Work",
    "outstanding-solar-surveys": "Outstanding Solar Surveys",
    contracts: "Deals",
    balances: "Balances",
    "rts-list": "RTS List",
    epvs: "EPVS Calculator",
  }[page]

  const pageSubtitle = {
    pronto: "Pronto lead and campaign performance",
    "email-sms-campaigns": "Manage audiences, email and SMS campaigns, and customer conversations",
    website: "Manage SEO, landing pages, analytics and website conversion tracking",
    "paid-ads": "Manage paid advertising activity, campaigns and performance",
    sms: "Customer text conversations and message history",
    facebook: "Meta audience strategy and export plan",
    hotkeys: "Watts Marketing and SPF Solar hotkey leads",
    "sales-performance": "Overview of your sales performance and activity",
    "installations-performance": "Jobs grouped by installation start date",
    "xero-invoices-to-make": "Compare Pipedrive job values with Xero invoices and credit notes to identify invoices still to create.",
    "unit-work": "Explore unit costs, suppliers, specifications and ordering trends",
    "outstanding-solar-surveys": "Solar deals with a digital contract but no generated survey",
    contracts: "Search and manage deals",
    balances: "Jobs with an outstanding balance",
    "rts-list": "Deals currently in the RTS sales stages",
    epvs: "Build and review an EPVS calculation",
  }[page]

  return (
    <header>
      <div className="header-left">
        <button
          className="mobile-menu"
          onClick={() => setMobile((current) => !current)}
          aria-label="Open menu"
          type="button"
        >
          <Menu size={20} />
        </button>

        <div>
          <h1>{pageTitle}</h1>
          <p>{pageSubtitle}</p>
        </div>
      </div>
    </header>
  )
}

export default Header
