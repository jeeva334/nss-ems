import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle, ArrowDown, ArrowLeft, Check, CheckCheck, Download,
  FileText, Image as ImageIcon, Info, LoaderCircle, MessageCircle,
  Paperclip, PanelRightClose, PanelRightOpen, Plus, Search, Send, UsersRound, X,
} from "lucide-react";
import { useAuth } from "../hooks/AuthContext";
import {
  createOrOpenConversation, downloadMessageAttachment,
  listConversationAttachments, listConversations, listMessageContacts, listMessages,
  markConversationRead, sendMessage,
} from "../services/messageService";

const ALLOWED_EXTENSIONS = new Set(["pdf", "xlsx", "docx", "xls", "doc", "jpg", "jpeg", "png", "webp"]);
const MAX_FILES = 3;
const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
const POLL_MS = 5000;

function messageRequestId() {
  return globalThis.crypto?.randomUUID?.()
    || "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const value = Math.floor(Math.random() * 16);
      return (c === "x" ? value : (value & 0x3) | 0x8).toString(16);
    });
}

function initials(name = "") {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
}

function roleName(role = "") {
  return role.charAt(0) + role.slice(1).toLowerCase();
}

function formatTime(value, date = false) {
  if (!value) return "";
  const stamp = new Date(value);
  return new Intl.DateTimeFormat("en-IN", date
    ? { day: "numeric", month: "short", year: "numeric" }
    : { hour: "2-digit", minute: "2-digit" }).format(stamp);
}

function dayLabel(value) {
  const at = new Date(value);
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(start);
  yesterday.setDate(yesterday.getDate() - 1);
  const target = new Date(at.getFullYear(), at.getMonth(), at.getDate());
  if (target.getTime() === start.getTime()) return "Today";
  if (target.getTime() === yesterday.getTime()) return "Yesterday";
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric" }).format(at);
}

function Avatar({ name, role, size = "md" }) {
  const colors = role === "ADMIN" ? "bg-amber-100 text-amber-800" : role === "MANAGER" ? "bg-blue-100 text-blue-800" : "bg-emerald-100 text-emerald-800";
  const sizeClass = size === "lg" ? "h-12 w-12 text-base" : size === "sm" ? "h-9 w-9 text-xs" : "h-10 w-10 text-sm";
  return <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full font-semibold ${colors} ${sizeClass}`}>{initials(name)}</span>;
}

function EmptyPanel({ icon: Icon, title, detail }) {
  return <div className="flex h-full min-h-64 flex-col items-center justify-center px-7 text-center">
    <span className="grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-blue-700"><Icon size={25} aria-hidden="true" /></span>
    <h2 className="mt-4 text-base font-semibold text-slate-900">{title}</h2>
    <p className="mt-1 max-w-xs text-sm text-slate-500">{detail}</p>
  </div>;
}

function AttachmentTile({ attachment, onDownload, compact = false }) {
  const ImageIconComponent = attachment.is_image ? ImageIcon : FileText;
  const size = attachment.size_bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(attachment.size_bytes / 1024))} KB`
    : `${(attachment.size_bytes / (1024 * 1024)).toFixed(1)} MB`;
  return <div className={`flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white ${compact ? "p-2" : "p-3"}`}>
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><ImageIconComponent size={17} aria-hidden="true" /></span>
    <div className="min-w-0 flex-1">
      <p className="truncate text-xs font-semibold text-slate-800" title={attachment.original_filename}>{attachment.original_filename}</p>
      <p className="mt-0.5 text-[11px] text-slate-500">{size}</p>
    </div>
    <button type="button" onClick={() => onDownload(attachment)} aria-label={`Download ${attachment.original_filename}`}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
      <Download size={15} aria-hidden="true" />
    </button>
  </div>;
}

function NewConversationDialog({ onClose, onOpen }) {
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openingId, setOpeningId] = useState(null);
  const requestNo = useRef(0);

  useEffect(() => {
    const current = ++requestNo.current;
    const timer = window.setTimeout(() => {
      setLoading(true);
      listMessageContacts(query.trim()).then((result) => {
        if (requestNo.current === current) { setContacts(result.items || []); setError(""); }
      }).catch((err) => {
        if (requestNo.current === current) setError(err.message || "Contacts could not be loaded.");
      }).finally(() => { if (requestNo.current === current) setLoading(false); });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  async function choose(contact) {
    setOpeningId(contact.user_id);
    setError("");
    try { await onOpen(contact); }
    catch (err) { setError(err.message || "The conversation could not be opened."); }
    finally { setOpeningId(null); }
  }

  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="new-message-title" className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
      <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
        <div><h2 id="new-message-title" className="text-lg font-semibold text-slate-950">New message</h2><p className="mt-0.5 text-sm text-slate-500">Choose a permitted contact to start a direct chat.</p></div>
        <button type="button" aria-label="Close new message" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
      </div>
      <div className="p-4">
        <label htmlFor="contact-search" className="sr-only">Search permitted contacts</label>
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 focus-within:border-blue-400 focus-within:bg-white">
          <Search size={16} className="text-slate-400" aria-hidden="true" />
          <input id="contact-search" value={query} onChange={(event) => setQuery(event.target.value)} autoFocus placeholder="Search by name or role..." className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400" />
        </div>
        {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        <div className="mt-3 max-h-[55vh] overflow-y-auto">
          {loading ? <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><LoaderCircle size={17} className="animate-spin" /> Loading contacts</div>
            : contacts.length === 0 ? <EmptyPanel icon={UsersRound} title="No permitted contacts" detail={query ? "Try another name or role." : "There are no active contacts available for your account."} />
              : <ul className="divide-y divide-slate-100">{contacts.map((contact) => <li key={contact.user_id}>
                <button type="button" disabled={openingId !== null} onClick={() => choose(contact)} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left hover:bg-blue-50 disabled:opacity-60">
                  <Avatar name={contact.full_name} role={contact.role} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{contact.full_name}</span><span className="mt-0.5 block truncate text-xs text-slate-500">{roleName(contact.role)}{contact.context ? ` · ${contact.context}` : ""}</span></span>
                  {openingId === contact.user_id ? <LoaderCircle size={17} className="animate-spin text-blue-700" /> : <MessageCircle size={17} className="text-blue-700" />}
                </button>
              </li>)}</ul>}
        </div>
      </div>
    </section>
  </div>;
}

export default function MessagesPage() {
  const { user } = useAuth();
  const [conversations, setConversations] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [activeTab, setActiveTab] = useState("all");
  const [conversationSearch, setConversationSearch] = useState("");
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [beforeId, setBeforeId] = useState(null);
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState([]);
  const [sending, setSending] = useState(false);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [fileError, setFileError] = useState("");
  const [downloadingId, setDownloadingId] = useState(null);
  const [connectionState, setConnectionState] = useState("connected");
  const [showMobileChat, setShowMobileChat] = useState(false);
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [showAllMedia, setShowAllMedia] = useState(false);
  const activeIdRef = useRef(null);
  const sendLock = useRef(false);
  const listLock = useRef(false);
  const messageLock = useRef(false);
  const messageEndRef = useRef(null);
  const messageScrollRef = useRef(null);
  const wasNearBottom = useRef(true);
  const fileInputRef = useRef(null);
  const previousUnreadRef = useRef(null);
  const previousUnreadByConversation = useRef(new Map());

  const selected = useMemo(() => conversations.find((conversation) => conversation.id === selectedId) || null, [conversations, selectedId]);
  const visibleConversations = useMemo(() => conversations.filter((conversation) => {
    if (activeTab === "unread" && conversation.unread_count < 1) return false;
    const q = conversationSearch.trim().toLowerCase();
    return !q || `${conversation.participant.full_name} ${conversation.participant.role} ${conversation.participant.context || ""}`.toLowerCase().includes(q);
  }), [conversations, activeTab, conversationSearch]);

  const refreshConversations = useCallback(async (initial = false) => {
    if (listLock.current) return;
    listLock.current = true;
    if (initial) setListLoading(true);
    try {
      const result = await listConversations();
      const previous = previousUnreadByConversation.current;
      if (previousUnreadRef.current !== null && result.total_unread > previousUnreadRef.current) {
        const changed = (result.items || []).find((item) => item.unread_count > (previous.get(item.id) || 0));
        if (changed) setNotice(`New message from ${changed.participant.full_name}`);
      }
      previousUnreadRef.current = result.total_unread || 0;
      previousUnreadByConversation.current = new Map((result.items || []).map((item) => [item.id, item.unread_count]));
      setConversations(result.items || []);
      setListError("");
      setConnectionState("connected");
    } catch (error) {
      setConnectionState("reconnecting");
      if (initial) setListError(error.message || "Messages could not be loaded.");
    } finally {
      listLock.current = false;
      if (initial) setListLoading(false);
    }
  }, []);

  const refreshMessages = useCallback(async (conversationId, { initial = false, older = false, before = null, markRead = false } = {}) => {
    if (!conversationId || messageLock.current) { if (older) setLoadingOlder(false); return; }
    messageLock.current = true;
    if (initial) setMessagesLoading(true);
    if (older) setLoadingOlder(true);
    try {
      const params = older ? { before_id: before, limit: 50 } : { limit: 50 };
      const result = await listMessages(conversationId, params);
      if (activeIdRef.current !== conversationId) return;
      if (older) {
        setMessages((current) => {
          const existing = new Set(current.map((message) => message.id));
          return [...result.items.filter((message) => !existing.has(message.id)), ...current];
        });
      } else if (initial) {
        setMessages(result.items || []);
      } else {
        setMessages((current) => {
          const byId = new Map(current.map((message) => [message.id, message]));
          for (const message of result.items || []) byId.set(message.id, message);
          return [...byId.values()].sort((left, right) => left.id - right.id);
        });
      }
      if (initial || older) {
        setHasMore(Boolean(result.has_more));
        setBeforeId(result.next_before_id || null);
      }
      setPageError("");
      setConnectionState("connected");
      const throughMessageId = result.items?.at(-1)?.id;
      if (markRead && throughMessageId) {
        await markConversationRead(conversationId, throughMessageId);
        await refreshConversations();
      }
    } catch (error) {
      setConnectionState("reconnecting");
      if (initial || older) setPageError(error.message || "Messages could not be loaded.");
    } finally {
      messageLock.current = false;
      if (initial) setMessagesLoading(false);
      if (older) setLoadingOlder(false);
    }
  }, [refreshConversations]);

  useEffect(() => { refreshConversations(true); }, [refreshConversations]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      await refreshConversations();
      const current = activeIdRef.current;
      if (current && !cancelled) await refreshMessages(current, { markRead: true });
    };
    const timer = window.setInterval(refresh, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [refreshConversations, refreshMessages]);

  useEffect(() => {
    if (!selectedId) return undefined;
    let active = true;
    setMessages([]);
    setAttachments([]);
    setPageError("");
    refreshMessages(selectedId, { initial: true, markRead: true });
    listConversationAttachments(selectedId).then((result) => {
      if (active && activeIdRef.current === selectedId) setAttachments(result.items || []);
    }).catch(() => { if (active) setAttachments([]); });
    return () => { active = false; };
  }, [selectedId, refreshMessages]);

  useEffect(() => {
    if (wasNearBottom.current) messageEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [messages]);

  useEffect(() => {
    if (!searchOpen || !selectedId || !messageSearch.trim()) { setSearchResults([]); return undefined; }
    let active = true;
    const timer = window.setTimeout(() => listMessages(selectedId, { q: messageSearch.trim(), limit: 50 })
      .then((result) => { if (active) setSearchResults(result.items || []); })
      .catch(() => { if (active) setSearchResults([]); }), 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [searchOpen, selectedId, messageSearch]);

  function openConversation(conversation) {
    activeIdRef.current = conversation.id;
    setConversations((current) => {
      const index = current.findIndex((item) => item.id === conversation.id);
      if (index < 0) return [conversation, ...current];
      return current.map((item, position) => position === index ? conversation : item);
    });
    setSelectedId(conversation.id);
    setShowMobileChat(true);
    setDraft("");
    setFiles([]);
    setMessageSearch("");
    setSearchOpen(false);
    setActiveTab("all");
  }

  async function startConversation(contact) {
    const conversation = await createOrOpenConversation(contact.user_id);
    setDialogOpen(false);
    await refreshConversations();
    openConversation(conversation);
  }

  function addFiles(selectedFiles) {
    const selectedList = Array.from(selectedFiles);
    const combined = [...files, ...selectedList];
    const size = combined.reduce((total, file) => total + file.size, 0);
    const invalid = selectedList.find((file) => {
      const extension = file.name.split(".").pop().toLowerCase();
      return !ALLOWED_EXTENSIONS.has(extension);
    });
    if (invalid) { setFileError(`${invalid.name} is not an allowed file type.`); return; }
    if (combined.length > MAX_FILES) { setFileError(`Attach up to ${MAX_FILES} files to one message.`); return; }
    if (size > MAX_TOTAL_BYTES) { setFileError("The total attachment size must be 10 MB or less."); return; }
    setFiles(combined);
    setFileError("");
  }

  async function handleSend(event) {
    event?.preventDefault();
    if (sendLock.current || !selected || (!draft.trim() && files.length === 0)) return;
    sendLock.current = true;
    setSending(true);
    setPageError("");
    setNotice("");
    const submittedDraft = draft;
    const submittedFiles = files;
    try {
      const message = await sendMessage(selected.id, {
        content: submittedDraft,
        files: submittedFiles,
        client_nonce: messageRequestId(),
      });
      if (activeIdRef.current === selected.id) {
        setMessages((current) => current.some((item) => item.id === message.id) ? current : [...current, message]);
        setDraft((current) => current === submittedDraft ? "" : current);
        setFiles((current) => current === submittedFiles ? [] : current);
        setAttachments((current) => [...message.attachments, ...current]);
      }
      await refreshConversations();
      setNotice("Message sent");
    } catch (error) {
      setPageError(error.message || "Message could not be sent. Your draft is still here.");
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }

  async function handleDownload(attachment) {
    setDownloadingId(attachment.id);
    setFileError("");
    try {
      const blob = await downloadMessageAttachment(attachment.download_url);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = attachment.original_filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setFileError(error.message || "The file could not be downloaded."); }
    finally { setDownloadingId(null); }
  }

  function selectSearchResult(message) {
    if (!messages.some((current) => current.id === message.id)) setMessages((current) => [...current, message].sort((a, b) => a.id - b.id));
    window.setTimeout(() => document.getElementById(`message-${message.id}`)?.scrollIntoView?.({ behavior: "smooth", block: "center" }), 80);
  }

  const groupedMessages = useMemo(() => {
    const groups = [];
    let currentDate = "";
    for (const message of messages) {
      const label = dayLabel(message.created_at);
      if (label !== currentDate) { groups.push({ type: "date", id: `date-${message.id}`, label }); currentDate = label; }
      groups.push({ type: "message", id: message.id, message });
    }
    return groups;
  }, [messages]);

  const unreadConversations = conversations.filter((conversation) => conversation.unread_count > 0).length;

  return <div className="mx-auto max-w-[1700px]">
    <header className="mb-5">
      <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">Team workspace</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Messages</h1><p className="mt-1 text-sm text-slate-500">Communicate with your team.</p></div>
    </header>

    {connectionState === "reconnecting" && <div role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><LoaderCircle size={14} className="animate-spin" /> Connection interrupted. Retrying and syncing recent messages…</div>}
    {notice && <div role="status" className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{notice}</div>}
    <section aria-label="Messages" className="grid min-h-[calc(100vh-13rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:grid-cols-[290px_minmax(0,1fr)_280px]">
      <aside className={`${showMobileChat ? "hidden" : "flex"} min-h-[660px] flex-col border-r border-slate-200 bg-slate-50/70 lg:flex`} aria-label="Conversation list">
        <div className="border-b border-slate-200 p-4">
          <div className="flex items-center justify-between gap-2"><div><h2 className="text-sm font-semibold text-slate-900">Conversations</h2><p className="mt-0.5 text-[11px] text-slate-500">{conversations.length} direct chats</p></div><button type="button" onClick={() => setDialogOpen(true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white shadow-sm hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"><Plus size={15} /> New</button></div>
          <label className="mt-4 flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:border-blue-400"><Search size={15} className="shrink-0 text-slate-400" /><input aria-label="Search conversations" value={conversationSearch} onChange={(event) => setConversationSearch(event.target.value)} placeholder="Search by name or role..." className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400" /></label>
          <div className="mt-3 flex gap-1 rounded-lg bg-slate-200/70 p-1" role="tablist" aria-label="Conversation filter">
            <button role="tab" aria-selected={activeTab === "all"} onClick={() => setActiveTab("all")} className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium ${activeTab === "all" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>All</button>
            <button role="tab" aria-selected={activeTab === "unread"} onClick={() => setActiveTab("unread")} className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${activeTab === "unread" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>Unread{unreadConversations > 0 && <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] text-blue-800">{unreadConversations}</span>}</button>
          </div>
        </div>
        {listError && <div role="alert" className="m-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{listError}<button type="button" onClick={() => refreshConversations(true)} className="ml-1 underline">Retry</button></div>}
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {listLoading ? <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500"><LoaderCircle size={16} className="animate-spin" />Loading conversations</div>
            : visibleConversations.length === 0 ? <div className="px-4 py-14 text-center"><span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-white text-slate-500"><MessageCircle size={20} /></span><p className="mt-3 text-sm font-semibold text-slate-800">{activeTab === "unread" ? "All caught up" : conversationSearch ? "No matches" : "No conversations yet"}</p><p className="mt-1 text-xs leading-5 text-slate-500">{activeTab === "unread" ? "Unread conversations will appear here." : "Start a direct conversation with one of your permitted contacts."}</p>{activeTab !== "unread" && <button type="button" onClick={() => setDialogOpen(true)} className="mt-4 text-xs font-semibold text-blue-700 hover:underline">Start a conversation</button>}</div>
              : <ul className="space-y-1">{visibleConversations.map((conversation) => {
                const peer = conversation.participant;
                const preview = conversation.last_message;
                return <li key={conversation.id}><button type="button" onClick={() => openConversation(conversation)} aria-current={selectedId === conversation.id ? "true" : undefined}
                  className={`flex w-full items-start gap-3 rounded-xl p-3 text-left transition-colors ${selectedId === conversation.id ? "bg-blue-100/80 ring-1 ring-blue-200" : "hover:bg-white"}`}>
                  <Avatar name={peer.full_name} role={peer.role} />
                  <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className="truncate text-xs font-semibold text-slate-900">{peer.full_name}</span><span className="shrink-0 text-[10px] text-slate-400">{formatTime(preview?.created_at)}</span></span>
                    <span className="mt-0.5 block truncate text-[10px] text-slate-500">{roleName(peer.role)}{peer.context ? ` · ${peer.context}` : ""}</span>
                    <span className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">{preview?.attachment_count > 0 && <Paperclip size={12} aria-label="Attachment" />}<span className="truncate">{preview ? (preview.content || "File attachment") : "No messages yet"}</span>{conversation.unread_count > 0 && <span aria-label={`${conversation.unread_count} unread`} className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-blue-700 px-1 text-[10px] font-semibold text-white">{conversation.unread_count > 99 ? "99+" : conversation.unread_count}</span>}</span>
                  </span>
                </button></li>;
              })}</ul>}
        </div>
        <div className="border-t border-slate-200 px-4 py-3 text-[10px] text-slate-500">Private conversations · Updates every 5 seconds</div>
      </aside>

      <section className={`${showMobileChat || !selected ? "flex" : "hidden lg:flex"} min-h-[660px] min-w-0 flex-col bg-white`} aria-label="Chat window">
        {!selected ? <EmptyPanel icon={MessageCircle} title="Your team, in one place" detail="Select a conversation or start a new direct message with an authorized contact." /> : <>
          <header className="flex min-h-[72px] items-center gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
            <button type="button" onClick={() => setShowMobileChat(false)} aria-label="Back to conversations" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden"><ArrowLeft size={18} /></button>
            <Avatar name={selected.participant.full_name} role={selected.participant.role} size="sm" />
            <div className="min-w-0 flex-1"><h2 className="truncate text-sm font-semibold text-slate-950">{selected.participant.full_name}</h2><p className="mt-0.5 truncate text-[11px] text-slate-500">{roleName(selected.participant.role)}{selected.participant.context ? ` · ${selected.participant.context}` : ""}</p></div>
            {searchOpen && <div className="hidden min-w-36 max-w-52 flex-1 items-center gap-1 rounded-lg border border-slate-200 px-2 sm:flex"><Search size={14} className="text-slate-400" /><input autoFocus aria-label="Search this conversation" value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} placeholder="Search messages" className="h-8 min-w-0 flex-1 text-xs outline-none" /></div>}
            <button type="button" aria-label="Search conversation" onClick={() => { setSearchOpen((open) => !open); setMessageSearch(""); }} className={`grid h-9 w-9 place-items-center rounded-lg ${searchOpen ? "bg-blue-50 text-blue-700" : "text-slate-500 hover:bg-slate-100"}`}><Search size={17} /></button>
            <button type="button" aria-label={infoOpen ? "Hide contact information" : "Show contact information"} onClick={() => setInfoOpen((open) => !open)} className="hidden h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 lg:grid">{infoOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}</button>
          </header>
          {searchOpen && <div className="border-b border-slate-100 px-4 py-2 sm:hidden"><input aria-label="Search this conversation" value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} placeholder="Search messages" className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs outline-none focus:border-blue-400" /></div>}
          {searchOpen && messageSearch.trim() && <div className="max-h-40 overflow-y-auto border-b border-slate-100 bg-slate-50 px-3 py-2">{searchResults.length ? searchResults.map((message) => <button key={message.id} onClick={() => selectSearchResult(message)} className="block w-full truncate rounded-lg px-2 py-1.5 text-left text-xs text-slate-700 hover:bg-white">{message.sender_name}: {message.content || "File attachment"}</button>) : <p className="px-2 py-2 text-xs text-slate-500">No matching messages.</p>}</div>}
          <div ref={messageScrollRef} onScroll={(event) => { const node = event.currentTarget; wasNearBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 100; }} className="relative min-h-0 flex-1 overflow-y-auto bg-[#f7f8fa] px-4 py-5 sm:px-7">
            {hasMore && <div className="mb-4 text-center"><button type="button" disabled={messagesLoading || loadingOlder} onClick={() => refreshMessages(selected.id, { older: true, before: beforeId })} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 shadow-sm hover:text-blue-700 disabled:opacity-60">{loadingOlder ? <LoaderCircle size={13} className="animate-spin" /> : <ArrowDown size={13} className="rotate-180" />} Load older messages</button></div>}
            {messagesLoading && messages.length === 0 ? <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" />Loading conversation</div>
              : pageError && messages.length === 0 ? <div role="alert" className="mx-auto mt-12 max-w-sm rounded-xl border border-rose-200 bg-white p-4 text-center text-sm text-rose-700">{pageError}<button type="button" onClick={() => refreshMessages(selected.id, { initial: true, markRead: true })} className="mt-2 block w-full font-semibold underline">Retry</button></div>
                : messages.length === 0 ? <EmptyPanel icon={MessageCircle} title="Start the conversation" detail="Send a message or a permitted file to begin this private chat." />
                  : <div className="mx-auto max-w-3xl space-y-1">{groupedMessages.map((item) => item.type === "date" ? <div key={item.id} className="flex justify-center py-4"><span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[10px] font-medium text-slate-500 shadow-sm">{item.label}</span></div> : (() => {
                    const message = item.message;
                    const own = message.sender_id === user?.id;
                    return <article id={`message-${message.id}`} key={message.id} className={`flex ${own ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 shadow-sm sm:max-w-[78%] ${own ? "rounded-br-md bg-emerald-100 text-slate-900" : "rounded-bl-md border border-slate-200 bg-white text-slate-800"}`}>
                        {!own && <p className="mb-1 text-[10px] font-semibold text-blue-700">{message.sender_name}</p>}
                        {message.content && <p className="whitespace-pre-wrap break-words text-sm leading-5">{message.content}</p>}
                        {message.attachments?.length > 0 && <div className={`mt-2 space-y-2 ${message.content ? "border-t border-black/5 pt-2" : ""}`}>{message.attachments.map((attachment) => <AttachmentTile key={attachment.id} attachment={attachment} onDownload={handleDownload} compact />)}</div>}
                        <div className={`mt-1.5 flex items-center justify-end gap-1.5 text-[10px] ${own ? "text-emerald-800/70" : "text-slate-400"}`}><time dateTime={message.created_at}>{formatTime(message.created_at)}</time>{own && (message.is_read ? <CheckCheck size={13} aria-label="Read" /> : <Check size={13} aria-label="Sent" />)}</div>
                      </div>
                    </article>;
                  })())}<div ref={messageEndRef} /></div>}
          </div>
          <div className="border-t border-slate-200 bg-white px-3 py-3 sm:px-5">
            {pageError && messages.length > 0 && <p role="alert" className="mb-2 flex items-center gap-1.5 text-xs text-rose-700"><AlertCircle size={14} />{pageError}</p>}
            {fileError && <p role="alert" className="mb-2 text-xs text-rose-700">{fileError}</p>}
            {files.length > 0 && <div className="mb-2 flex flex-wrap gap-2">{files.map((file, index) => <span key={`${file.name}-${index}`} className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] text-blue-900"><Paperclip size={12} /><span className="max-w-52 truncate">{file.name}</span><span className="shrink-0 text-blue-700/70">{file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / (1024 * 1024)).toFixed(1)} MB`}</span><button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((_, position) => position !== index))}><X size={13} /></button></span>)}</div>}
            <form onSubmit={handleSend} className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-2 focus-within:border-blue-300 focus-within:bg-white">
              <input ref={fileInputRef} type="file" multiple accept=".pdf,.xlsx,.docx,.xls,.doc,.jpg,.jpeg,.png,.webp" className="sr-only" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} aria-label="Choose attachments" />
              <button type="button" aria-label="Attach files" disabled={sending} onClick={() => fileInputRef.current?.click()} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-blue-700 disabled:opacity-50"><Paperclip size={18} /></button>
              <textarea aria-label="Type a message" placeholder="Type a message..." value={draft} maxLength={4000} rows={1}
                onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); handleSend(); } }}
                className="max-h-28 min-h-9 min-w-0 flex-1 resize-y bg-transparent px-1 py-2 text-sm outline-none placeholder:text-slate-400" />
              <button type="submit" disabled={sending || (!draft.trim() && files.length === 0)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300"><Send size={14} />{sending ? "Sending" : "Send"}</button>
            </form>
            <p className="mt-1.5 px-1 text-[10px] text-slate-400">Enter to send · Shift + Enter for a new line · Up to 3 files, 10 MB total</p>
          </div>
        </>}
      </section>

      {selected && infoOpen && <aside className="hidden min-h-[660px] border-l border-slate-200 bg-slate-50/60 p-4 lg:block" aria-label="Contact information">
        <div className="flex flex-col items-center border-b border-slate-200 pb-5 pt-3 text-center"><Avatar name={selected.participant.full_name} role={selected.participant.role} size="lg" /><h2 className="mt-3 text-sm font-semibold text-slate-950">{selected.participant.full_name}</h2><p className="mt-1 text-xs text-slate-500">{roleName(selected.participant.role)}</p>{selected.participant.context && <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><Info size={13} />{selected.participant.context}</p>}</div>
        <div className="mt-4"><div className="flex items-center justify-between"><h3 className="text-xs font-semibold text-slate-900">Shared files <span className="ml-1 font-normal text-slate-400">{attachments.filter((file) => !file.is_image).length}</span></h3>{attachments.filter((file) => !file.is_image).length > 5 && <button type="button" onClick={() => setShowAllFiles((value) => !value)} className="text-[10px] font-medium text-blue-700 hover:underline">{showAllFiles ? "Show less" : "View all"}</button>}</div><div className="mt-2 space-y-2">{attachments.filter((file) => !file.is_image).slice(0, showAllFiles ? 100 : 5).map((attachment) => <AttachmentTile key={attachment.id} attachment={attachment} onDownload={handleDownload} compact />)}{attachments.every((file) => file.is_image) && <p className="rounded-lg border border-dashed border-slate-200 bg-white p-3 text-center text-[11px] text-slate-400">No files shared yet</p>}</div></div>
        <div className="mt-5"><div className="flex items-center justify-between"><h3 className="text-xs font-semibold text-slate-900">Shared media <span className="ml-1 font-normal text-slate-400">{attachments.filter((file) => file.is_image).length}</span></h3>{attachments.filter((file) => file.is_image).length > 6 && <button type="button" onClick={() => setShowAllMedia((value) => !value)} className="text-[10px] font-medium text-blue-700 hover:underline">{showAllMedia ? "Show less" : "View all"}</button>}</div><div className="mt-2 grid grid-cols-3 gap-2">{attachments.filter((file) => file.is_image).slice(0, showAllMedia ? 100 : 6).map((attachment) => <button key={attachment.id} type="button" title={`Download ${attachment.original_filename}`} onClick={() => handleDownload(attachment)} className="grid aspect-square place-items-center overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-blue-300 hover:text-blue-700"><ImageIcon size={18} /></button>)}{attachments.filter((file) => file.is_image).length === 0 && <p className="col-span-3 rounded-lg border border-dashed border-slate-200 bg-white p-3 text-center text-[11px] text-slate-400">No media shared yet</p>}</div></div>
        {downloadingId && <p role="status" className="mt-3 text-[11px] text-slate-500">Preparing secure download…</p>}
      </aside>}
    </section>
    {dialogOpen && <NewConversationDialog onClose={() => setDialogOpen(false)} onOpen={startConversation} />}
  </div>;
}
