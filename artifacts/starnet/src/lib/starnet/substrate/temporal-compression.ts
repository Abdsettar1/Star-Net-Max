import { logger } from "../core"
/**
 * StarNet Substrate - Temporal Decay with State Compression
 *
 * As entities age and decay, their state is compressed.
 * Old data becomes increasingly summarized, reducing storage while preserving history.
 */

import type { Entity } from "./entity"
import { EntitySerializer } from "./serialization"

// ═══════════════════════════════════════════════════════════════
// COMPRESSION LEVELS
// ═══════════════════════════════════════════════════════════════

export enum CompressionLevel {
  NONE = 0, // Full data, no compression
  LOW = 1, // Minor compression, 90% fidelity
  MEDIUM = 2, // Moderate compression, 70% fidelity
  HIGH = 3, // Heavy compression, 50% fidelity
  ARCHIVE = 4, // Minimal data, 20% fidelity
}

/**
 * The shape of a compressed value: any JSON-representable value.
 * We accept primitives, arrays, plain records, or `null`.
 */
export type CompressedValue =
  | string
  | number
  | boolean
  | null
  | CompressedValue[]
  | { [key: string]: CompressedValue }

export interface CompressedEntity {
  id: string
  type: string
  compressionLevel: CompressionLevel
  compressedAt: number
  originalSize: number
  compressedSize: number
  data: CompressedValue
  metadata: {
    tags: string[]
    relationshipCount: number
    capabilityCount: number
  }
}

// ═══════════════════════════════════════════════════════════════
// COMPRESSION ENGINE
// ═══════════════════════════════════════════════════════════════

export class TemporalCompressionEngine {
  /**
   * Determine compression level based on entity age
   */
  determineCompressionLevel(entity: Entity): CompressionLevel {
    const age = Date.now() - entity.lifecycle.createdAt
    const lifePercentage = age / entity.temporal.ttl

    if (lifePercentage < 0.5) return CompressionLevel.NONE
    if (lifePercentage < 0.7) return CompressionLevel.LOW
    if (lifePercentage < 0.85) return CompressionLevel.MEDIUM
    if (lifePercentage < 0.95) return CompressionLevel.HIGH
    return CompressionLevel.ARCHIVE
  }

  /**
   * Compress entity based on compression level
   */
  async compress(entity: Entity, level?: CompressionLevel): Promise<CompressedEntity> {
    const compressionLevel = level ?? this.determineCompressionLevel(entity)
    const originalSize = EntitySerializer.getSize(entity)

    // `entity.data` is intentionally permissive at the substrate level:
    // every adapter narrows it before use. For compression we treat it as
    // an opaque JSON tree.
    const sourceData = entity.data as CompressedValue
    let compressedData: CompressedValue

    switch (compressionLevel) {
      case CompressionLevel.NONE:
        compressedData = sourceData
        break

      case CompressionLevel.LOW:
        compressedData = this.compressLow(sourceData)
        break

      case CompressionLevel.MEDIUM:
        compressedData = this.compressMedium(sourceData)
        break

      case CompressionLevel.HIGH:
        compressedData = this.compressHigh(sourceData)
        break

      case CompressionLevel.ARCHIVE:
        compressedData = this.compressArchive(sourceData)
        break
    }

    const compressed: CompressedEntity = {
      id: entity.id,
      type: entity.type,
      compressionLevel,
      compressedAt: Date.now(),
      originalSize,
      compressedSize: JSON.stringify(compressedData).length,
      data: compressedData,
      metadata: {
        tags: entity.metadata.tags,
        relationshipCount: entity.metadata.relationships.length,
        capabilityCount: entity.capabilities.capabilities.size,
      },
    }

    logger.log("INFO", "TemporalCompression", "Compressed entity:", [entity.id.substring(0, 16), "Level:", CompressionLevel[compressionLevel], "Savings:", ((1 - compressed.compressedSize / originalSize) * 100).toFixed(1) + "%"])

    return compressed
  }

  /**
   * Type guard: is this value a plain JSON-style record?
   */
  private isRecord(value: CompressedValue): value is { [key: string]: CompressedValue } {
    return typeof value === "object" && value !== null && !Array.isArray(value)
  }

  /**
   * Low compression: Remove verbose fields
   */
  private compressLow(data: CompressedValue): CompressedValue {
    if (!this.isRecord(data)) return data

    const compressed: { [key: string]: CompressedValue } = {}

    for (const [key, value] of Object.entries(data)) {
      // Skip metadata fields
      if (key === "metadata" || key === "debug" || key === "verbose") continue

      // Compress nested objects
      if (this.isRecord(value)) {
        compressed[key] = this.compressLow(value)
      } else {
        compressed[key] = value
      }
    }

    return compressed
  }

  /**
   * Medium compression: Summarize arrays and long strings
   */
  private compressMedium(data: CompressedValue): CompressedValue {
    if (typeof data === "string" && data.length > 100) {
      return data.substring(0, 100) + "..."
    }

    if (Array.isArray(data)) {
      // Keep first and last items, summarize middle
      if (data.length > 5) {
        return [data[0], `... ${data.length - 2} items ...`, data[data.length - 1]]
      }
      return data.map((item) => this.compressMedium(item))
    }

    if (!this.isRecord(data)) return data

    const compressed: { [key: string]: CompressedValue } = {}

    for (const [key, value] of Object.entries(data)) {
      if (key === "metadata" || key === "history" || key === "logs") continue

      if (Array.isArray(value) && value.length > 5) {
        compressed[key] = [value[0], `... ${value.length - 2} items ...`, value[value.length - 1]]
      } else if (typeof value === "string" && value.length > 100) {
        compressed[key] = value.substring(0, 100) + "..."
      } else if (this.isRecord(value) || Array.isArray(value)) {
        compressed[key] = this.compressMedium(value)
      } else {
        compressed[key] = value
      }
    }

    return compressed
  }

  /**
   * High compression: Keep only essential fields
   */
  private compressHigh(data: CompressedValue): CompressedValue {
    if (!this.isRecord(data)) {
      return typeof data === "string" && data.length > 50 ? data.substring(0, 50) + "..." : data
    }

    const essential: { [key: string]: CompressedValue } = {}

    // Only keep fields that are likely essential
    const essentialKeys = ["id", "type", "name", "title", "status", "value"]

    for (const key of essentialKeys) {
      if (key in data) {
        essential[key] = data[key]
      }
    }

    return essential
  }

  /**
   * Archive compression: Minimal summary only
   */
  private compressArchive(data: CompressedValue): CompressedValue {
    return {
      summary: "Archived entity data",
      type: typeof data,
      keys: this.isRecord(data) ? Object.keys(data).length : 0,
    }
  }

  /**
   * Calculate compression savings
   */
  calculateSavings(original: number, compressed: number): number {
    return (1 - compressed / original) * 100
  }
}

export const temporalCompression = new TemporalCompressionEngine()
