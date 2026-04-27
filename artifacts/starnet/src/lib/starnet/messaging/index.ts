/**
 * StarNet Encrypted Messaging — public barrel.
 *
 * P2P end-to-end encrypted communication. Implementation is split across
 * sibling modules; this file is the stable public surface that the rest of
 * the app imports from (`@/lib/starnet/messaging`):
 *
 * - `types.ts`     — pure interfaces (Contact, Message, Chat, ...)
 * - `crypto.ts`    — `MessageCrypto` class + `messageCrypto` singleton
 * - `demo-data.ts` — Arabic seed data for first-run state
 * - `engine.ts`    — `MessagingEngine` class + `messagingEngine` singleton
 */

export type {
  Chat,
  Contact,
  FriendRequest,
  FriendRequestDirection,
  FriendRequestStatus,
  IdentityLookupResult,
  Message,
  MessageMetadata,
  MessageReaction,
  MessageSearchResult,
  MessagingEventListener,
  PersistedMessageMap,
  TypingIndicator,
} from "./types"

export { MessageCrypto, messageCrypto } from "./crypto"
export { MessagingEngine, messagingEngine } from "./engine"
