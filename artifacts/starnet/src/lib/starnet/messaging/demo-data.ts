/**
 * Seed data for first-run / empty messaging state.
 *
 * Returns a ready-to-insert pair of contacts and chats (with messages).
 * Kept out of the engine itself so the engine file stays small and the
 * Arabic copy lives in one place.
 */

import type { Chat, Contact, Message } from "./types"

export interface DemoChatBundle {
  chat: Chat
  messages: Message[]
}

export interface DemoData {
  contacts: Contact[]
  chats: DemoChatBundle[]
}

/**
 * Build the default Arabic demo dataset for a freshly-initialised user.
 *
 * @param currentUserId The local user's id, used as the participant in 1:1
 *                      chats and as the receiver on incoming messages.
 */
export function createDemoData(currentUserId: string): DemoData {
  const now = Date.now()

  const contacts: Contact[] = [
    {
      id: "contact_1",
      username: "sarah_tech",
      displayName: "سارة أحمد",
      avatar: "/professional-woman-avatar.png",
      publicKey: "demo_pub_key_1",
      encryptionPublicKey: "demo_enc_key_1",
      lastSeen: now - 60000,
      isOnline: true,
      isVerified: true,
      reputation: 92,
    },
    {
      id: "contact_2",
      username: "omar_dev",
      displayName: "عمر خالد",
      avatar: "/man-developer-avatar.png",
      publicKey: "demo_pub_key_2",
      encryptionPublicKey: "demo_enc_key_2",
      lastSeen: now - 300000,
      isOnline: true,
      isVerified: true,
      reputation: 88,
    },
    {
      id: "contact_3",
      username: "layla_design",
      displayName: "ليلى محمد",
      avatar: "/woman-designer-avatar.png",
      publicKey: "demo_pub_key_3",
      encryptionPublicKey: "demo_enc_key_3",
      lastSeen: now - 3600000,
      isOnline: false,
      isVerified: true,
      reputation: 95,
    },
    {
      id: "contact_4",
      username: "ahmed_sec",
      displayName: "أحمد الأمني",
      avatar: "/man-security-expert-avatar.jpg",
      publicKey: "demo_pub_key_4",
      encryptionPublicKey: "demo_enc_key_4",
      lastSeen: now - 7200000,
      isOnline: false,
      isVerified: true,
      reputation: 97,
    },
    {
      id: "contact_5",
      username: "noor_crypto",
      displayName: "نور العلي",
      avatar: "/woman-crypto-expert-avatar.jpg",
      publicKey: "demo_pub_key_5",
      encryptionPublicKey: "demo_enc_key_5",
      lastSeen: now,
      isOnline: true,
      isVerified: false,
      reputation: 78,
    },
  ]

  const chats: DemoChatBundle[] = [
    {
      chat: {
        id: "chat_1",
        type: "private",
        participants: [currentUserId, "contact_1"],
        lastMessage: undefined,
        unreadCount: 2,
        isPinned: true,
        isMuted: false,
        isArchived: false,
        createdAt: now - 86400000 * 7,
        updatedAt: now - 60000,
      },
      messages: [
        {
          id: "msg_1_1",
          chatId: "chat_1",
          senderId: "contact_1",
          receiverId: currentUserId,
          content: "مرحباً! كيف حالك؟ 👋",
          contentType: "text",
          timestamp: now - 3600000,
          status: "read",
          isEncrypted: true,
        },
        {
          id: "msg_1_2",
          chatId: "chat_1",
          senderId: currentUserId,
          receiverId: "contact_1",
          content: "أهلاً سارة! الحمد لله بخير، وأنتِ؟",
          contentType: "text",
          timestamp: now - 3500000,
          status: "read",
          isEncrypted: true,
        },
        {
          id: "msg_1_3",
          chatId: "chat_1",
          senderId: "contact_1",
          receiverId: currentUserId,
          content: "بخير الحمد لله. هل جربت نظام الرسائل الجديد في StarNet؟",
          contentType: "text",
          timestamp: now - 3400000,
          status: "read",
          isEncrypted: true,
        },
        {
          id: "msg_1_4",
          chatId: "chat_1",
          senderId: currentUserId,
          receiverId: "contact_1",
          content: "نعم! التشفير من طرف لطرف رائع جداً 🔐",
          contentType: "text",
          timestamp: now - 3300000,
          status: "read",
          isEncrypted: true,
        },
        {
          id: "msg_1_5",
          chatId: "chat_1",
          senderId: "contact_1",
          receiverId: currentUserId,
          content: "هل يمكننا مناقشة المشروع الجديد؟",
          contentType: "text",
          timestamp: now - 120000,
          status: "delivered",
          isEncrypted: true,
        },
        {
          id: "msg_1_6",
          chatId: "chat_1",
          senderId: "contact_1",
          receiverId: currentUserId,
          content: "لدي بعض الأفكار المثيرة للاهتمام!",
          contentType: "text",
          timestamp: now - 60000,
          status: "delivered",
          isEncrypted: true,
        },
      ],
    },
    {
      chat: {
        id: "chat_2",
        type: "private",
        participants: [currentUserId, "contact_2"],
        lastMessage: undefined,
        unreadCount: 0,
        isPinned: false,
        isMuted: false,
        isArchived: false,
        createdAt: now - 86400000 * 3,
        updatedAt: now - 300000,
      },
      messages: [
        {
          id: "msg_2_1",
          chatId: "chat_2",
          senderId: "contact_2",
          receiverId: currentUserId,
          content: "السلام عليكم",
          contentType: "text",
          timestamp: now - 86400000,
          status: "read",
          isEncrypted: true,
        },
        {
          id: "msg_2_2",
          chatId: "chat_2",
          senderId: currentUserId,
          receiverId: "contact_2",
          content: "وعليكم السلام ورحمة الله",
          contentType: "text",
          timestamp: now - 86300000,
          status: "read",
          isEncrypted: true,
        },
        {
          id: "msg_2_3",
          chatId: "chat_2",
          senderId: "contact_2",
          receiverId: currentUserId,
          content: "شكراً على المساعدة في الكود أمس 💻",
          contentType: "text",
          timestamp: now - 300000,
          status: "read",
          isEncrypted: true,
        },
      ],
    },
    {
      chat: {
        id: "chat_3",
        type: "private",
        participants: [currentUserId, "contact_3"],
        lastMessage: undefined,
        unreadCount: 1,
        isPinned: false,
        isMuted: false,
        isArchived: false,
        createdAt: now - 86400000 * 5,
        updatedAt: now - 3600000,
      },
      messages: [
        {
          id: "msg_3_1",
          chatId: "chat_3",
          senderId: "contact_3",
          receiverId: currentUserId,
          content: "التصميم الجديد جاهز! ما رأيك؟ 🎨",
          contentType: "text",
          timestamp: now - 3600000,
          status: "delivered",
          isEncrypted: true,
        },
      ],
    },
    {
      chat: {
        id: "chat_4",
        type: "group",
        participants: [currentUserId, "contact_1", "contact_2", "contact_4"],
        name: "فريق StarNet",
        avatar: "/team-collaboration-avatar.jpg",
        lastMessage: undefined,
        unreadCount: 5,
        isPinned: true,
        isMuted: false,
        isArchived: false,
        createdAt: now - 86400000 * 14,
        updatedAt: now - 1800000,
      },
      messages: [
        {
          id: "msg_4_1",
          chatId: "chat_4",
          senderId: "contact_4",
          receiverId: "chat_4",
          content: "الاجتماع القادم يوم الخميس الساعة 10 صباحاً",
          contentType: "text",
          timestamp: now - 7200000,
          status: "read",
          isEncrypted: true,
        },
        {
          id: "msg_4_2",
          chatId: "chat_4",
          senderId: "contact_1",
          receiverId: "chat_4",
          content: "تمام، سأكون موجودة ✅",
          contentType: "text",
          timestamp: now - 7100000,
          status: "read",
          isEncrypted: true,
        },
        {
          id: "msg_4_3",
          chatId: "chat_4",
          senderId: "contact_2",
          receiverId: "chat_4",
          content: "ممتاز! لدي تحديثات مهمة عن البروتوكول",
          contentType: "text",
          timestamp: now - 3600000,
          status: "delivered",
          isEncrypted: true,
        },
        {
          id: "msg_4_4",
          chatId: "chat_4",
          senderId: "contact_4",
          receiverId: "chat_4",
          content: "تم اكتشاف ثغرة أمنية وتم إصلاحها 🛡️",
          contentType: "text",
          timestamp: now - 2400000,
          status: "delivered",
          isEncrypted: true,
        },
        {
          id: "msg_4_5",
          chatId: "chat_4",
          senderId: "contact_1",
          receiverId: "chat_4",
          content: "عمل رائع يا أحمد!",
          contentType: "text",
          timestamp: now - 1800000,
          status: "delivered",
          isEncrypted: true,
        },
      ],
    },
    {
      chat: {
        id: "chat_5",
        type: "private",
        participants: [currentUserId, "contact_5"],
        lastMessage: undefined,
        unreadCount: 0,
        isPinned: false,
        isMuted: true,
        isArchived: false,
        createdAt: now - 86400000 * 2,
        updatedAt: now - 86400000,
      },
      messages: [
        {
          id: "msg_5_1",
          chatId: "chat_5",
          senderId: "contact_5",
          receiverId: currentUserId,
          content: "مرحباً! هل يمكنك مساعدتي في فهم نظام التدفق؟",
          contentType: "text",
          timestamp: now - 86400000,
          status: "read",
          isEncrypted: true,
        },
      ],
    },
  ]

  return { contacts, chats }
}
