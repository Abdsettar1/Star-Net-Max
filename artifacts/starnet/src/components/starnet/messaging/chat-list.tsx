"use client"

/**
 * Chat List — Telegram-style sidebar.
 *
 * Three tabs:
 *   1. "محادثات" — existing chats (search filters local conversations).
 *   2. "طلبات"   — incoming + outgoing friend requests, accept/reject.
 *   3. "اكتشاف"  — search the identity directory by id / username and
 *                   send friend requests; only accepted requests turn
 *                   into chat-startable contacts.
 */

import { useEffect, useMemo, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import {
  Search,
  Plus,
  Pin,
  VolumeX,
  Check,
  CheckCheck,
  Users,
  Shield,
  MessageSquare,
  UserPlus,
  UserCheck,
  Clock3,
  Inbox,
  X,
  ArrowUpRight,
  Loader2,
} from "lucide-react"
import { toast } from "sonner"
import {
  messagingEngine,
  type Chat,
  type Contact,
  type FriendRequest,
  type IdentityLookupResult,
} from "@/lib/starnet/messaging"
import { cn } from "@/lib/utils"

interface ChatListProps {
  onSelectChat: (chatId: string) => void
  selectedChatId?: string
  identity: { id: string }
}

type Tab = "chats" | "requests" | "discover"

export default function ChatList({
  onSelectChat,
  selectedChatId,
  identity,
}: ChatListProps) {
  const [chats, setChats] = useState<Chat[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [requests, setRequests] = useState<FriendRequest[]>([])
  const [searchQuery, setSearchQuery] = useState("")
  const [tab, setTab] = useState<Tab>("chats")

  // Discovery
  const [discoverQuery, setDiscoverQuery] = useState("")
  const [discoverLoading, setDiscoverLoading] = useState(false)
  const [discoverResults, setDiscoverResults] = useState<IdentityLookupResult[]>([])
  const [sendingTo, setSendingTo] = useState<string | null>(null)

  // New chat from contacts modal (kept for direct + button)
  const [showNewChat, setShowNewChat] = useState(false)

  useEffect(() => {
    let cancelled = false
    void messagingEngine.initialize(identity.id).then(() => {
      if (cancelled) return
      setChats(messagingEngine.getChats())
      setContacts(messagingEngine.getContacts())
      setRequests(messagingEngine.getPendingRequests())
    })

    const refreshChats = () => setChats(messagingEngine.getChats())
    const refreshContacts = () => setContacts(messagingEngine.getContacts())
    const refreshRequests = () =>
      setRequests(messagingEngine.getPendingRequests())

    messagingEngine.on("chatUpdated", refreshChats)
    messagingEngine.on("messageSent", refreshChats)
    messagingEngine.on("chatCreated", refreshChats)
    messagingEngine.on("contactAdded", refreshContacts)
    messagingEngine.on("friendRequestSent", refreshRequests)
    messagingEngine.on("friendRequestAccepted", () => {
      refreshRequests()
      refreshContacts()
    })
    messagingEngine.on("friendRequestRejected", refreshRequests)

    return () => {
      cancelled = true
      messagingEngine.off("chatUpdated", refreshChats)
      messagingEngine.off("messageSent", refreshChats)
      messagingEngine.off("chatCreated", refreshChats)
      messagingEngine.off("contactAdded", refreshContacts)
      messagingEngine.off("friendRequestSent", refreshRequests)
      messagingEngine.off("friendRequestAccepted", refreshRequests)
      messagingEngine.off("friendRequestRejected", refreshRequests)
    }
  }, [identity.id])

  // Live discover search (debounced)
  useEffect(() => {
    if (tab !== "discover") return
    const q = discoverQuery.trim()
    if (q.length < 2) {
      setDiscoverResults([])
      return
    }
    let cancelled = false
    setDiscoverLoading(true)
    const handle = window.setTimeout(async () => {
      try {
        const results = await messagingEngine.lookupIdentity(q)
        if (!cancelled) setDiscoverResults(results)
      } finally {
        if (!cancelled) setDiscoverLoading(false)
      }
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [discoverQuery, tab])

  const filteredChats = useMemo(() => {
    return chats.filter((chat) => {
      if (chat.isArchived) return false
      if (!searchQuery) return true
      const partner = messagingEngine.getChatPartner(chat)
      const name = chat.name || partner?.displayName || ""
      return name.toLowerCase().includes(searchQuery.toLowerCase())
    })
  }, [chats, searchQuery])

  const incomingCount = requests.filter((r) => r.toId === identity.id).length

  const handleSendRequest = async (target: IdentityLookupResult) => {
    setSendingTo(target.id)
    try {
      await messagingEngine.sendFriendRequest(target.id)
      toast.success("تم إرسال طلب الصداقة")
      const refreshed = await messagingEngine.lookupIdentity(discoverQuery.trim())
      setDiscoverResults(refreshed)
    } catch (err) {
      toast.error("تعذّر إرسال الطلب", {
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setSendingTo(null)
    }
  }

  const handleAccept = async (req: FriendRequest) => {
    try {
      const contact = await messagingEngine.acceptFriendRequest(req.id)
      toast.success("تمت إضافة جهة الاتصال")
      if (contact) {
        const chat = await messagingEngine.createChat(contact.id)
        onSelectChat(chat.id)
        setTab("chats")
      }
    } catch (err) {
      toast.error("تعذّر قبول الطلب", {
        description: err instanceof Error ? err.message : undefined,
      })
    }
  }

  const handleReject = async (req: FriendRequest) => {
    try {
      await messagingEngine.rejectFriendRequest(req.id)
      toast("تم رفض الطلب")
    } catch (err) {
      toast.error("تعذّر رفض الطلب", {
        description: err instanceof Error ? err.message : undefined,
      })
    }
  }

  const handleStartChatWithContact = async (contactId: string) => {
    const chat = await messagingEngine.createChat(contactId)
    setShowNewChat(false)
    setTab("chats")
    onSelectChat(chat.id)
  }

  const getStatusIcon = (status?: string) => {
    switch (status) {
      case "read":
        return <CheckCheck className="w-3.5 md:w-4 h-3.5 md:h-4 text-teal-400" />
      case "delivered":
        return <CheckCheck className="w-3.5 md:w-4 h-3.5 md:h-4 text-slate-500" />
      case "sent":
        return <Check className="w-3.5 md:w-4 h-3.5 md:h-4 text-slate-500" />
      default:
        return null
    }
  }

  return (
    <div className="h-full flex flex-col bg-[#0a0f18] border-l border-[#1e293b]/50">
      {/* Header */}
      <div className="p-3 md:p-4 border-b border-[#1e293b]/50">
        <div className="flex items-center justify-between mb-3 md:mb-4">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-teal-400" />
            <h2 className="text-base md:text-lg font-semibold text-white">
              الرسائل
            </h2>
          </div>
          <button
            onClick={() => setShowNewChat(true)}
            className="p-2 rounded-lg bg-teal-500 hover:bg-teal-400 transition-colors"
            title="محادثة جديدة"
          >
            <Plus className="w-4 h-4 text-[#080c14]" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex rounded-lg bg-[#0d1117] border border-[#1e293b]/50 p-0.5 mb-3">
          <button
            onClick={() => setTab("chats")}
            className={cn(
              "flex-1 py-1.5 text-xs rounded-md transition-colors",
              tab === "chats"
                ? "bg-teal-500/15 text-teal-300"
                : "text-slate-400 hover:text-slate-200",
            )}
          >
            محادثات
          </button>
          <button
            onClick={() => setTab("requests")}
            className={cn(
              "flex-1 py-1.5 text-xs rounded-md transition-colors flex items-center justify-center gap-1",
              tab === "requests"
                ? "bg-teal-500/15 text-teal-300"
                : "text-slate-400 hover:text-slate-200",
            )}
          >
            طلبات
            {incomingCount > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-teal-500 text-[#080c14] text-[10px] font-bold flex items-center justify-center">
                {incomingCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab("discover")}
            className={cn(
              "flex-1 py-1.5 text-xs rounded-md transition-colors",
              tab === "discover"
                ? "bg-teal-500/15 text-teal-300"
                : "text-slate-400 hover:text-slate-200",
            )}
          >
            اكتشاف
          </button>
        </div>

        {/* Search bar */}
        {tab === "chats" && (
          <div className="relative">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="البحث في المحادثات..."
              className="w-full pr-10 pl-4 py-2 md:py-2.5 rounded-xl bg-[#0d1117] border border-[#1e293b]/50 text-white placeholder-slate-500 text-sm outline-none focus:border-teal-500/50 transition-colors"
              dir="rtl"
            />
          </div>
        )}
        {tab === "discover" && (
          <div className="relative">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              value={discoverQuery}
              onChange={(e) => setDiscoverQuery(e.target.value)}
              placeholder="ابحث بالـ ID أو @اسم المستخدم..."
              className="w-full pr-10 pl-4 py-2 md:py-2.5 rounded-xl bg-[#0d1117] border border-[#1e293b]/50 text-white placeholder-slate-500 text-sm outline-none focus:border-teal-500/50 transition-colors"
              dir="rtl"
            />
          </div>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto scrollbar-hide">
        {/* CHATS TAB */}
        {tab === "chats" && (
          <>
            <AnimatePresence>
              {filteredChats.map((chat) => {
                const partner = messagingEngine.getChatPartner(chat)
                const isGroup = chat.type === "group"
                const name = chat.name || partner?.displayName || "محادثة"
                const avatar = chat.avatar || partner?.avatar
                const isOnline = partner?.isOnline
                const lastMessage = chat.lastMessage
                const isMine = lastMessage?.senderId === identity.id

                return (
                  <motion.div
                    key={chat.id}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    onClick={() => onSelectChat(chat.id)}
                    className={cn(
                      "flex items-center gap-3 p-3 mx-2 my-1 rounded-xl cursor-pointer transition-all",
                      selectedChatId === chat.id
                        ? "bg-teal-500/10 border border-teal-500/30"
                        : "hover:bg-[#0d1117] border border-transparent",
                    )}
                  >
                    <div className="relative flex-shrink-0">
                      <div className="w-11 md:w-12 h-11 md:h-12 rounded-full bg-gradient-to-br from-teal-500 to-cyan-500 flex items-center justify-center overflow-hidden">
                        {avatar ? (
                          <img
                            src={avatar}
                            alt={name}
                            className="w-full h-full object-cover"
                          />
                        ) : isGroup ? (
                          <Users className="w-5 h-5 text-white" />
                        ) : (
                          <span className="text-base md:text-lg font-semibold text-white">
                            {name.charAt(0)}
                          </span>
                        )}
                      </div>
                      {isOnline && !isGroup && (
                        <div className="absolute bottom-0 left-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#0a0f18]" />
                      )}
                      {chat.isPinned && (
                        <div className="absolute -top-1 -right-1 w-4 md:w-5 h-4 md:h-5 rounded-full bg-[#0a0f18] flex items-center justify-center">
                          <Pin className="w-2.5 md:w-3 h-2.5 md:h-3 text-teal-400" />
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-white truncate text-sm md:text-base">
                            {name}
                          </span>
                          {partner?.isVerified && (
                            <Shield className="w-3 md:w-3.5 h-3 md:h-3.5 text-teal-400" />
                          )}
                          {chat.isMuted && (
                            <VolumeX className="w-3 md:w-3.5 h-3 md:h-3.5 text-slate-500" />
                          )}
                        </div>
                        <span className="text-[10px] md:text-xs text-slate-500 flex-shrink-0">
                          {lastMessage &&
                            messagingEngine.formatTimestamp(lastMessage.timestamp)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isMine && getStatusIcon(lastMessage?.status)}
                          <p className="text-xs md:text-sm text-slate-400 truncate">
                            {isGroup && lastMessage && !isMine && (
                              <span className="text-teal-400">
                                {messagingEngine
                                  .getContact(lastMessage.senderId)
                                  ?.displayName?.split(" ")[0]}
                                :{" "}
                              </span>
                            )}
                            {lastMessage?.content || "ابدأ المحادثة"}
                          </p>
                        </div>
                        {chat.unreadCount > 0 && (
                          <div className="flex-shrink-0 min-w-[18px] md:min-w-[20px] h-[18px] md:h-5 px-1.5 rounded-full bg-teal-500 flex items-center justify-center">
                            <span className="text-[10px] md:text-xs font-semibold text-[#080c14]">
                              {chat.unreadCount > 99 ? "99+" : chat.unreadCount}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )
              })}
            </AnimatePresence>

            {filteredChats.length === 0 && (
              <div className="flex flex-col items-center justify-center py-12 px-4">
                <div className="w-14 md:w-16 h-14 md:h-16 rounded-full bg-[#0d1117] flex items-center justify-center mb-4">
                  <MessageSquare className="w-7 md:w-8 h-7 md:h-8 text-slate-600" />
                </div>
                <p className="text-slate-500 text-center text-sm">
                  {searchQuery ? "لا توجد نتائج" : "لا توجد محادثات بعد"}
                </p>
                {!searchQuery && (
                  <button
                    onClick={() => setTab("discover")}
                    className="mt-3 text-teal-400 text-xs hover:underline"
                  >
                    ابحث عن أصدقاء →
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {/* REQUESTS TAB */}
        {tab === "requests" && (
          <div className="p-2 space-y-2">
            {requests.length === 0 && (
              <div className="flex flex-col items-center justify-center py-12 px-4">
                <Inbox className="w-10 h-10 text-slate-600 mb-3" />
                <p className="text-slate-500 text-sm">لا توجد طلبات معلقة</p>
              </div>
            )}
            {requests.map((req) => {
              const isIncoming = req.toId === identity.id
              return (
                <div
                  key={req.id}
                  className="rounded-xl bg-[#0d1117] border border-[#1e293b] p-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-teal-500/30 to-cyan-500/30 border border-teal-500/30 flex items-center justify-center text-teal-300 font-semibold">
                      {(isIncoming ? req.fromDisplayName : "")?.charAt(0) || "?"}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        {isIncoming ? (
                          <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400 rotate-180" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5 text-amber-400" />
                        )}
                        <span className="text-sm text-white font-medium truncate">
                          {isIncoming
                            ? req.fromDisplayName ?? req.fromId.slice(0, 12)
                            : `إلى ${req.toId.slice(0, 12)}…`}
                        </span>
                      </div>
                      {req.fromUsername && isIncoming && (
                        <div className="text-[11px] text-slate-500 mb-1">
                          @{req.fromUsername}
                        </div>
                      )}
                      {req.message && (
                        <p className="text-xs text-slate-400 mb-2 leading-relaxed">
                          "{req.message}"
                        </p>
                      )}
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-[10px] text-slate-500 flex items-center gap-1">
                          <Clock3 className="w-3 h-3" />
                          {messagingEngine.formatTimestamp(req.createdAt)}
                        </span>
                        {isIncoming ? (
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => handleReject(req)}
                              className="px-2.5 py-1 rounded-md bg-[#16162a] text-slate-300 text-xs hover:bg-rose-500/20 hover:text-rose-300 transition-colors flex items-center gap-1"
                            >
                              <X className="w-3 h-3" /> رفض
                            </button>
                            <button
                              onClick={() => handleAccept(req)}
                              className="px-2.5 py-1 rounded-md bg-teal-500 text-[#080c14] text-xs font-medium hover:bg-teal-400 transition-colors flex items-center gap-1"
                            >
                              <UserCheck className="w-3 h-3" /> قبول
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-amber-400">
                            بانتظار الرد
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* DISCOVER TAB */}
        {tab === "discover" && (
          <div className="p-2 space-y-2">
            {discoverQuery.trim().length < 2 && (
              <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
                <UserPlus className="w-10 h-10 text-slate-600 mb-3" />
                <p className="text-slate-400 text-sm mb-1">
                  ابحث عن مستخدمين بالـ ID
                </p>
                <p className="text-slate-600 text-xs">
                  اكتب على الأقل حرفين للبحث في دليل الهويات
                </p>
              </div>
            )}
            {discoverLoading && discoverQuery.trim().length >= 2 && (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="w-5 h-5 animate-spin text-teal-400" />
              </div>
            )}
            {!discoverLoading &&
              discoverQuery.trim().length >= 2 &&
              discoverResults.length === 0 && (
                <div className="text-center py-10 text-slate-500 text-sm">
                  لا توجد هويات مطابقة
                </div>
              )}
            {discoverResults.map((res) => (
              <div
                key={res.id}
                className="rounded-xl bg-[#0d1117] border border-[#1e293b] p-3 flex items-center gap-3"
              >
                <div className="relative w-10 h-10 rounded-full bg-gradient-to-br from-teal-500 to-cyan-500 flex items-center justify-center text-white font-semibold">
                  {res.displayName.charAt(0)}
                  {res.isOnline && (
                    <div className="absolute bottom-0 left-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#0d1117]" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-white font-medium truncate">
                    {res.displayName}
                    {res.isLocal && (
                      <span className="ms-2 text-[10px] text-slate-500">(أنت)</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate font-mono">
                    @{res.username} · سمعة {res.reputation}
                  </div>
                  <div className="text-[10px] text-slate-600 truncate font-mono">
                    {res.id.slice(0, 16)}…
                  </div>
                </div>
                {res.isLocal ? (
                  <span className="text-[11px] text-slate-500">—</span>
                ) : res.isContact ? (
                  <span className="text-[11px] text-emerald-400 flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5" /> صديق
                  </span>
                ) : res.hasPendingRequest ? (
                  <span className="text-[11px] text-amber-400 flex items-center gap-1">
                    <Clock3 className="w-3.5 h-3.5" /> معلّق
                  </span>
                ) : (
                  <button
                    onClick={() => handleSendRequest(res)}
                    disabled={sendingTo === res.id}
                    className="px-2.5 py-1.5 rounded-md bg-teal-500 text-[#080c14] text-xs font-medium hover:bg-teal-400 disabled:opacity-50 transition-colors flex items-center gap-1"
                  >
                    {sendingTo === res.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UserPlus className="w-3.5 h-3.5" />
                    )}
                    إضافة
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* New Chat from existing contacts */}
      <AnimatePresence>
        {showNewChat && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 z-50"
              onClick={() => setShowNewChat(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-32px)] max-w-md z-50"
            >
              <div className="bg-[#0d1117] border border-[#1e293b] rounded-2xl p-4 md:p-6 shadow-2xl">
                <h3 className="text-base md:text-lg font-semibold text-white mb-4">
                  محادثة جديدة
                </h3>
                {contacts.length === 0 ? (
                  <div className="text-center py-6">
                    <p className="text-sm text-slate-400 mb-3">
                      لا يوجد أصدقاء بعد. ابحث عن مستخدمين لإضافتهم.
                    </p>
                    <button
                      onClick={() => {
                        setShowNewChat(false)
                        setTab("discover")
                      }}
                      className="px-3 py-2 rounded-lg bg-teal-500 text-[#080c14] text-sm font-medium hover:bg-teal-400 transition-colors"
                    >
                      اكتشف أشخاصاً
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[300px] overflow-y-auto">
                    {contacts.map((contact) => (
                      <button
                        key={contact.id}
                        onClick={() => handleStartChatWithContact(contact.id)}
                        className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-[#161b22] transition-colors"
                      >
                        <div className="relative">
                          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-teal-500 to-cyan-500 flex items-center justify-center overflow-hidden">
                            {contact.avatar ? (
                              <img
                                src={contact.avatar}
                                alt={contact.displayName}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-sm font-semibold text-white">
                                {contact.displayName.charAt(0)}
                              </span>
                            )}
                          </div>
                          {contact.isOnline && (
                            <div className="absolute bottom-0 left-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#0d1117]" />
                          )}
                        </div>
                        <div className="flex-1 text-right">
                          <div className="flex items-center gap-1.5 justify-end">
                            <span className="font-medium text-white text-sm">
                              {contact.displayName}
                            </span>
                            {contact.isVerified && (
                              <Shield className="w-3.5 h-3.5 text-teal-400" />
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            @{contact.username}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => setShowNewChat(false)}
                  className="mt-4 w-full py-2.5 rounded-xl bg-[#161b22] text-slate-400 hover:bg-[#1e293b] transition-colors text-sm"
                >
                  إلغاء
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
