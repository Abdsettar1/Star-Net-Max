# Core

Foundation layer for StarNet. Every other engine builds on this.

## Files
- `types.ts` — pure data contracts (`KeyPair`, `LiquidIdentityData`, `FlowTransaction`, `SealedData`, `SignedMessage`).
- `errors.ts` — `StarNetError` + 4 specialised subclasses (`CryptoError`, `StorageError`, `IdentityError`, `FlowError`).
- `logger.ts` — `Logger` class + `logger` singleton. Levels: INFO / WARN / ERROR / DEBUG. In-memory ring buffer.
- `storage.ts` — `DistributedStorage` (in-memory + `localStorage` mirror). Used by identity & flow ledger.
- `crypto-engine.ts` — `CryptoEngine` singleton wrapping WebCrypto: ECDSA P-256 keys, AES-GCM seal, ECDH shared secrets, Argon2-style key derivation via PBKDF2.
- `liquid-identity.ts` — `LiquidIdentity` singleton: generate / load / save / sub-identity / proof-of-knowledge.
- `flow-economy.ts` — `FlowEconomy` singleton. Append-only signed ledger keyed by identity. Ten transaction types incl. `genesis`, `peer_relay`, `app_install`, `vpn_session`.
- `init.ts` — `initializeStarNet(identityId)` boots ledger + grants genesis flow on first run.
- `request-correlation.ts` — generic `RequestCorrelator<T>` (single-resolve per requestId, timeout, cancel). Used by every request/response wire protocol (search, peer-discovery, etc.).

## Public surface
Re-exported via `@/lib/starnet/core`. The barrel is the only stable import path; never reach into individual files from outside this directory.

## Tests
`crypto-engine.test.ts`, `liquid-identity.test.ts`, `flow-economy.test.ts`, `request-correlation.test.ts`.
