/**
 * Tests for the MessagingEngine + supporting modules.
 *
 * Each test gets a fresh `MessagingEngine` instance so we never lean on
 * the shared singleton's accumulated state.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MessagingEngine } from "./engine"
import { MessageCrypto, messageCrypto } from "./crypto"
import { createDemoData } from "./demo-data"
import type { Chat } from "./types"

const USER_ID = "user_local"

describe("createDemoData", () => {
  it("returns 5 contacts and 5 demo chats with a known pinned chat", () => {
    const data = createDemoData(USER_ID)
    expect(data.contacts).toHaveLength(5)
    expect(data.chats).toHaveLength(5)

    const pinned = data.chats.filter((c) => c.chat.isPinned)
    expect(pinned.length).toBeGreaterThanOrEqual(2)

    const groupChat = data.chats.find((c) => c.chat.type === "group")
    expect(groupChat?.chat.name).toBe("فريق StarNet")
    expect(groupChat?.chat.participants).toContain(USER_ID)
  })

  it("uses the provided user id as a participant in private chats", () => {
    const data = createDemoData(USER_ID)
    data.chats
      .filter((c) => c.chat.type === "private")
      .forEach((c) => expect(c.chat.participants).toContain(USER_ID))
  })
})

describe("MessageCrypto", () => {
  it("encrypts content into base64 ciphertext + base64 IV", async () => {
    const result = await messageCrypto.encryptMessage("hello", "pubkey")
    expect(result.encryptedContent.length).toBeGreaterThan(0)
    expect(result.iv.length).toBeGreaterThan(0)
    // base64 alphabet sanity
    expect(result.encryptedContent).toMatch(/^[A-Za-z0-9+/=]+$/)
    expect(result.iv).toMatch(/^[A-Za-z0-9+/=]+$/)
  })

  it("generates non-empty unique message ids", async () => {
    const a = await messageCrypto.generateMessageId()
    const b = await messageCrypto.generateMessageId()
    expect(a).not.toBe("")
    expect(a).not.toBe(b)
  })

  it("class is independently constructible (not just the singleton)", () => {
    const local = new MessageCrypto()
    expect(local).toBeInstanceOf(MessageCrypto)
  })
})

describe("MessagingEngine", () => {
  let engine: MessagingEngine

  beforeEach(async () => {
    engine = new MessagingEngine()
    await engine.initialize(USER_ID)
  })

  describe("initialize + demo seeding", () => {
    it("seeds 5 contacts on first init", () => {
      expect(engine.getContacts()).toHaveLength(5)
    })

    it("seeds chats with their lastMessage populated from the message list", () => {
      const chats = engine.getChats()
      expect(chats.length).toBeGreaterThan(0)
      chats.forEach((c) => {
        const msgs = engine.getMessages(c.id)
        if (msgs.length > 0) {
          expect(c.lastMessage?.id).toBe(msgs[msgs.length - 1].id)
        }
      })
    })

    it("does not re-seed when called twice", async () => {
      await engine.initialize(USER_ID)
      expect(engine.getContacts()).toHaveLength(5)
    })
  })

  describe("getChats ordering", () => {
    it("returns pinned chats first, then descending by updatedAt", () => {
      const chats = engine.getChats()
      let inPinned = true
      let lastTs = Number.POSITIVE_INFINITY
      for (const c of chats) {
        if (inPinned && !c.isPinned) {
          inPinned = false
          lastTs = Number.POSITIVE_INFINITY
        }
        expect(c.updatedAt).toBeLessThanOrEqual(lastTs)
        lastTs = c.updatedAt
      }
    })
  })

  describe("contacts", () => {
    it("searchContacts matches on username and displayName, case-insensitive", async () => {
      const byUsername = await engine.searchContacts("SARAH")
      expect(byUsername.some((c) => c.username === "sarah_tech")).toBe(true)

      const byDisplay = await engine.searchContacts("ليلى")
      expect(byDisplay.some((c) => c.displayName.includes("ليلى"))).toBe(true)
    })

    it("addContact appends a new contact and emits contactAdded", async () => {
      const before = engine.getContacts().length
      const events: unknown[] = []
      engine.on("contactAdded", (e) => events.push(e))

      const created = await engine.addContact("new_user")
      expect(created).not.toBeNull()
      expect(engine.getContacts()).toHaveLength(before + 1)
      expect(events).toHaveLength(1)
    })
  })

  describe("createChat", () => {
    it("returns the existing 1:1 chat for the same contact instead of creating a duplicate", async () => {
      const existing = engine.getChats().find((c) => c.type === "private")
      const partnerId = existing!.participants.find((p) => p !== USER_ID)!
      const before = engine.getChats().length

      const result = await engine.createChat(partnerId)
      expect(result.id).toBe(existing!.id)
      expect(engine.getChats()).toHaveLength(before)
    })

    it("creates a new chat for a previously-unseen contact", async () => {
      const before = engine.getChats().length
      const result = await engine.createChat("brand_new_contact")
      expect(engine.getChats()).toHaveLength(before + 1)
      expect(result.participants).toEqual([USER_ID, "brand_new_contact"])
    })
  })

  describe("pin / mute / archive / delete chat", () => {
    let chatId: string

    beforeEach(() => {
      chatId = engine.getChats()[0].id
    })

    it("pinChat toggles isPinned", async () => {
      await engine.pinChat(chatId, false)
      expect(engine.getChat(chatId)?.isPinned).toBe(false)
      await engine.pinChat(chatId, true)
      expect(engine.getChat(chatId)?.isPinned).toBe(true)
    })

    it("muteChat and archiveChat update flags", async () => {
      await engine.muteChat(chatId, true)
      await engine.archiveChat(chatId, true)
      expect(engine.getChat(chatId)?.isMuted).toBe(true)
      expect(engine.getChat(chatId)?.isArchived).toBe(true)
    })

    it("deleteChat removes chat and its messages", async () => {
      await engine.deleteChat(chatId)
      expect(engine.getChat(chatId)).toBeUndefined()
      expect(engine.getMessages(chatId)).toEqual([])
    })
  })

  describe("messages", () => {
    let chat: Chat

    beforeEach(() => {
      chat = engine.getChats().find((c) => c.type === "private")!
    })

    it("sendMessage throws on unknown chat", async () => {
      await expect(engine.sendMessage("nope", "hi")).rejects.toThrow(
        "Chat not found",
      )
    })

    it("sendMessage appends, updates lastMessage, and emits messageSent", async () => {
      const events: unknown[] = []
      engine.on("messageSent", (e) => events.push(e))

      const before = engine.getMessages(chat.id).length
      const sent = await engine.sendMessage(chat.id, "اختبار رسالة")

      expect(sent.senderId).toBe(USER_ID)
      expect(sent.status).toBe("sending")
      expect(sent.isEncrypted).toBe(true)
      expect(engine.getMessages(chat.id)).toHaveLength(before + 1)
      expect(engine.getChat(chat.id)?.lastMessage?.id).toBe(sent.id)
      expect(events).toHaveLength(1)
    })

    it("sendMessage status transitions through sending → sent → delivered", async () => {
      vi.useFakeTimers()
      try {
        const sent = await engine.sendMessage(chat.id, "ping")
        expect(sent.status).toBe("sending")

        await vi.advanceTimersByTimeAsync(300)
        expect(sent.status).toBe("sent")

        await vi.advanceTimersByTimeAsync(500)
        expect(sent.status).toBe("delivered")
      } finally {
        vi.useRealTimers()
      }
    })

    it("markAsRead clears unreadCount and marks incoming as read", async () => {
      const target = engine
        .getChats()
        .find((c) => c.unreadCount > 0)!

      await engine.markAsRead(target.id)
      expect(engine.getChat(target.id)?.unreadCount).toBe(0)
      const stillUnread = engine
        .getMessages(target.id)
        .filter((m) => m.senderId !== USER_ID && m.status !== "read")
      expect(stillUnread).toHaveLength(0)
    })

    it("deleteMessage removes a message and updates the chat's lastMessage", async () => {
      const msgs = engine.getMessages(chat.id)
      const targetId = msgs[msgs.length - 1].id

      await engine.deleteMessage(chat.id, targetId)
      const after = engine.getMessages(chat.id)
      expect(after.find((m) => m.id === targetId)).toBeUndefined()
      expect(engine.getChat(chat.id)?.lastMessage?.id).toBe(
        after[after.length - 1].id,
      )
    })

    it("addReaction adds a new reaction then replaces it on the second call", async () => {
      const msgId = engine.getMessages(chat.id)[0].id

      await engine.addReaction(chat.id, msgId, "👍")
      let reactions = engine
        .getMessages(chat.id)
        .find((m) => m.id === msgId)?.reactions
      expect(reactions).toHaveLength(1)
      expect(reactions?.[0].emoji).toBe("👍")

      await engine.addReaction(chat.id, msgId, "🔥")
      reactions = engine
        .getMessages(chat.id)
        .find((m) => m.id === msgId)?.reactions
      expect(reactions).toHaveLength(1)
      expect(reactions?.[0].emoji).toBe("🔥")
    })
  })

  describe("searchMessages", () => {
    it("finds Arabic substring matches across chats, sorted newest-first", async () => {
      const results = await engine.searchMessages("StarNet")
      expect(results.length).toBeGreaterThan(0)
      for (let i = 1; i < results.length; i++) {
        expect(results[i].message.timestamp).toBeLessThanOrEqual(
          results[i - 1].message.timestamp,
        )
      }
    })

    it("returns an empty array for non-matching queries", async () => {
      const results = await engine.searchMessages("zzzz_no_match_zzzz")
      expect(results).toEqual([])
    })
  })

  describe("typing indicators", () => {
    it("setTyping(true) registers the local user but getTypingUsers filters self out", () => {
      const chatId = engine.getChats()[0].id
      engine.setTyping(chatId, true)
      // local user should not appear in their own typing list
      expect(engine.getTypingUsers(chatId)).toEqual([])
    })

    it("setTyping(false) clears the local user's indicator", () => {
      const chatId = engine.getChats()[0].id
      engine.setTyping(chatId, true)
      engine.setTyping(chatId, false)
      expect(engine.getTypingUsers(chatId)).toEqual([])
    })
  })

  describe("event bus", () => {
    it("on / off / emit deliver to subscribers and stop after off()", async () => {
      const calls: unknown[] = []
      const cb = (data: unknown) => calls.push(data)

      engine.on("chatCreated", cb)
      await engine.createChat("xyz_1")
      expect(calls).toHaveLength(1)

      engine.off("chatCreated", cb)
      await engine.createChat("xyz_2")
      expect(calls).toHaveLength(1)
    })
  })

  describe("utilities", () => {
    it("getTotalUnreadCount excludes muted and archived chats", async () => {
      const chats = engine.getChats()
      const naiveTotal = chats.reduce((acc, c) => acc + c.unreadCount, 0)
      const filteredTotal = chats
        .filter((c) => !c.isMuted && !c.isArchived)
        .reduce((acc, c) => acc + c.unreadCount, 0)

      expect(engine.getTotalUnreadCount()).toBe(filteredTotal)
      // Sanity: at least one demo chat is muted, so the two should differ when
      // the muted chat actually has unread messages.
      const mutedHasUnread = chats.some(
        (c) => c.isMuted && c.unreadCount > 0,
      )
      if (mutedHasUnread) {
        expect(filteredTotal).toBeLessThan(naiveTotal)
      }
    })

    it("getChatPartner returns the other participant for private chats and undefined for groups", () => {
      const privateChat = engine.getChats().find((c) => c.type === "private")!
      const groupChat = engine.getChats().find((c) => c.type === "group")!

      const partner = engine.getChatPartner(privateChat)
      expect(partner).toBeDefined()
      expect(partner!.id).not.toBe(USER_ID)

      expect(engine.getChatPartner(groupChat)).toBeUndefined()
    })

    it("formatTimestamp returns 'الآن' for recent times and 'د' for sub-hour", () => {
      const now = Date.now()
      expect(engine.formatTimestamp(now - 1_000)).toBe("الآن")
      expect(engine.formatTimestamp(now - 5 * 60_000)).toContain("د")
    })
  })
})

afterEach(() => {
  vi.useRealTimers()
})
