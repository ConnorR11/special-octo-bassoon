import React, { useCallback, useEffect, useMemo, useState } from "react"
import { Search, MessageSquare, RefreshCw, UserRound, Phone, Mail, MapPin, Clock3, CheckCheck, Check, AlertCircle, Send, Inbox, ArrowLeft, ExternalLink, X, Plus } from "lucide-react"
import { supabase } from "../lib/supabase"
import "./SMSInbox.css"

const PAGE_SIZE = 500

function displayName(lead) {
  const name = [lead?.first_name, lead?.last_name].filter(Boolean).join(" ").trim()
  return name || "Unknown customer"
}
function initials(name) {
  return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase()
}
function formatTime(value) {
  if (!value) return ""
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  const today = new Date()
  const sameDay = date.toDateString() === today.toDateString()
  return sameDay ? date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })
}
function formatFullTime(value) {
  if (!value) return ""
  return new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}
function statusLabel(status) {
  const labels = { received: "Received", queued: "Queued", sent: "Sent", delivered: "Delivered", failed: "Failed", undelivered: "Undelivered", rejected: "Rejected" }
  return labels[String(status || "").toLowerCase()] || status || "Pending"
}

export default function SMSInbox({ embedded = false } = {}) {
  const [messages, setMessages] = useState([])
  const [conversationCount, setConversationCount] = useState(0)
  const [unmatchedSelected, setUnmatchedSelected] = useState(null)
  const [matching, setMatching] = useState(false)
  const [leads, setLeads] = useState({})
  const [activeId, setActiveId] = useState(null)
  const [thread, setThread] = useState([])
  const [filter, setFilter] = useState("all")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [threadLoading, setThreadLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState("")
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const [leadDetail, setLeadDetail] = useState(null)
  const [leadDetailLoading, setLeadDetailLoading] = useState(false)
  const [leadDetailError, setLeadDetailError] = useState("")
  const [newConversationOpen, setNewConversationOpen] = useState(false)
  const [leadSearch, setLeadSearch] = useState("")
  const [leadSearchResults, setLeadSearchResults] = useState([])
  const [leadSearchLoading, setLeadSearchLoading] = useState(false)
  const [leadSearchError, setLeadSearchError] = useState("")

  const loadInbox = useCallback(async (quiet = false) => {
    if (!supabase) { setError("Supabase is not configured."); setLoading(false); return }
    if (quiet) setRefreshing(true); else setLoading(true)
    setError("")
    const items = []
    let messageError = null
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data: page, error: pageError } = await supabase
        .from("sms_messages")
        .select("id, marketing_row_id, direction, provider, provider_message_id, from_number, to_number, message_body, status, error_message, sent_at, delivered_at, received_at, read_at, created_by")
        .order("received_at", { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1)
      if (pageError) { messageError = pageError; break }
      items.push(...(page || []))
      if (!page || page.length < PAGE_SIZE) break
    }
    if (messageError) {
      setError(messageError.message)
      setMessages([])
      setLeads({})
      setLoading(false); setRefreshing(false)
      return
    }
    setMessages(items)
    const { data: totalConversations, error: countError } = await supabase.rpc("get_sms_conversation_count")
    if (!countError && totalConversations !== null && totalConversations !== undefined) setConversationCount(Number(totalConversations))
    const ids = [...new Set(items.map(row => row.marketing_row_id).filter(Boolean))]
    const lookup = {}
    for (let offset = 0; offset < ids.length; offset += 200) {
      const { data: leadRows, error: leadError } = await supabase
        .from("leads")
        .select("marketing_row_id, first_name, last_name, primary_phone_number, secondary_phone_number, email, address, postcode, lead_source, disposition, hotkey_status, sms_marketing_opt_out")
        .in("marketing_row_id", ids.slice(offset, offset + 200))
      if (leadError) { setError(leadError.message); break }
      ;(leadRows || []).forEach(lead => { lookup[lead.marketing_row_id] = lead })
    }
    setLeads(lookup)
    setLoading(false); setRefreshing(false)
  }, [])

  const loadThread = useCallback(async (marketingRowId) => {
    if (!marketingRowId || !supabase) { setThread([]); return }
    setThreadLoading(true)
    const { data, error: threadError } = await supabase
      .from("sms_messages")
      .select("id, marketing_row_id, direction, from_number, to_number, message_body, status, error_message, sent_at, delivered_at, received_at, read_at, created_by")
      .eq("marketing_row_id", marketingRowId)
      .order("received_at", { ascending: true })
      .limit(500)
    if (threadError) setError(threadError.message)
    else {
      const history = data || []
      setThread(history)
      const unreadIds = history.filter(message => message.direction === "inbound" && !message.read_at).map(message => message.id)
      if (unreadIds.length) {
        const readAt = new Date().toISOString()
        const { error: readError } = await supabase.from("sms_messages").update({ read_at: readAt }).in("id", unreadIds)
        if (!readError) {
          setThread(current => current.map(message => unreadIds.includes(message.id) ? { ...message, read_at: readAt } : message))
          setMessages(current => current.map(message => unreadIds.includes(message.id) ? { ...message, read_at: readAt } : message))
        }
      }
    }
    setThreadLoading(false)
  }, [])

  useEffect(() => { loadInbox() }, [loadInbox])

  useEffect(() => {
    if (!supabase) return
    const channel = supabase.channel("sms-inbox-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "sms_messages" }, () => {
        loadInbox(true)
        if (activeId) loadThread(activeId)
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [activeId, loadInbox, loadThread])

  useEffect(() => { if (activeId) loadThread(activeId); else setThread([]) }, [activeId, loadThread])

  async function searchLeads(value) {
    setLeadSearch(value)
    setLeadSearchError("")
    if (value.trim().length < 2) { setLeadSearchResults([]); return }
    setLeadSearchLoading(true)
    try {
      const term = value.trim().replace(/[,%()]/g, " ")
      const { data, error: searchError } = await supabase.from("leads")
        .select("marketing_row_id, first_name, last_name, primary_phone_number, secondary_phone_number, email, postcode, lead_source, disposition, hotkey_status")
        .or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%,primary_phone_number.ilike.%${term}%,secondary_phone_number.ilike.%${term}%,postcode.ilike.%${term}%`)
        .not("marketing_row_id", "is", null)
        .limit(30)
      if (searchError) throw searchError
      setLeadSearchResults(data || [])
    } catch (err) {
      setLeadSearchError(err?.message || "Unable to search leads.")
      setLeadSearchResults([])
    } finally { setLeadSearchLoading(false) }
  }

  function startConversation(lead) {
    setLeads(current => ({ ...current, [lead.marketing_row_id]: lead }))
    setActiveId(lead.marketing_row_id)
    setThread([])
    setDraft("")
    setNewConversationOpen(false)
    setLeadSearch("")
    setLeadSearchResults([])
    setLeadSearchError("")
  }

  async function manuallyMatchReply(lead) {
    if (!unmatchedSelected || !lead?.marketing_row_id || matching) return
    setMatching(true)
    setError("")
    try {
      const { error: matchError } = await supabase.from("sms_messages").update({ marketing_row_id: lead.marketing_row_id }).eq("id", unmatchedSelected.id).is("marketing_row_id", null)
      if (matchError) throw matchError
      setUnmatchedSelected(null)
      setLeadSearch("")
      setLeadSearchResults([])
      await loadInbox(true)
      setActiveId(lead.marketing_row_id)
    } catch (err) {
      setError(err?.message || "Unable to match this reply.")
    } finally { setMatching(false) }
  }

  async function openLeadDetail() {
    if (!activeId || leadDetailLoading) return
    setLeadDetailLoading(true)
    setLeadDetailError("")
    try {
      const { data, error: detailError } = await supabase.from("leads").select("*").eq("marketing_row_id", activeId).maybeSingle()
      if (detailError) throw detailError
      if (!data) throw new Error("The linked lead could not be found.")
      setLeadDetail(data)
    } catch (err) {
      setLeadDetailError(err?.message || "Unable to load the lead record.")
    } finally {
      setLeadDetailLoading(false)
    }
  }

  function formatLeadValue(value) {
    if (value === null || value === undefined || value === "") return "—"
    if (typeof value === "object") return JSON.stringify(value, null, 2)
    return String(value)
  }

  async function sendMessage(event) {
    event?.preventDefault()
    const message = draft.trim()
    if (!activeId || !message || sending) return
    setSending(true); setError("")
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError || !sessionData?.session?.access_token) throw new Error("Please sign in again before sending.")
      const response = await fetch("/api/clicksend/send", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + sessionData.session.access_token }, body: JSON.stringify({ marketingRowId: activeId, message }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || "Unable to send SMS.")
      setDraft(""); await loadInbox(true); await loadThread(activeId)
    } catch (err) { setError(err.message || "Unable to send SMS.") }
    finally { setSending(false) }
  }

  const conversations = useMemo(() => {
    const grouped = new Map()
    messages.forEach(message => {
      const id = message.marketing_row_id
      if (!id) return
      const existing = grouped.get(id)
      if (!existing) grouped.set(id, { id, latest: message, unread: message.direction === "inbound" && !message.read_at ? 1 : 0, count: 1 })
      else {
        existing.count += 1
        if (message.direction === "inbound" && !message.read_at) existing.unread += 1
        if (new Date(message.received_at || 0) > new Date(existing.latest.received_at || 0)) existing.latest = message
      }
    })
    return [...grouped.values()].sort((a, b) => new Date(b.latest.received_at || 0) - new Date(a.latest.received_at || 0))
  }, [messages])

  const unreadTotal = conversations.reduce((total, item) => total + item.unread, 0)
  const unmatchedMessages = messages.filter(message => message.direction === "inbound" && !message.marketing_row_id)
  const repliedConversationIds = new Set(messages.filter(message => message.direction === "inbound" && message.marketing_row_id).map(message => message.marketing_row_id))
  const repliedNotOptedOutCount = conversations.filter(item => repliedConversationIds.has(item.id) && leads[item.id]?.sms_marketing_opt_out !== true).length
  const visibleConversations = conversations.filter(item => {
    const lead = leads[item.id] || {}
    if (filter === "unread" && !item.unread) return false
    if (filter === "replied" && (!repliedConversationIds.has(item.id) || lead.sms_marketing_opt_out === true)) return false
    const haystack = [displayName(lead), lead.primary_phone_number, lead.secondary_phone_number, lead.postcode, lead.lead_source, item.latest.message_body].join(" ").toLowerCase()
    return haystack.includes(search.trim().toLowerCase())
  })
  const activeConversation = conversations.find(item => item.id === activeId)
  const activeLead = activeId ? leads[activeId] || {} : {}
  const customerName = displayName(activeLead)

  return (
    <section className={`sms-page ${embedded ? "sms-page-embedded" : ""}`}>
      {!embedded ? <div className="sms-hero">
        <div className="sms-hero-icon"><MessageSquare size={30}/></div>
        <div className="sms-hero-copy">
          <h1>SMS Inbox</h1>
          <p>Manage customer text conversations and message history.</p>
        </div>
        <div className="sms-hero-actions">
          <button className="sms-hero-refresh" onClick={() => loadInbox(true)} disabled={loading || refreshing}><RefreshCw size={15} className={refreshing ? "sms-spin" : ""}/>{refreshing ? "Refreshing" : "Refresh"}</button>
        </div>
      </div> : <div className="sms-embedded-toolbar"><div><strong>Customer conversations</strong><span>SMS message history and replies</span></div><button className="sms-hero-refresh" onClick={() => loadInbox(true)} disabled={loading || refreshing}><RefreshCw size={15} className={refreshing ? "sms-spin" : ""}/>{refreshing ? "Refreshing" : "Refresh"}</button></div>}
      {error && <div className="sms-error"><AlertCircle size={16}/>{error}</div>}
      <div className="sms-workspace">
        <aside className={activeId ? "sms-conversation-list sms-mobile-hidden" : "sms-conversation-list"}>
          <div className="sms-list-top">
            <div className="sms-list-title"><strong>Messages</strong><span>{conversationCount}</span><button type="button" className="sms-new-conversation" onClick={() => setNewConversationOpen(true)}><Plus size={14}/> New</button></div>
            <div className="sms-search"><Search size={15}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name, number or message"/></div>
            <div className="sms-filter-tabs">
              <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All</button>
              <button className={filter === "unread" ? "active" : ""} onClick={() => setFilter("unread")}>Unread {unreadTotal > 0 && <i>{unreadTotal}</i>}</button>
              <button className={filter === "replied" ? "active" : ""} onClick={() => setFilter("replied")}>Replied, not opted out {repliedNotOptedOutCount > 0 && <i>{repliedNotOptedOutCount}</i>}</button>
            </div>
          </div>
          {unmatchedMessages.length > 0 && <div className="sms-unmatched-section">
            <div className="sms-unmatched-heading"><strong>Unmatched replies</strong><span>{unmatchedMessages.length}</span></div>
            {unmatchedMessages.map(message => <button type="button" className="sms-unmatched-item" key={message.id} onClick={() => { setUnmatchedSelected(message); setLeadSearch(""); setLeadSearchResults([]); setLeadSearchError("") }}>
              <span><strong>{message.from_number || "Unknown number"}</strong><small>{message.message_body || "Media message"}</small></span><em>Match lead</em>
            </button>)}
          </div>}
          <div className="sms-conversation-scroll">
            {loading ? <div className="sms-list-empty">Loading conversations…</div> : visibleConversations.length === 0 ? <div className="sms-list-empty"><Inbox size={25}/><strong>No conversations yet</strong><span>Incoming and outgoing SMS messages will appear here.</span></div> :
              visibleConversations.map(item => {
                const lead = leads[item.id] || {}
                const name = displayName(lead)
                return <button key={item.id} className={`sms-conversation ${item.unread > 0 ? "unread" : ""} ${activeId === item.id ? "selected" : ""}`} onClick={() => setActiveId(item.id)}>
                  <div className="sms-avatar">{initials(name)}</div>
                  <div className="sms-conversation-main"><div className="sms-conversation-name"><strong>{name}</strong><time>{formatTime(item.latest.received_at)}</time></div><div className="sms-conversation-preview">{item.latest.direction === "outbound" && <span className="sms-you">You: </span>}{item.latest.message_body || "Media message"}</div><div className="sms-conversation-meta"><span>{lead.primary_phone_number || item.latest.from_number}</span>{lead.lead_source && <span>· {lead.lead_source}</span>}</div></div>
                  {item.unread > 0 && <span className="sms-unread-count">{item.unread}</span>}
                </button>
              })
            }
          </div>
        </aside>
        <section className={activeId ? "sms-thread-panel" : "sms-thread-panel sms-thread-placeholder"}>
          {activeId ? <>
            <div className="sms-thread-header">
              <button className="sms-back-mobile" onClick={() => setActiveId(null)} aria-label="Back to conversations"><ArrowLeft size={18}/></button>
              <div className="sms-avatar">{initials(customerName)}</div>
              <div className="sms-thread-heading"><strong>{customerName}</strong><span>{activeLead.primary_phone_number || activeLead.secondary_phone_number || "No phone number on lead"}</span></div>
              <div className="sms-thread-count">{activeConversation?.count || thread.length} messages</div>
              <button type="button" className="sms-open-lead" onClick={openLeadDetail} disabled={leadDetailLoading}>{leadDetailLoading ? "Loading…" : <><ExternalLink size={13}/> Open lead</>}</button>
            </div>
            <div className="sms-thread-history">
              {threadLoading ? <div className="sms-list-empty">Loading message history…</div> : thread.length === 0 ? <div className="sms-list-empty">No messages in this conversation.</div> :
                thread.map(message => <div key={message.id} className={`sms-message-row ${message.direction === "outbound" ? "outbound" : "inbound"}`}>
                  <div className="sms-message-bubble"><div className="sms-message-text">{message.message_body}</div><div className="sms-message-footer"><time title={formatFullTime(message.received_at)}>{formatFullTime(message.received_at)}</time>{message.direction === "outbound" && <span className={`sms-delivery sms-${String(message.status || "").toLowerCase()}`}>{message.status === "delivered" ? <CheckCheck size={13}/> : message.status === "failed" || message.status === "undelivered" ? <AlertCircle size={13}/> : <Check size={13}/>} {statusLabel(message.status)}</span>}</div>{message.error_message && <div className="sms-message-error">{message.error_message}</div>}</div>
                </div>)
              }
            </div>
            <div className="sms-composer-disabled">
              <div><MessageSquare size={17}/><span><strong>Send SMS via ClickSend</strong><small>Messages are sent from the Homeshield dedicated number. STOP replies suppress future marketing messages.</small></span></div>
              <form className="sms-composer-row" onSubmit={sendMessage}><input value={draft} onChange={event => setDraft(event.target.value)} disabled={sending} maxLength={1600} placeholder="Type a message…" aria-label="SMS message"/><button type="submit" disabled={sending || !draft.trim()} title="Send SMS"><Send size={16}/></button></form>
            </div>
          </> : <div className="sms-no-selection"><MessageSquare size={36}/><strong>Select a conversation</strong><span>Choose a customer on the left to view their message history.</span></div>}
        </section>
        <aside className={activeId ? "sms-customer-panel" : "sms-customer-panel sms-mobile-hidden"}>
          {activeId ? <>
            <div className="sms-customer-card-top"><div className="sms-avatar large">{initials(customerName)}</div><div className="sms-customer-identity"><strong>{customerName}</strong><span>{activeLead.lead_source || "Lead source not recorded"}</span></div></div>
            <div className="sms-customer-details"><div className="sms-details-heading">CUSTOMER DETAILS</div>
              <div><Phone size={15}/><span><small>Phone</small><strong>{activeLead.primary_phone_number || "Not recorded"}</strong>{activeLead.secondary_phone_number && <strong>{activeLead.secondary_phone_number}</strong>}</span></div>
              <div><Mail size={15}/><span><small>Email</small><strong>{activeLead.email || "Not recorded"}</strong></span></div>
              <div><MapPin size={15}/><span><small>Address</small><strong>{[activeLead.address, activeLead.postcode].filter(Boolean).join(", ") || "Not recorded"}</strong></span></div>
              <div><UserRound size={15}/><span><small>Disposition</small><strong>{activeLead.disposition || "Not recorded"}</strong></span></div>
              <div><Clock3 size={15}/><span><small>Hotkey status</small><strong>{activeLead.hotkey_status || "Not recorded"}</strong></span></div>
            </div>
            <button type="button" className="sms-customer-open-lead" onClick={openLeadDetail} disabled={leadDetailLoading}>{leadDetailLoading ? "Loading lead…" : <><ExternalLink size={14}/> Open full lead record</>}</button>
            <div className="sms-customer-footer"><span>Lead reference</span><code>{activeId}</code></div>
          </> : <div className="sms-customer-empty">Customer details appear here.</div>}
        </aside>
      </div>
      {leadDetailError && <div className="sms-error"><AlertCircle size={16}/>{leadDetailError}</div>}
      {unmatchedSelected && <div className="sms-lead-modal-backdrop" role="presentation" onClick={() => setUnmatchedSelected(null)}>
        <section className="sms-new-conversation-modal" role="dialog" aria-modal="true" aria-label="Match unmatched SMS reply" onClick={event => event.stopPropagation()}>
          <header><div><span>UNMATCHED INBOUND SMS</span><h2>Match reply to a lead</h2><p>From {unmatchedSelected.from_number} · {formatFullTime(unmatchedSelected.received_at)}</p></div><button type="button" onClick={() => setUnmatchedSelected(null)} aria-label="Close"><X size={19}/></button></header>
          <div className="sms-unmatched-message">{unmatchedSelected.message_body}</div>
          <div className="sms-new-conversation-search"><Search size={17}/><input autoFocus value={leadSearch} onChange={event => searchLeads(event.target.value)} placeholder="Search lead name, phone number or postcode…"/></div>
          <div className="sms-new-conversation-results">
            {leadSearchLoading ? <div className="sms-list-empty">Searching leads…</div> : leadSearchError ? <div className="sms-new-error">{leadSearchError}</div> : leadSearch.trim().length < 2 ? <div className="sms-list-empty">Enter at least 2 characters to find the correct lead.</div> : leadSearchResults.length === 0 ? <div className="sms-list-empty">No matching leads found.</div> :
              leadSearchResults.map(lead => <button type="button" key={lead.marketing_row_id} onClick={() => manuallyMatchReply(lead)} disabled={matching}>
                <span className="sms-avatar">{initials(displayName(lead))}</span><span className="sms-new-result-main"><strong>{displayName(lead)}</strong><small>{[lead.primary_phone_number || lead.secondary_phone_number, lead.postcode, lead.lead_source].filter(Boolean).join(" · ")}</small></span><span className="sms-new-result-action">{matching ? "Matching…" : "Match"}</span>
              </button>)}
          </div>
          <footer><span>The reply will be added to the selected lead’s SMS conversation.</span></footer>
        </section>
      </div>}
      {newConversationOpen && <div className="sms-lead-modal-backdrop" role="presentation" onClick={() => setNewConversationOpen(false)}>
        <section className="sms-new-conversation-modal" role="dialog" aria-modal="true" aria-label="Start a new SMS conversation" onClick={event => event.stopPropagation()}>
          <header><div><span>CLICKSend SMS</span><h2>New conversation</h2><p>Find a lead to start a new customer text conversation.</p></div><button type="button" onClick={() => setNewConversationOpen(false)} aria-label="Close"><X size={19}/></button></header>
          <div className="sms-new-conversation-search"><Search size={17}/><input autoFocus value={leadSearch} onChange={event => searchLeads(event.target.value)} placeholder="Search name, phone number or postcode…"/></div>
          <div className="sms-new-conversation-results">
            {leadSearchLoading ? <div className="sms-list-empty">Searching leads…</div> : leadSearchError ? <div className="sms-new-error">{leadSearchError}</div> : leadSearch.trim().length < 2 ? <div className="sms-list-empty">Enter at least 2 characters to search for a lead.</div> : leadSearchResults.length === 0 ? <div className="sms-list-empty">No matching leads found.</div> :
              leadSearchResults.map(lead => <button type="button" key={lead.marketing_row_id} onClick={() => startConversation(lead)}>
                <span className="sms-avatar">{initials(displayName(lead))}</span><span className="sms-new-result-main"><strong>{displayName(lead)}</strong><small>{[lead.primary_phone_number || lead.secondary_phone_number, lead.postcode, lead.lead_source].filter(Boolean).join(" · ")}</small></span><span className="sms-new-result-action">Select</span>
              </button>)}
          </div>
          <footer><span>Selecting a lead opens a message thread. No SMS is sent until you press Send.</span></footer>
        </section>
      </div>}
      {leadDetail && <div className="sms-lead-modal-backdrop" role="presentation" onClick={() => setLeadDetail(null)}>
        <section className="sms-lead-modal" role="dialog" aria-modal="true" aria-label="Lead details" onClick={event => event.stopPropagation()}>
          <header className="sms-lead-modal-header">
            <div><span>HOMESHIELD CRM LEAD</span><h2>{displayName(leadDetail)}</h2><small>{leadDetail.postcode || "Postcode not recorded"} · {leadDetail.lead_source || "Source not recorded"}</small></div>
            <button type="button" onClick={() => setLeadDetail(null)} aria-label="Close lead details"><X size={19}/></button>
          </header>
          <div className="sms-lead-modal-body">
            <div className="sms-lead-summary">
              <div><Phone size={15}/><span><small>Primary phone</small><strong>{leadDetail.primary_phone_number || "Not recorded"}</strong></span></div>
              <div><Mail size={15}/><span><small>Email</small><strong>{leadDetail.email || "Not recorded"}</strong></span></div>
              <div><MapPin size={15}/><span><small>Address</small><strong>{[leadDetail.address, leadDetail.postcode].filter(Boolean).join(", ") || "Not recorded"}</strong></span></div>
            </div>
            <h3>Full lead record</h3>
            <div className="sms-lead-fields">
              {Object.entries(leadDetail).filter(([key]) => key !== "id").map(([key, value]) => <div className="sms-lead-field" key={key}><span>{key.replace(/_/g, " ")}</span><pre>{formatLeadValue(value)}</pre></div>)}
            </div>
          </div>
          <footer className="sms-lead-modal-footer"><span>Lead reference: {leadDetail.marketing_row_id || activeId}</span><button type="button" onClick={() => setLeadDetail(null)}>Back to SMS conversation</button></footer>
        </section>
      </div>}
    </section>
  )
}
