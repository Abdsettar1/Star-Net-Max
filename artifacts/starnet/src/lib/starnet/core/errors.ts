/**
 * Typed error hierarchy for the StarNet core.
 *
 * All errors carry a stable `code` (e.g. `CRYPTO_ERROR`) plus an optional
 * untyped `details` payload (usually the underlying `Error`) so callers can
 * distinguish user-facing vs. infra failures without string matching.
 */

export class StarNetError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message)
    this.name = "StarNetError"
  }
}

export class CryptoError extends StarNetError {
  constructor(message: string, details?: unknown) {
    super("CRYPTO_ERROR", message, details)
    this.name = "CryptoError"
  }
}

export class StorageError extends StarNetError {
  constructor(message: string, details?: unknown) {
    super("STORAGE_ERROR", message, details)
    this.name = "StorageError"
  }
}

export class IdentityError extends StarNetError {
  constructor(message: string, details?: unknown) {
    super("IDENTITY_ERROR", message, details)
    this.name = "IdentityError"
  }
}

export class FlowError extends StarNetError {
  constructor(message: string, details?: unknown) {
    super("FLOW_ERROR", message, details)
    this.name = "FlowError"
  }
}
