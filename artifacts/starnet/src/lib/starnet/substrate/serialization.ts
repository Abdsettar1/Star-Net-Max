/**
 * StarNet Substrate - Deterministic Serialization
 *
 * All entities must be serializable in a deterministic way
 * for content-derived IDs and cryptographic verification.
 */

import type { Entity } from "./entity"

// ═══════════════════════════════════════════════════════════════
// SERIALIZATION
// ═══════════════════════════════════════════════════════════════

export class EntitySerializer {
  /**
   * Serialize entity to canonical form (for hashing)
   * Must be deterministic - same entity always produces same output
   */
  static toCanonical(entity: Entity): string {
    // Create a copy without non-deterministic fields
    const canonical = {
      type: entity.type,
      version: entity.version,
      data: entity.data,
      temporal: {
        ttl: entity.temporal.ttl,
        renewalPolicy: entity.temporal.renewalPolicy,
        decayThreshold: entity.temporal.decayThreshold,
        decayFunction: entity.temporal.decayFunction,
        canRenew: entity.temporal.canRenew,
        maxRenewals: entity.temporal.maxRenewals,
        renewalCost: entity.temporal.renewalCost,
      },
      metadata: {
        tags: entity.metadata.tags.sort(), // Sort for determinism
        relationships: entity.metadata.relationships.slice().sort((a, b) => a.targetId.localeCompare(b.targetId)), // Sort relationships
      },
    }

    return JSON.stringify(canonical, this.deterministicReplacer)
  }

  /**
   * Serialize entity to compact form (for transmission)
   */
  static toCompact(entity: Entity): string {
    const compact = {
      i: entity.id,
      t: entity.type,
      v: entity.version,
      d: entity.data,
      l: {
        s: entity.lifecycle.state,
        c: entity.lifecycle.createdAt,
        a: entity.lifecycle.activatedAt,
        t: entity.temporal.ttl,
      },
      h: entity.contentHash,
      sig: entity.signature,
    }

    return JSON.stringify(compact)
  }

  /**
   * Serialize entity to full form (with all metadata)
   */
  static toFull(entity: Entity): string {
    return JSON.stringify(entity, this.fullReplacer, 2)
  }

  /**
   * Deserialize entity from JSON string
   */
  static fromJSON(json: string): Entity {
    const parsed = JSON.parse(json, this.fullReviver)

    // Reconstruct Map objects
    if (parsed.capabilities && parsed.capabilities.capabilities) {
      parsed.capabilities.capabilities = new Map(Object.entries(parsed.capabilities.capabilities))
    }

    return parsed as Entity
  }

  /**
   * Deterministic JSON replacer
   */
  private static deterministicReplacer(_key: string, value: unknown): unknown {
    if (value instanceof Map) {
      // Convert Map to sorted array
      return Array.from(value.entries()).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    }

    if (value && typeof value === "object" && !Array.isArray(value)) {
      // Sort object keys
      const obj = value as Record<string, unknown>
      return Object.keys(obj)
        .sort()
        .reduce<Record<string, unknown>>((sorted, key) => {
          sorted[key] = obj[key]
          return sorted
        }, {})
    }

    return value
  }

  /**
   * Full JSON replacer (preserves all data)
   */
  private static fullReplacer(_key: string, value: unknown): unknown {
    if (value instanceof Map) {
      return {
        __type: "Map",
        entries: Array.from(value.entries()),
      }
    }
    return value
  }

  /**
   * Full JSON reviver (reconstructs complex types)
   */
  private static fullReviver(_key: string, value: unknown): unknown {
    if (value && typeof value === "object" && (value as { __type?: string }).__type === "Map") {
      return new Map((value as { entries: Array<[unknown, unknown]> }).entries)
    }
    return value
  }

  /**
   * Calculate entity size in bytes
   */
  static getSize(entity: Entity): number {
    const full = this.toFull(entity)
    return new Blob([full]).size
  }

  /**
   * Compress entity for storage
   */
  static async compress(entity: Entity): Promise<ArrayBuffer> {
    const full = this.toFull(entity)
    const encoder = new TextEncoder()
    const data = encoder.encode(full)

    // Use CompressionStream if available
    if (typeof CompressionStream !== "undefined") {
      const stream = new Blob([data]).stream()
      const compressed = stream.pipeThrough(new CompressionStream("gzip"))
      const buffer = await new Response(compressed).arrayBuffer()
      return buffer
    }

    // Fallback to uncompressed
    return data.buffer
  }

  /**
   * Decompress entity from storage
   */
  static async decompress(compressed: ArrayBuffer): Promise<Entity> {
    // Use DecompressionStream if available
    if (typeof DecompressionStream !== "undefined") {
      const stream = new Blob([compressed]).stream()
      const decompressed = stream.pipeThrough(new DecompressionStream("gzip"))
      const text = await new Response(decompressed).text()
      return this.fromJSON(text)
    }

    // Fallback to uncompressed
    const decoder = new TextDecoder()
    const text = decoder.decode(compressed)
    return this.fromJSON(text)
  }
}
