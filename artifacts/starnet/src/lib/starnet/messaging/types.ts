/**
 * Shared type definitions for the StarNet messaging engine.
 *
 * Pure data contracts — no runtime code lives here.
 */

export interface Contact {
  id: string
  username: string
  displayName: string
  avatar?: string
  publicKey: string
  encryptionPublicKey: string
  lastSeen: number
  isOnline: boolean
  isVerified: boolean
  reputation: number
}

export interface Message {
  id: string
  chatId: string
  senderId: string
  receiverId: string
  content: string
  contentType: "text" | "image" | "file" | "voice" | "video" | "system"
  timestamp: number
  status: "sending" | "sent" | "delivered" | "read" | "failed"
  replyTo?: string
  reactions?: MessageReaction[]
  isEncrypted: boolean
  signature?: string
  metadata?: MessageMetadata
}

export interface MessageMetadata {
  fileName?: string
  fileSize?: number
  fileMimeType?: string
  duration?: number
  thumbnail?: string
  dimensions?: { width: number; height: number }
}

export interface MessageReaction {
  userId: string
  emoji: string
  timestamp: number
}

export interface Chat {
  id: string
  type: "private" | "group" | "channel"
  participants: string[]
  name?: string
  avatar?: string
  lastMessage?: Message
  unreadCount: number
  isPinned: boolean
  isMuted: boolean
  isArchived: boolean
  createdAt: number
  updatedAt: number
  encryptionKey?: string
}

export interface TypingIndicator {
  chatId: string
  userId: string
  timestamp: number
}

export interface MessageSearchResult {
  message: Message
  chat: Chat
  matchedText: string
}

/** Listener callback signature used by the messaging engine event bus. */
export type MessagingEventListener = (data: unknown) => void

/** Persisted shape of the `starnet_messages` blob in distributed storage. */
export type PersistedMessageMap = Record<string, Message[]>

/** Direction of a friend request relative to the local user. */
export type FriendRequestDirection = "incoming" | "outgoing"

/** Lifecycle state of a friend request. */
export type FriendRequestStatus = "pending" | "accepted" | "rejected"

/**
 * A pending or resolved friend request between two identities.
 *
 * `fromId` is the requester, `toId` is the recipient. The local user
 * may appear as either depending on `direction`.
 */
export interface FriendRequest {
  id: string
  fromId: string
  fromUsername?: string
  fromDisplayName?: string
  toId: string
  message?: string
  direction: FriendRequestDirection
  status: FriendRequestStatus
  createdAt: number
  resolvedAt?: number
}

/** A discovered identity returned from `MessagingEngine.lookupIdentity`. */
export interface IdentityLookupResult {
  id: string
  displayName: string
  username: string
  isLocal: boolean
  reputation: number
  isOnline: boolean
  /** True when this identity is already in the contact list. */
  isContact: boolean
  /** True when there is already a pending request in either direction. */
  hasPendingRequest: boolean
}
