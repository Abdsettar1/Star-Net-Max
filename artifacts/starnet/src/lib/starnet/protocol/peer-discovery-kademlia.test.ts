/**
 * Unit tests for the pure Kademlia / DHT helpers.
 * No engine state — these are deterministic functions.
 */

import { describe, expect, it } from "vitest"
import {
  calculateDistance,
  calculateVariance,
  getBucketIndex,
  mapCapabilities,
} from "./peer-discovery-kademlia"
import { BUCKET_COUNT } from "./peer-discovery-types"

describe("calculateDistance", () => {
  it("returns 0 for two identical ids", () => {
    expect(calculateDistance("abc", "abc")).toBe(0)
    expect(calculateDistance("", "")).toBe(0)
  })

  it("is symmetric — XOR is commutative", () => {
    const a = calculateDistance("alice", "bob")
    const b = calculateDistance("bob", "alice")
    expect(a).toBe(b)
  })

  it("returns a non-zero distance for different ids", () => {
    expect(calculateDistance("a", "b")).toBeGreaterThan(0)
    expect(calculateDistance("alice", "bob")).toBeGreaterThan(0)
  })

  it("folds across the shorter id length only", () => {
    // "ab" vs "ab*" only XORs the first 2 chars (minLen).
    const short = calculateDistance("ab", "ab")
    const ext = calculateDistance("ab", "abc")
    expect(short).toBe(0)
    expect(ext).toBe(0) // because XOR runs only over minLen=2 ⇒ "ab" vs "ab"
  })

  it("returns an unsigned 32-bit value (no negative numbers)", () => {
    const d = calculateDistance(
      "\u00ff\u00ff\u00ff\u00ff",
      "\u0000\u0000\u0000\u0000",
    )
    expect(d).toBeGreaterThanOrEqual(0)
    expect(d).toBeLessThanOrEqual(0xffffffff)
  })
})

describe("getBucketIndex", () => {
  it("returns 0 for distance 0", () => {
    expect(getBucketIndex(0)).toBe(0)
  })

  it("returns 1 for distance 1, 2 for distance 2 or 3, etc.", () => {
    expect(getBucketIndex(1)).toBe(1)
    expect(getBucketIndex(2)).toBe(2)
    expect(getBucketIndex(3)).toBe(2)
    expect(getBucketIndex(4)).toBe(3)
    expect(getBucketIndex(7)).toBe(3)
    expect(getBucketIndex(8)).toBe(4)
  })

  it("caps at BUCKET_COUNT - 1", () => {
    // A 32-bit max distance still has only 32 leading-bit positions, so
    // the cap actually only kicks in for absurdly large bigints — but we
    // can still verify the upper bound is honoured.
    const max = 0xffffffff
    const idx = getBucketIndex(max)
    expect(idx).toBeLessThanOrEqual(BUCKET_COUNT - 1)
    expect(idx).toBe(32) // 32 right-shifts to drain a 32-bit value
  })
})

describe("calculateVariance", () => {
  it("returns 0 for an empty array", () => {
    expect(calculateVariance([])).toBe(0)
  })

  it("returns 0 for a single value", () => {
    expect(calculateVariance([42])).toBe(0)
  })

  it("returns 0 for all-equal values", () => {
    expect(calculateVariance([5, 5, 5, 5])).toBe(0)
  })

  it("returns the population standard deviation", () => {
    // mean of [2,4] is 3; variance = ((2-3)^2 + (4-3)^2)/2 = 1; std = 1.
    expect(calculateVariance([2, 4])).toBe(1)
    // mean of [1,3,5] is 3; variance = (4+0+4)/3 ≈ 2.667; std ≈ 1.633.
    expect(calculateVariance([1, 3, 5])).toBeCloseTo(Math.sqrt(8 / 3), 5)
  })
})

describe("mapCapabilities", () => {
  it("maps `storage` directly", () => {
    expect(mapCapabilities(["storage"])).toEqual(["storage"])
  })

  it("maps both `webrtc` and `messaging` to `relay`", () => {
    expect(mapCapabilities(["webrtc"])).toEqual(["relay"])
    expect(mapCapabilities(["messaging"])).toEqual(["relay"])
  })

  it("preserves order and combines multiple capabilities", () => {
    expect(mapCapabilities(["storage", "webrtc", "messaging"])).toEqual([
      "storage",
      "relay",
      "relay",
    ])
  })

  it("ignores unknown capability strings", () => {
    expect(mapCapabilities(["bogus", "storage", "weird"])).toEqual(["storage"])
  })

  it("falls back to `relay` when nothing maps", () => {
    expect(mapCapabilities([])).toEqual(["relay"])
    expect(mapCapabilities(["bogus", "weird"])).toEqual(["relay"])
  })
})
