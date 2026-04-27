/**
 * Tunable constants for the messaging engine. Pure data, no imports —
 * convenient for tests and for keeping the engine class focused on
 * behaviour.
 */

export const STORAGE_KEYS = {
  contacts: "starnet_contacts",
  chats: "starnet_chats",
  messages: "starnet_messages",
  friendRequests: "starnet_friend_requests",
  identityRegistry: "starnet_identity_registry",
} as const

/** Persisted message bodies expire after this many ms. */
export const MESSAGES_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

/** Hard cap on the number of messages persisted per chat. */
export const PER_CHAT_HISTORY_LIMIT = 100

/** Simulated delay between `sending` → `sent` status. */
export const SEND_ACK_DELAY_MS = 300

/** Simulated delay between `sent` → `delivered` status. */
export const DELIVERY_DELAY_MS = 500

/** A typing indicator is considered stale after this many ms of silence. */
export const TYPING_TIMEOUT_MS = 5_000
