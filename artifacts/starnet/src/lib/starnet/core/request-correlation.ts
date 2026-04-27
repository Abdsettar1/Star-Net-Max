/**
 * ═══════════════════════════════════════════════════════════════
 * RequestCorrelator — generic request/response correlator
 * ═══════════════════════════════════════════════════════════════
 *
 * The SGN data channel is asynchronous and message-oriented: a
 * `peer-list-request`, a `storage-fetch`, or a `message-fetch`
 * leaves the engine and — at some indeterminate point later — a
 * matching response message arrives via a separate `onMessage`
 * callback. To turn that into the request/response shape callers
 * actually want (an `await` that resolves with the response or
 * rejects on timeout), every request carries a fresh, unguessable
 * `requestId`, the response echoes it back, and this correlator
 * connects the two halves.
 *
 * Design properties:
 *
 *   - Generic in `TResponse`. One `RequestCorrelator<MyType>`
 *     instance per channel keeps the response shape strictly typed.
 *   - Single-resolve: only the **first** matching response wins.
 *     Late duplicates are silently dropped, so it is always safe
 *     to fan out the same `requestId` to several peers in parallel.
 *   - Timeouts are mandatory. Every `await` is wrapped in a
 *     `setTimeout` that rejects with a typed `RequestTimeoutError`.
 *   - Cleanup is automatic on resolve / reject / timeout, so the
 *     pending map never leaks.
 *   - `rejectAll()` is provided for engine shutdown so in-flight
 *     awaits unblock instead of dangling forever.
 *
 * The class is pure data — no SGN imports, no logging — which keeps
 * it trivially unit-testable in isolation.
 */

/**
 * Thrown via the rejected promise returned by {@link RequestCorrelator.await}
 * when the response does not arrive within the configured timeout.
 */
export class RequestTimeoutError extends Error {
  readonly requestId: string
  readonly timeoutMs: number

  constructor(requestId: string, timeoutMs: number) {
    super(`Request ${requestId} timed out after ${timeoutMs}ms`)
    this.name = "RequestTimeoutError"
    this.requestId = requestId
    this.timeoutMs = timeoutMs
  }
}

/**
 * Thrown via the rejected promise returned by {@link RequestCorrelator.await}
 * when the engine cancels in-flight requests (typically on shutdown
 * or peer disconnect).
 */
export class RequestCancelledError extends Error {
  readonly requestId: string

  constructor(requestId: string, reason: string) {
    super(`Request ${requestId} cancelled: ${reason}`)
    this.name = "RequestCancelledError"
    this.requestId = requestId
  }
}

interface PendingRequest<TResponse> {
  resolve: (response: TResponse) => void
  reject: (err: Error) => void
  timeoutHandle: ReturnType<typeof setTimeout>
}

/** Bytes of randomness in a generated correlation id (32 hex chars). */
export const REQUEST_ID_BYTES = 16

export class RequestCorrelator<TResponse> {
  private pending = new Map<string, PendingRequest<TResponse>>()

  /**
   * Generate a fresh, cryptographically random correlation id as a
   * lowercase hex string. Uses `globalThis.crypto.getRandomValues`
   * which is available in browsers, jsdom, and Node ≥ 19.
   */
  generateId(): string {
    const bytes = new Uint8Array(REQUEST_ID_BYTES)
    globalThis.crypto.getRandomValues(bytes)
    let hex = ""
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, "0")
    }
    return hex
  }

  /**
   * Register a pending request and return a promise that resolves
   * when {@link resolve} is called with the matching `requestId`,
   * or rejects with {@link RequestTimeoutError} after `timeoutMs`.
   *
   * Throws synchronously if `requestId` is already in flight — that
   * is always a programming bug (re-using the same id).
   */
  await(requestId: string, timeoutMs: number): Promise<TResponse> {
    if (this.pending.has(requestId)) {
      return Promise.reject(
        new Error(`Duplicate requestId in flight: ${requestId}`),
      )
    }

    return new Promise<TResponse>((resolve, reject) => {
      const timeoutHandle = setTimeout(() => {
        if (this.pending.delete(requestId)) {
          reject(new RequestTimeoutError(requestId, timeoutMs))
        }
      }, timeoutMs)

      this.pending.set(requestId, { resolve, reject, timeoutHandle })
    })
  }

  /**
   * Fulfil the request keyed by `requestId`. Returns `true` if a
   * pending request was matched (and the caller's promise resolved),
   * `false` if `requestId` is unknown — typically a late duplicate
   * after the first peer already responded, or a stray message.
   * Either way the call is harmless.
   */
  resolve(requestId: string, response: TResponse): boolean {
    const pending = this.pending.get(requestId)
    if (!pending) return false

    clearTimeout(pending.timeoutHandle)
    this.pending.delete(requestId)
    pending.resolve(response)
    return true
  }

  /**
   * Reject a single in-flight request — typically when the
   * specific peer the request was sent to disconnects or returns
   * a protocol-level error.
   */
  reject(requestId: string, err: Error): boolean {
    const pending = this.pending.get(requestId)
    if (!pending) return false

    clearTimeout(pending.timeoutHandle)
    this.pending.delete(requestId)
    pending.reject(err)
    return true
  }

  /**
   * Reject every in-flight request with a {@link RequestCancelledError}.
   * Used during engine shutdown so awaiting callers unblock instead
   * of dangling on the timeout.
   */
  rejectAll(reason: string): void {
    const snapshot = Array.from(this.pending.entries())
    this.pending.clear()
    for (const [requestId, pending] of snapshot) {
      clearTimeout(pending.timeoutHandle)
      pending.reject(new RequestCancelledError(requestId, reason))
    }
  }

  /** Number of currently-in-flight requests. Inspector only. */
  pendingCount(): number {
    return this.pending.size
  }

  /** True iff the given id is currently awaiting a response. */
  isPending(requestId: string): boolean {
    return this.pending.has(requestId)
  }
}
