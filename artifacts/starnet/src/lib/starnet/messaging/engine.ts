/**
 * StarNet messaging engine.
 *
 * Process-wide store + behaviour for contacts, chats, messages, reactions,
 * typing indicators, and search. Persists to `distributedStorage` (replicated)
 * and emits events through a tiny in-memory pub/sub bus.
 */

import { cryptoEngine } from "../core"
import { distributedStorage } from "../storage/distributed-storage"
import { messageCrypto } from "./crypto"
import { createDemoData } from "./demo-data"
import {
  DELIVERY_DELAY_MS,
  MESSAGES_TTL_MS,
  PER_CHAT_HISTORY_LIMIT,
  SEND_ACK_DELAY_MS,
  STORAGE_KEYS,
  TYPING_TIMEOUT_MS,
} from "./engine-constants"
import { formatMessageTimestamp } from "./engine-formatting"
import type {
  Chat,
  Contact,
  FriendRequest,
  IdentityLookupResult,
  Message,
  MessageMetadata,
  MessageSearchResult,
  MessagingEventListener,
  PersistedMessageMap,
  TypingIndicator,
} from "./types"

/**
 * Lightweight directory of identities the local node has seen on the
 * network. In a real federated build this is populated by the SGN
 * peer-discovery layer; for the in-browser demo we register the local
 * user (and any contact ids that get added) so that searching by id
 * always succeeds for our own self-tests.
 */
interface IdentityRegistryEntry {
  id: string
  username: string
  displayName: string
  reputation: number
  isOnline: boolean
  lastSeen: number
  publicKey?: string
  encryptionPublicKey?: string
}

export class MessagingEngine {
  private static instance: MessagingEngine

  private contacts: Map<string, Contact> = new Map()
  private chats: Map<string, Chat> = new Map()
  private messages: Map<string, Message[]> = new Map()
  private typingIndicators: Map<string, TypingIndicator[]> = new Map()
  private friendRequests: Map<string, FriendRequest> = new Map()
  private identityRegistry: Map<string, IdentityRegistryEntry> = new Map()
  private currentUserId = ""
  private listeners: Map<string, MessagingEventListener[]> = new Map()

  static getInstance(): MessagingEngine {
    if (!MessagingEngine.instance) {
      MessagingEngine.instance = new MessagingEngine()
    }
    return MessagingEngine.instance
  }

  async initialize(userId: string): Promise<void> {
    this.currentUserId = userId
    await this.loadFromStorage()
    this.seedDemoIfEmpty()
    this.registerIdentity({
      id: userId,
      username: `user_${userId.substring(0, 8)}`,
      displayName: `أنت (${userId.substring(0, 8)})`,
      reputation: 50,
      isOnline: true,
      lastSeen: Date.now(),
    })
    // Make the seeded demo contacts discoverable by ID search.
    this.contacts.forEach((c) => {
      if (!this.identityRegistry.has(c.id)) {
        this.registerIdentity({
          id: c.id,
          username: c.username,
          displayName: c.displayName,
          reputation: c.reputation,
          isOnline: c.isOnline,
          lastSeen: c.lastSeen,
          publicKey: c.publicKey,
          encryptionPublicKey: c.encryptionPublicKey,
        })
      }
    })
    this.seedDiscoveryNetwork()
  }

  /**
   * Seed the identity directory with a handful of "people you might
   * know" so the friend-search UI has results to display in a fresh
   * install. Real deployments populate this from peer announcements.
   */
  private seedDiscoveryNetwork(): void {
    const now = Date.now()
    const seeds: IdentityRegistryEntry[] = [
      {
        id: "sn_pk_d4e7f2a8c9b3142076e5a8b1f2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1",
        username: "khalid_p2p",
        displayName: "خالد العمري",
        reputation: 87,
        isOnline: true,
        lastSeen: now - 30_000,
      },
      {
        id: "sn_pk_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
        username: "rana_writer",
        displayName: "رنا حسن",
        reputation: 76,
        isOnline: false,
        lastSeen: now - 600_000,
      },
      {
        id: "sn_pk_b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3",
        username: "yousef_audio",
        displayName: "يوسف الناصر",
        reputation: 91,
        isOnline: true,
        lastSeen: now,
      },
      {
        id: "sn_pk_c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4",
        username: "huda_node",
        displayName: "هدى المالكي",
        reputation: 84,
        isOnline: false,
        lastSeen: now - 3_600_000,
      },
      {
        id: "sn_pk_e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6",
        username: "tariq_iot",
        displayName: "طارق السالم",
        reputation: 69,
        isOnline: true,
        lastSeen: now - 5_000,
      },
    ]
    seeds.forEach((s) => {
      if (!this.identityRegistry.has(s.id)) {
        this.identityRegistry.set(s.id, s)
      }
    })
    // Seed one incoming friend request so the UI "incoming" tab has
    // something to display the very first time the messaging panel is
    // opened. Skipped on subsequent loads.
    const hasAnyRequest = this.friendRequests.size > 0
    if (!hasAnyRequest) {
      const seed = seeds[0]
      const reqId = `req_seed_${now}`
      this.friendRequests.set(reqId, {
        id: reqId,
        fromId: seed.id,
        fromUsername: seed.username,
        fromDisplayName: seed.displayName,
        toId: this.currentUserId,
        message: "مرحباً، رأيت مشاركاتك في المجتمع وأودّ التواصل معك.",
        direction: "incoming",
        status: "pending",
        createdAt: now - 600_000,
      })
      void this.saveToStorage()
    }
  }

  // ============================================
  // PERSISTENCE
  // ============================================

  private async loadFromStorage(): Promise<void> {
    if (typeof window === "undefined") return

    const [
      storedContacts,
      storedChats,
      storedMessages,
      storedRequests,
      storedRegistry,
    ] = await Promise.all([
      distributedStorage.getItem(STORAGE_KEYS.contacts),
      distributedStorage.getItem(STORAGE_KEYS.chats),
      distributedStorage.getItem(STORAGE_KEYS.messages),
      distributedStorage.getItem(STORAGE_KEYS.friendRequests),
      distributedStorage.getItem(STORAGE_KEYS.identityRegistry),
    ])

    if (Array.isArray(storedContacts)) {
      this.contacts = new Map(storedContacts as Array<[string, Contact]>)
    }

    if (Array.isArray(storedChats)) {
      this.chats = new Map(storedChats as Array<[string, Chat]>)
    }

    if (storedMessages && typeof storedMessages === "object") {
      this.messages = new Map(
        Object.entries(storedMessages as PersistedMessageMap),
      )
    }

    if (Array.isArray(storedRequests)) {
      this.friendRequests = new Map(
        storedRequests as Array<[string, FriendRequest]>,
      )
    }

    if (Array.isArray(storedRegistry)) {
      this.identityRegistry = new Map(
        storedRegistry as Array<[string, IdentityRegistryEntry]>,
      )
    }
  }

  private async saveToStorage(): Promise<void> {
    if (typeof window === "undefined") return

    await distributedStorage.setItem(STORAGE_KEYS.contacts, [...this.contacts], {
      replicate: true,
    })
    await distributedStorage.setItem(STORAGE_KEYS.chats, [...this.chats], {
      replicate: true,
    })

    const messagesObj: PersistedMessageMap = {}
    this.messages.forEach((msgs, chatId) => {
      messagesObj[chatId] = msgs.slice(-PER_CHAT_HISTORY_LIMIT)
    })
    await distributedStorage.setItem(STORAGE_KEYS.messages, messagesObj, {
      ttl: MESSAGES_TTL_MS,
      replicate: true,
    })
    await distributedStorage.setItem(
      STORAGE_KEYS.friendRequests,
      [...this.friendRequests],
      { replicate: true },
    )
    await distributedStorage.setItem(
      STORAGE_KEYS.identityRegistry,
      [...this.identityRegistry],
      { replicate: true },
    )
  }

  private seedDemoIfEmpty(): void {
    if (this.contacts.size > 0) return

    const { contacts, chats } = createDemoData(this.currentUserId)

    contacts.forEach((contact) => {
      this.contacts.set(contact.id, contact)
    })

    chats.forEach(({ chat, messages }) => {
      const lastMsg = messages[messages.length - 1]
      chat.lastMessage = lastMsg
      this.chats.set(chat.id, chat)
      this.messages.set(chat.id, messages)
    })

    void this.saveToStorage()
  }

  // ============================================
  // CONTACTS
  // ============================================

  getContacts(): Contact[] {
    return Array.from(this.contacts.values())
  }

  getContact(contactId: string): Contact | undefined {
    return this.contacts.get(contactId)
  }

  async searchContacts(query: string): Promise<Contact[]> {
    const lowerQuery = query.toLowerCase()
    return Array.from(this.contacts.values()).filter(
      (contact) =>
        contact.username.toLowerCase().includes(lowerQuery) ||
        contact.displayName.toLowerCase().includes(lowerQuery) ||
        contact.id.toLowerCase().includes(lowerQuery),
    )
  }

  /**
   * @deprecated The legacy `addContact(username)` flow created a contact
   * without consent. New code should call `lookupIdentity` and then
   * `sendFriendRequest`. This wrapper is kept so existing callers (and
   * the demo seed data) continue to work, but it now records the
   * contact through the same code paths used by friend requests.
   */
  async addContact(usernameOrId: string): Promise<Contact | null> {
    const trimmed = usernameOrId.trim()
    if (!trimmed) return null

    const existing = Array.from(this.contacts.values()).find(
      (c) =>
        c.id === trimmed ||
        c.username.toLowerCase() === trimmed.toLowerCase(),
    )
    if (existing) return existing

    const lookups = await this.lookupIdentity(trimmed)
    const found = lookups.find((r) => !r.isLocal)
    if (found) {
      return this.upsertContactFromRegistry(found.id)
    }

    // Fallback: synthesise a contact (legacy behaviour, lets the demo
    // seed data work without a network).
    const newContact: Contact = {
      id: `contact_${Date.now()}`,
      username: trimmed,
      displayName: trimmed,
      publicKey: await cryptoEngine.generateIdentityId(),
      encryptionPublicKey: await cryptoEngine.generateIdentityId(),
      lastSeen: Date.now(),
      isOnline: false,
      isVerified: false,
      reputation: 50,
    }
    this.contacts.set(newContact.id, newContact)
    this.registerIdentity({
      id: newContact.id,
      username: newContact.username,
      displayName: newContact.displayName,
      reputation: newContact.reputation,
      isOnline: newContact.isOnline,
      lastSeen: newContact.lastSeen,
      publicKey: newContact.publicKey,
      encryptionPublicKey: newContact.encryptionPublicKey,
    })
    void this.saveToStorage()
    this.emit("contactAdded", newContact)
    return newContact
  }

  // ============================================
  // IDENTITY DIRECTORY + FRIEND REQUESTS
  // ============================================

  /**
   * Register an identity in the local discovery cache. In production
   * this is wired up to peer-discovery announcements; for the in-browser
   * demo we expose it so the UI can simulate "I just received an
   * invitation card and now this id is reachable".
   */
  registerIdentity(entry: IdentityRegistryEntry): void {
    const existing = this.identityRegistry.get(entry.id)
    this.identityRegistry.set(entry.id, { ...existing, ...entry })
    void this.saveToStorage()
  }

  /**
   * Search the identity directory for a username, display name, or
   * full/partial id. Returns metadata the UI needs to render an
   * "Add friend" card (online status, reputation, existing relation).
   */
  async lookupIdentity(query: string): Promise<IdentityLookupResult[]> {
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) return []

    const matches = Array.from(this.identityRegistry.values()).filter((id) => {
      return (
        id.id.toLowerCase().includes(trimmed) ||
        id.username.toLowerCase().includes(trimmed) ||
        id.displayName.toLowerCase().includes(trimmed)
      )
    })

    return matches.map((id) => {
      const isContact = this.contacts.has(id.id)
      const hasPendingRequest = Array.from(this.friendRequests.values()).some(
        (r) =>
          r.status === "pending" &&
          ((r.fromId === this.currentUserId && r.toId === id.id) ||
            (r.toId === this.currentUserId && r.fromId === id.id)),
      )
      return {
        id: id.id,
        username: id.username,
        displayName: id.displayName,
        reputation: id.reputation,
        isOnline: id.isOnline,
        isLocal: id.id === this.currentUserId,
        isContact,
        hasPendingRequest,
      }
    })
  }

  /**
   * Send a friend request to another identity. Both directions of the
   * request are stored so the UI can render an "outgoing" card on the
   * sender side and an "incoming" card on the recipient side.
   */
  async sendFriendRequest(
    targetId: string,
    message?: string,
  ): Promise<FriendRequest> {
    const target = this.identityRegistry.get(targetId)
    if (!target) {
      throw new Error("لم يتم العثور على هذه الهوية")
    }
    if (targetId === this.currentUserId) {
      throw new Error("لا يمكنك إرسال طلب صداقة لنفسك")
    }
    if (this.contacts.has(targetId)) {
      throw new Error("هذه الهوية موجودة بالفعل في جهات اتصالك")
    }
    const existing = Array.from(this.friendRequests.values()).find(
      (r) =>
        r.status === "pending" &&
        ((r.fromId === this.currentUserId && r.toId === targetId) ||
          (r.toId === this.currentUserId && r.fromId === targetId)),
    )
    if (existing) {
      throw new Error("يوجد طلب معلق بالفعل لهذه الهوية")
    }

    const id = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const me = this.identityRegistry.get(this.currentUserId)
    const request: FriendRequest = {
      id,
      fromId: this.currentUserId,
      fromUsername: me?.username,
      fromDisplayName: me?.displayName,
      toId: targetId,
      message: message?.trim(),
      direction: "outgoing",
      status: "pending",
      createdAt: Date.now(),
    }
    this.friendRequests.set(id, request)
    void this.saveToStorage()
    this.emit("friendRequestSent", request)
    return request
  }

  /** Accept an incoming friend request → adds the requester as a contact. */
  async acceptFriendRequest(requestId: string): Promise<Contact | null> {
    const req = this.friendRequests.get(requestId)
    if (!req) throw new Error("الطلب غير موجود")
    if (req.status !== "pending") throw new Error("الطلب لم يعد معلقاً")
    if (req.toId !== this.currentUserId) {
      throw new Error("هذا الطلب ليس لك")
    }
    req.status = "accepted"
    req.resolvedAt = Date.now()
    this.friendRequests.set(requestId, req)
    const contact = await this.upsertContactFromRegistry(req.fromId)
    void this.saveToStorage()
    this.emit("friendRequestAccepted", req)
    return contact
  }

  async rejectFriendRequest(requestId: string): Promise<void> {
    const req = this.friendRequests.get(requestId)
    if (!req) throw new Error("الطلب غير موجود")
    if (req.status !== "pending") return
    req.status = "rejected"
    req.resolvedAt = Date.now()
    this.friendRequests.set(requestId, req)
    void this.saveToStorage()
    this.emit("friendRequestRejected", req)
  }

  getPendingRequests(direction?: "incoming" | "outgoing"): FriendRequest[] {
    return Array.from(this.friendRequests.values())
      .filter((r) => r.status === "pending")
      .filter((r) => {
        if (!direction) return true
        if (direction === "incoming") return r.toId === this.currentUserId
        return r.fromId === this.currentUserId
      })
      .map((r): FriendRequest => ({
        ...r,
        direction:
          r.fromId === this.currentUserId ? "outgoing" : "incoming",
      }))
      .sort((a, b) => b.createdAt - a.createdAt)
  }

  getResolvedRequests(): FriendRequest[] {
    return Array.from(this.friendRequests.values())
      .filter((r) => r.status !== "pending")
      .map((r): FriendRequest => ({
        ...r,
        direction:
          r.fromId === this.currentUserId ? "outgoing" : "incoming",
      }))
      .sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0))
  }

  private async upsertContactFromRegistry(
    identityId: string,
  ): Promise<Contact | null> {
    const reg = this.identityRegistry.get(identityId)
    if (!reg) return null
    const existing = this.contacts.get(identityId)
    if (existing) return existing
    const contact: Contact = {
      id: reg.id,
      username: reg.username,
      displayName: reg.displayName,
      publicKey: reg.publicKey ?? (await cryptoEngine.generateIdentityId()),
      encryptionPublicKey:
        reg.encryptionPublicKey ?? (await cryptoEngine.generateIdentityId()),
      lastSeen: reg.lastSeen,
      isOnline: reg.isOnline,
      isVerified: false,
      reputation: reg.reputation,
    }
    this.contacts.set(contact.id, contact)
    void this.saveToStorage()
    this.emit("contactAdded", contact)
    return contact
  }

  // ============================================
  // CHATS
  // ============================================

  getChats(): Chat[] {
    return Array.from(this.chats.values()).sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1
      if (!a.isPinned && b.isPinned) return 1
      return b.updatedAt - a.updatedAt
    })
  }

  getChat(chatId: string): Chat | undefined {
    return this.chats.get(chatId)
  }

  async createChat(contactId: string): Promise<Chat> {
    // Reuse an existing 1:1 chat with the same contact if one exists
    const existingChat = Array.from(this.chats.values()).find(
      (chat) =>
        chat.type === "private" && chat.participants.includes(contactId),
    )

    if (existingChat) return existingChat

    const newChat: Chat = {
      id: `chat_${Date.now()}`,
      type: "private",
      participants: [this.currentUserId, contactId],
      unreadCount: 0,
      isPinned: false,
      isMuted: false,
      isArchived: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    this.chats.set(newChat.id, newChat)
    this.messages.set(newChat.id, [])
    void this.saveToStorage()
    this.emit("chatCreated", newChat)

    return newChat
  }

  async pinChat(chatId: string, pinned: boolean): Promise<void> {
    const chat = this.chats.get(chatId)
    if (!chat) return
    chat.isPinned = pinned
    this.chats.set(chatId, chat)
    void this.saveToStorage()
    this.emit("chatUpdated", chat)
  }

  async muteChat(chatId: string, muted: boolean): Promise<void> {
    const chat = this.chats.get(chatId)
    if (!chat) return
    chat.isMuted = muted
    this.chats.set(chatId, chat)
    void this.saveToStorage()
    this.emit("chatUpdated", chat)
  }

  async archiveChat(chatId: string, archived: boolean): Promise<void> {
    const chat = this.chats.get(chatId)
    if (!chat) return
    chat.isArchived = archived
    this.chats.set(chatId, chat)
    void this.saveToStorage()
    this.emit("chatUpdated", chat)
  }

  async deleteChat(chatId: string): Promise<void> {
    this.chats.delete(chatId)
    this.messages.delete(chatId)
    void this.saveToStorage()
    this.emit("chatDeleted", chatId)
  }

  // ============================================
  // MESSAGES
  // ============================================

  getMessages(chatId: string): Message[] {
    return this.messages.get(chatId) || []
  }

  async sendMessage(
    chatId: string,
    content: string,
    contentType: Message["contentType"] = "text",
    replyTo?: string,
    metadata?: MessageMetadata,
  ): Promise<Message> {
    const chat = this.chats.get(chatId)
    if (!chat) throw new Error("Chat not found")

    const receiverId =
      chat.type === "private"
        ? chat.participants.find((p) => p !== this.currentUserId) || chatId
        : chatId

    const messageId = await messageCrypto.generateMessageId()

    const message: Message = {
      id: messageId,
      chatId,
      senderId: this.currentUserId,
      receiverId,
      content,
      contentType,
      timestamp: Date.now(),
      status: "sending",
      replyTo,
      isEncrypted: true,
      metadata,
    }

    const chatMessages = this.messages.get(chatId) || []
    chatMessages.push(message)
    this.messages.set(chatId, chatMessages)

    chat.lastMessage = message
    chat.updatedAt = Date.now()
    this.chats.set(chatId, chat)

    void this.saveToStorage()
    this.emit("messageSent", message)

    // Simulate sending → sent → delivered transitions
    setTimeout(() => {
      message.status = "sent"
      void this.saveToStorage()
      this.emit("messageStatusChanged", message)

      setTimeout(() => {
        message.status = "delivered"
        void this.saveToStorage()
        this.emit("messageStatusChanged", message)
      }, DELIVERY_DELAY_MS)
    }, SEND_ACK_DELAY_MS)

    return message
  }

  async markAsRead(chatId: string): Promise<void> {
    const chat = this.chats.get(chatId)
    if (!chat) return

    chat.unreadCount = 0
    this.chats.set(chatId, chat)

    const messages = this.messages.get(chatId) || []
    messages.forEach((msg) => {
      if (msg.senderId !== this.currentUserId && msg.status !== "read") {
        msg.status = "read"
      }
    })
    this.messages.set(chatId, messages)

    void this.saveToStorage()
    this.emit("chatUpdated", chat)
  }

  async deleteMessage(chatId: string, messageId: string): Promise<void> {
    const messages = this.messages.get(chatId) || []
    const index = messages.findIndex((m) => m.id === messageId)
    if (index === -1) return

    messages.splice(index, 1)
    this.messages.set(chatId, messages)

    const chat = this.chats.get(chatId)
    if (chat) {
      chat.lastMessage = messages[messages.length - 1]
      this.chats.set(chatId, chat)
    }

    void this.saveToStorage()
    this.emit("messageDeleted", { chatId, messageId })
  }

  async addReaction(
    chatId: string,
    messageId: string,
    emoji: string,
  ): Promise<void> {
    const messages = this.messages.get(chatId) || []
    const message = messages.find((m) => m.id === messageId)
    if (!message) return

    if (!message.reactions) message.reactions = []

    const existingIndex = message.reactions.findIndex(
      (r) => r.userId === this.currentUserId,
    )

    if (existingIndex !== -1) {
      message.reactions[existingIndex].emoji = emoji
    } else {
      message.reactions.push({
        userId: this.currentUserId,
        emoji,
        timestamp: Date.now(),
      })
    }

    this.messages.set(chatId, messages)
    void this.saveToStorage()
    this.emit("messageUpdated", message)
  }

  // ============================================
  // SEARCH
  // ============================================

  async searchMessages(query: string): Promise<MessageSearchResult[]> {
    const results: MessageSearchResult[] = []
    const lowerQuery = query.toLowerCase()

    this.messages.forEach((messages, chatId) => {
      const chat = this.chats.get(chatId)
      if (!chat) return

      messages.forEach((message) => {
        if (message.content.toLowerCase().includes(lowerQuery)) {
          results.push({
            message,
            chat,
            matchedText: message.content,
          })
        }
      })
    })

    return results.sort((a, b) => b.message.timestamp - a.message.timestamp)
  }

  // ============================================
  // TYPING INDICATORS
  // ============================================

  setTyping(chatId: string, isTyping: boolean): void {
    if (isTyping) {
      const indicators = this.typingIndicators.get(chatId) || []
      const existing = indicators.find((i) => i.userId === this.currentUserId)
      if (!existing) {
        indicators.push({
          chatId,
          userId: this.currentUserId,
          timestamp: Date.now(),
        })
        this.typingIndicators.set(chatId, indicators)
      }
    } else {
      const indicators = this.typingIndicators.get(chatId) || []
      const filtered = indicators.filter(
        (i) => i.userId !== this.currentUserId,
      )
      this.typingIndicators.set(chatId, filtered)
    }
    this.emit("typingChanged", { chatId, isTyping })
  }

  getTypingUsers(chatId: string): string[] {
    const indicators = this.typingIndicators.get(chatId) || []
    const now = Date.now()
    return indicators
      .filter(
        (i) =>
          now - i.timestamp < TYPING_TIMEOUT_MS &&
          i.userId !== this.currentUserId,
      )
      .map((i) => i.userId)
  }

  // ============================================
  // EVENT SYSTEM
  // ============================================

  on(event: string, callback: MessagingEventListener): void {
    const listeners = this.listeners.get(event) || []
    listeners.push(callback)
    this.listeners.set(event, listeners)
  }

  off(event: string, callback: MessagingEventListener): void {
    const listeners = this.listeners.get(event) || []
    const index = listeners.indexOf(callback)
    if (index !== -1) {
      listeners.splice(index, 1)
      this.listeners.set(event, listeners)
    }
  }

  private emit(event: string, data: unknown): void {
    const listeners = this.listeners.get(event) || []
    listeners.forEach((callback) => callback(data))
  }

  // ============================================
  // UTILITIES
  // ============================================

  getTotalUnreadCount(): number {
    let count = 0
    this.chats.forEach((chat) => {
      if (!chat.isMuted && !chat.isArchived) {
        count += chat.unreadCount
      }
    })
    return count
  }

  getChatPartner(chat: Chat): Contact | undefined {
    if (chat.type !== "private") return undefined
    const partnerId = chat.participants.find((p) => p !== this.currentUserId)
    return partnerId ? this.contacts.get(partnerId) : undefined
  }

  /**
   * Format a timestamp for display in the chat list (Arabic locale).
   * Delegates to the pure {@link formatMessageTimestamp} helper.
   */
  formatTimestamp(timestamp: number): string {
    return formatMessageTimestamp(timestamp)
  }
}

/** Process-wide singleton used by the StarNet UI. */
export const messagingEngine = MessagingEngine.getInstance()
