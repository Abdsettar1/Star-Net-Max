/**
 * StarNet Core — public barrel.
 *
 * The core layer is split into focused modules; this file is the stable
 * import surface used by the rest of the app via `@/lib/starnet/core`:
 *
 * - `types.ts`            — pure data contracts (KeyPair, FlowTransaction, …)
 * - `errors.ts`           — `StarNetError` + 4 subclasses
 * - `logger.ts`           — `Logger` class + `logger` singleton
 * - `storage.ts`          — light `DistributedStorage` (in-memory + localStorage)
 * - `crypto-engine.ts`    — `CryptoEngine` class + `cryptoEngine` singleton
 * - `liquid-identity.ts`  — `LiquidIdentity` class + `liquidIdentity` singleton
 * - `flow-economy.ts`     — `FlowEconomy` class + `flowEconomy` singleton
 * - `init.ts`             — `initializeStarNet(identityId)`
 *
 * Re-exports below cover every name the previous monolithic file exposed
 * so existing consumers keep working without any change.
 */

export type {
  KeyPair,
  SealedData,
  SignedMessage,
  LiquidIdentityData,
  SubIdentity,
  IdentityProof,
  FlowTransaction,
  FlowBalance,
  GrantReason,
  ServiceType,
} from "./types"

export {
  StarNetError,
  CryptoError,
  StorageError,
  IdentityError,
  FlowError,
} from "./errors"

export type { LogLevel, LogEntry } from "./logger"
export { Logger, logger } from "./logger"

export { DistributedStorage, distributedStorage } from "./storage"

export { CryptoEngine, cryptoEngine } from "./crypto-engine"

export { LiquidIdentity, liquidIdentity } from "./liquid-identity"

export { FlowEconomy, flowEconomy } from "./flow-economy"

export { initializeStarNet } from "./init"

export {
  RequestCorrelator,
  RequestCancelledError,
  RequestTimeoutError,
  REQUEST_ID_BYTES,
} from "./request-correlation"
