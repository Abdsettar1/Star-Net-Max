/**
 * Unit tests for the generic RequestCorrelator. Pure data — no
 * SGN, no engine state. The whole point of this utility is that
 * it is testable in isolation.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  REQUEST_ID_BYTES,
  RequestCancelledError,
  RequestCorrelator,
  RequestTimeoutError,
} from "./request-correlation"

describe("RequestCorrelator.generateId", () => {
  it("returns a lowercase hex string of the documented length", () => {
    const c = new RequestCorrelator<unknown>()
    const id = c.generateId()
    expect(id).toMatch(/^[0-9a-f]+$/)
    expect(id).toHaveLength(REQUEST_ID_BYTES * 2)
  })

  it("produces unique ids across many calls", () => {
    const c = new RequestCorrelator<unknown>()
    const ids = new Set<string>()
    for (let i = 0; i < 100; i++) ids.add(c.generateId())
    expect(ids.size).toBe(100)
  })
})

describe("RequestCorrelator.await + resolve", () => {
  it("resolves with the matching response", async () => {
    const c = new RequestCorrelator<{ value: number }>()
    const id = c.generateId()
    const promise = c.await(id, 1_000)
    expect(c.pendingCount()).toBe(1)
    expect(c.isPending(id)).toBe(true)

    const matched = c.resolve(id, { value: 42 })
    expect(matched).toBe(true)
    expect(c.pendingCount()).toBe(0)
    expect(c.isPending(id)).toBe(false)
    await expect(promise).resolves.toEqual({ value: 42 })
  })

  it("rejects re-using a requestId that is already in flight", async () => {
    const c = new RequestCorrelator<string>()
    const id = "duplicate"
    const first = c.await(id, 1_000)

    await expect(c.await(id, 1_000)).rejects.toThrow(/Duplicate requestId/)

    // First request is still in flight and unaffected.
    expect(c.isPending(id)).toBe(true)
    c.resolve(id, "ok")
    await expect(first).resolves.toBe("ok")
  })

  it("returns false from resolve() when requestId is unknown", () => {
    const c = new RequestCorrelator<string>()
    expect(c.resolve("never-registered", "anything")).toBe(false)
  })

  it("ignores late duplicate responses (only the first wins)", async () => {
    const c = new RequestCorrelator<string>()
    const id = c.generateId()
    const promise = c.await(id, 1_000)

    expect(c.resolve(id, "first")).toBe(true)
    expect(c.resolve(id, "second")).toBe(false) // already resolved & cleared
    expect(c.resolve(id, "third")).toBe(false)

    await expect(promise).resolves.toBe("first")
    expect(c.pendingCount()).toBe(0)
  })
})

describe("RequestCorrelator.await + timeout", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("rejects with RequestTimeoutError after the configured timeout", async () => {
    const c = new RequestCorrelator<string>()
    const id = c.generateId()
    const promise = c.await(id, 500)

    vi.advanceTimersByTime(499)
    expect(c.isPending(id)).toBe(true)

    vi.advanceTimersByTime(1)
    await expect(promise).rejects.toBeInstanceOf(RequestTimeoutError)
    await promise.catch((err: RequestTimeoutError) => {
      expect(err.requestId).toBe(id)
      expect(err.timeoutMs).toBe(500)
    })
    expect(c.pendingCount()).toBe(0)
  })

  it("clears the timeout when resolve() arrives first", async () => {
    const c = new RequestCorrelator<number>()
    const id = c.generateId()
    const promise = c.await(id, 1_000)

    vi.advanceTimersByTime(100)
    c.resolve(id, 7)

    // Advance past when the timeout would have fired.
    vi.advanceTimersByTime(5_000)

    await expect(promise).resolves.toBe(7)
    // Late timeout firing must be a no-op (no pending entry to evict).
    expect(c.pendingCount()).toBe(0)
  })

  it("clears the timeout when reject() arrives first", async () => {
    const c = new RequestCorrelator<number>()
    const id = c.generateId()
    const promise = c.await(id, 1_000)

    vi.advanceTimersByTime(100)
    expect(c.reject(id, new Error("peer disconnected"))).toBe(true)

    vi.advanceTimersByTime(5_000)

    await expect(promise).rejects.toThrow("peer disconnected")
    expect(c.pendingCount()).toBe(0)
  })
})

describe("RequestCorrelator.reject", () => {
  it("returns false for an unknown requestId", () => {
    const c = new RequestCorrelator<string>()
    expect(c.reject("unknown", new Error("noop"))).toBe(false)
  })

  it("rejects the matching pending request and clears it", async () => {
    const c = new RequestCorrelator<string>()
    const id = c.generateId()
    const promise = c.await(id, 10_000)

    expect(c.reject(id, new Error("disconnect"))).toBe(true)
    await expect(promise).rejects.toThrow("disconnect")
    expect(c.pendingCount()).toBe(0)
  })
})

describe("RequestCorrelator.rejectAll", () => {
  it("rejects every in-flight request with RequestCancelledError", async () => {
    const c = new RequestCorrelator<string>()
    const id1 = c.generateId()
    const id2 = c.generateId()
    const id3 = c.generateId()
    const p1 = c.await(id1, 10_000)
    const p2 = c.await(id2, 10_000)
    const p3 = c.await(id3, 10_000)

    expect(c.pendingCount()).toBe(3)
    c.rejectAll("engine shutdown")
    expect(c.pendingCount()).toBe(0)

    for (const promise of [p1, p2, p3]) {
      await expect(promise).rejects.toBeInstanceOf(RequestCancelledError)
    }
    await p1.catch((err: RequestCancelledError) => {
      expect(err.requestId).toBe(id1)
      expect(err.message).toMatch(/engine shutdown/)
    })
  })

  it("is a no-op when there are no pending requests", () => {
    const c = new RequestCorrelator<string>()
    expect(() => c.rejectAll("nothing")).not.toThrow()
    expect(c.pendingCount()).toBe(0)
  })
})

describe("RequestTimeoutError + RequestCancelledError", () => {
  it("are subclasses of Error with stable names + fields", () => {
    const t = new RequestTimeoutError("abc", 250)
    expect(t).toBeInstanceOf(Error)
    expect(t.name).toBe("RequestTimeoutError")
    expect(t.requestId).toBe("abc")
    expect(t.timeoutMs).toBe(250)

    const c = new RequestCancelledError("abc", "shutdown")
    expect(c).toBeInstanceOf(Error)
    expect(c.name).toBe("RequestCancelledError")
    expect(c.requestId).toBe("abc")
    expect(c.message).toMatch(/shutdown/)
  })
})
