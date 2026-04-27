/**
 * Pure Kademlia / DHT helpers used by the peer-discovery engine.
 * No state, no IO — easy to unit-test.
 */

import {
  BUCKET_COUNT,
  type PeerCapability,
} from "./peer-discovery-types"

/**
 * XOR-style distance between two peer-id strings.
 *
 * NOTE: this is a simplified 32-bit folding of the per-character XOR
 * (not a full SHA-256-bit XOR). It's deterministic and good enough for
 * the bucket-index heuristic below. A future hardening pass should
 * replace this with a real big-int XOR over the SHA-256 ids.
 */
export function calculateDistance(id1: string, id2: string): number {
  let distance = 0
  const minLen = Math.min(id1.length, id2.length)

  for (let i = 0; i < minLen; i++) {
    const c1 = id1.charCodeAt(i)
    const c2 = id2.charCodeAt(i)
    distance = (distance << 8) | (c1 ^ c2)
  }

  return distance >>> 0 // unsigned 32-bit
}

/**
 * Map a 32-bit `distance` to a bucket index in [0, BUCKET_COUNT - 1].
 * Returns 0 for distance 0; otherwise the number of right-shifts
 * required to reduce `distance` to 0, capped at `BUCKET_COUNT - 1`.
 */
export function getBucketIndex(distance: number): number {
  if (distance === 0) return 0
  let index = 0
  let temp = distance
  while (temp > 0 && index < BUCKET_COUNT - 1) {
    temp = temp >>> 1
    index++
  }
  return Math.min(index, BUCKET_COUNT - 1)
}

/**
 * Sample standard deviation (uses N, not N-1, to match the original
 * implementation). Returns 0 for an empty input.
 */
export function calculateVariance(values: number[]): number {
  if (values.length === 0) return 0
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const variance =
    values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length
  return Math.sqrt(variance)
}

/**
 * Translate the loose-string `capabilities` advertised over the DHT
 * into the strict {@link PeerCapability} union the engine works in.
 *
 * - `storage` ↦ `storage`
 * - `webrtc` / `messaging` ↦ `relay`
 * - everything else ↦ ignored
 *
 * If the result is empty, `relay` is added as a sensible default so
 * every discovered peer is at least usable as a hop.
 */
export function mapCapabilities(caps: string[]): PeerCapability[] {
  const mapped: PeerCapability[] = []
  for (const cap of caps) {
    if (cap === "storage") mapped.push("storage")
    else if (cap === "webrtc" || cap === "messaging") mapped.push("relay")
  }
  if (mapped.length === 0) mapped.push("relay")
  return mapped
}
