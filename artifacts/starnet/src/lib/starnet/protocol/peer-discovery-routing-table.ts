/**
 * Kademlia routing table — a fixed array of `BUCKET_COUNT` k-buckets
 * keyed by the leading-bit distance to the local peer.
 *
 * Buckets are bounded at `K_BUCKET_SIZE`. When full, the least
 * reliable entry (highest failure count, oldest contact) is evicted
 * to make room for the new peer. Existing peers re-inserted into the
 * same bucket get bumped to the most-recently-seen tail position.
 *
 * Pure data structure — no IO, no logging. Easy to unit-test in
 * isolation. The discovery engine wires it into its lifecycle.
 */

import {
  calculateDistance,
  getBucketIndex,
} from "./peer-discovery-kademlia"
import {
  BUCKET_COUNT,
  K_BUCKET_SIZE,
  type RoutingTableEntry,
} from "./peer-discovery-types"

export class RoutingTable {
  private buckets: Map<number, RoutingTableEntry[]> = new Map()

  constructor() {
    for (let i = 0; i < BUCKET_COUNT; i++) {
      this.buckets.set(i, [])
    }
  }

  /**
   * Insert or refresh `peerId` in the appropriate k-bucket relative
   * to `localPeerId`. Returns the bucket index that was touched.
   */
  upsert(localPeerId: string, peerId: string): number {
    const distance = calculateDistance(localPeerId, peerId)
    const bucketIndex = getBucketIndex(distance)
    const bucket = this.buckets.get(bucketIndex) || []

    const existingIndex = bucket.findIndex((e) => e.peerId === peerId)
    if (existingIndex >= 0) {
      // Move to tail (most recently seen) and reset failure count.
      const entry = bucket.splice(existingIndex, 1)[0]
      entry.lastContact = Date.now()
      entry.failureCount = 0
      bucket.push(entry)
    } else if (bucket.length < K_BUCKET_SIZE) {
      bucket.push({
        peerId,
        distance,
        lastContact: Date.now(),
        failureCount: 0,
      })
    } else {
      // Bucket full — evict the least reliable entry.
      const leastReliable = bucket.reduce((min, entry) =>
        entry.failureCount > min.failureCount ||
        entry.lastContact < min.lastContact
          ? entry
          : min,
      )
      const idx = bucket.indexOf(leastReliable)
      if (idx >= 0) {
        bucket.splice(idx, 1)
        bucket.push({
          peerId,
          distance,
          lastContact: Date.now(),
          failureCount: 0,
        })
      }
    }

    this.buckets.set(bucketIndex, bucket)
    return bucketIndex
  }

  /** Read-only access to a single bucket (or `undefined` if out of range). */
  getBucket(index: number): readonly RoutingTableEntry[] | undefined {
    return this.buckets.get(index)
  }

  /** All entries across every bucket, flattened. */
  getAllEntries(): RoutingTableEntry[] {
    const out: RoutingTableEntry[] = []
    for (const bucket of this.buckets.values()) {
      out.push(...bucket)
    }
    return out
  }
}
