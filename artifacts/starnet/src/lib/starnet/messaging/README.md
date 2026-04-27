# Messaging

End-to-end encrypted P2P chat over the SGN `"messaging"` channel.

## Files
- `types.ts` — `Chat`, `Contact`, `Message`, `MessageReaction`, `TypingIndicator`, `MessageMetadata`, `MessageSearchResult`, `PersistedMessageMap`, `MessagingEventListener`.
- `crypto.ts` — `MessageCrypto` singleton. Per-recipient ECDH → HKDF → AES-GCM session key. Forward secrecy via key ratchet.
- `engine.ts` — `MessagingEngine` singleton. Stores chats / contacts / messages, handles SGN ingress, dispatches typing + delivery receipts, exposes events.
- `engine-formatting.ts` — pure formatters (timestamp, preview, mention parsing).
- `engine-constants.ts` — limits and tunables (MAX\_MESSAGE\_LENGTH, RATCHET\_INTERVAL, ...).
- `demo-data.ts` — Arabic seed contacts + sample chats for first-run UX.

## Public surface
Re-exported via `@/lib/starnet/messaging`.

## Tests
`messaging-engine.test.ts`, `engine-formatting.test.ts`.
