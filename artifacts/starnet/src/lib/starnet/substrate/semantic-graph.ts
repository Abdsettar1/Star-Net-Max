/**
 * StarNet Substrate - Semantic Graph Engine
 *
 * Entities form a semantic graph where relationships have meaning.
 * Enables powerful queries, traversals, and emergent patterns.
 */

import type { Entity, EntityRelationship } from "./entity"
import { entityStore } from "./entity-store"

// ═══════════════════════════════════════════════════════════════
// SEMANTIC GRAPH TYPES
// ═══════════════════════════════════════════════════════════════

export interface GraphQuery {
  startEntityId: string
  relationshipTypes?: string[]
  maxDepth?: number
  minStrength?: number
  includeDecayed?: boolean
}

export interface GraphPath {
  entities: Entity[]
  relationships: EntityRelationship[]
  totalStrength: number
  depth: number
}

export interface GraphCluster {
  centroid: string
  members: string[]
  density: number
  avgStrength: number
}

// ═══════════════════════════════════════════════════════════════
// SEMANTIC GRAPH ENGINE
// ═══════════════════════════════════════════════════════════════

export class SemanticGraphEngine {
  private adjacencyMap = new Map<string, Set<string>>()
  private reverseMap = new Map<string, Set<string>>()

  /**
   * Index an entity's relationships into the graph
   */
  index(entity: Entity): void {
    if (!this.adjacencyMap.has(entity.id)) {
      this.adjacencyMap.set(entity.id, new Set())
    }

    for (const rel of entity.metadata.relationships) {
      // Forward link
      this.adjacencyMap.get(entity.id)!.add(rel.targetId)

      // Reverse link for bidirectional traversal
      if (!this.reverseMap.has(rel.targetId)) {
        this.reverseMap.set(rel.targetId, new Set())
      }
      this.reverseMap.get(rel.targetId)!.add(entity.id)
    }
  }

  /**
   * Remove entity from graph
   */
  unindex(entityId: string): void {
    // Remove forward links
    const targets = this.adjacencyMap.get(entityId)
    if (targets) {
      for (const targetId of targets) {
        this.reverseMap.get(targetId)?.delete(entityId)
      }
      this.adjacencyMap.delete(entityId)
    }

    // Remove reverse links
    const sources = this.reverseMap.get(entityId)
    if (sources) {
      for (const sourceId of sources) {
        this.adjacencyMap.get(sourceId)?.delete(entityId)
      }
      this.reverseMap.delete(entityId)
    }
  }

  /**
   * Find all paths between two entities
   */
  async findPaths(query: GraphQuery): Promise<GraphPath[]> {
    const paths: GraphPath[] = []
    const visited = new Set<string>()
    const maxDepth = query.maxDepth || 5
    const minStrength = query.minStrength || 0

    async function dfs(
      currentId: string,
      targetId: string | null,
      depth: number,
      currentPath: Entity[],
      currentRels: EntityRelationship[],
      strengthSum: number,
    ): Promise<void> {
      if (depth > maxDepth) return
      if (visited.has(currentId)) return

      visited.add(currentId)

      const entity = await entityStore.get(currentId)
      if (!entity) {
        visited.delete(currentId)
        return
      }

      currentPath.push(entity)

      // If we've reached target (or just exploring), record path
      if (!targetId || currentId === targetId) {
        if (strengthSum >= minStrength) {
          paths.push({
            entities: [...currentPath],
            relationships: [...currentRels],
            totalStrength: strengthSum,
            depth,
          })
        }
      }

      // Continue traversal
      for (const rel of entity.metadata.relationships) {
        // Filter by relationship type if specified
        if (query.relationshipTypes && !query.relationshipTypes.includes(rel.type)) {
          continue
        }

        // Skip decayed relationships unless explicitly included
        if (!query.includeDecayed && rel.strength < 0.1) {
          continue
        }

        currentRels.push(rel)
        await dfs(rel.targetId, targetId, depth + 1, currentPath, currentRels, strengthSum + rel.strength)
        currentRels.pop()
      }

      currentPath.pop()
      visited.delete(currentId)
    }

    await dfs(query.startEntityId, null, 0, [], [], 0)

    return paths.sort((a, b) => b.totalStrength - a.totalStrength)
  }

  /**
   * Find entities within N hops
   */
  async findNeighbors(entityId: string, maxHops: number): Promise<Set<string>> {
    const neighbors = new Set<string>()
    const queue: Array<{ id: string; depth: number }> = [{ id: entityId, depth: 0 }]
    const visited = new Set<string>()

    while (queue.length > 0) {
      const { id, depth } = queue.shift()!

      if (visited.has(id) || depth > maxHops) continue
      visited.add(id)

      if (id !== entityId) {
        neighbors.add(id)
      }

      const targets = this.adjacencyMap.get(id) || new Set()
      for (const targetId of targets) {
        queue.push({ id: targetId, depth: depth + 1 })
      }
    }

    return neighbors
  }

  /**
   * Detect clusters/communities in the graph
   */
  async detectClusters(minSize = 3): Promise<GraphCluster[]> {
    const clusters: GraphCluster[] = []
    const visited = new Set<string>()

    for (const [nodeId] of this.adjacencyMap) {
      if (visited.has(nodeId)) continue

      // BFS to find connected component
      const component = new Set<string>()
      const queue = [nodeId]

      while (queue.length > 0) {
        const current = queue.shift()!
        if (visited.has(current)) continue

        visited.add(current)
        component.add(current)

        const neighbors = this.adjacencyMap.get(current) || new Set()
        for (const neighbor of neighbors) {
          if (!visited.has(neighbor)) {
            queue.push(neighbor)
          }
        }
      }

      if (component.size >= minSize) {
        // Calculate cluster metrics
        let totalStrength = 0
        let edgeCount = 0

        for (const memberId of component) {
          const entity = await entityStore.get(memberId)
          if (entity) {
            for (const rel of entity.metadata.relationships) {
              if (component.has(rel.targetId)) {
                totalStrength += rel.strength
                edgeCount++
              }
            }
          }
        }

        const density = edgeCount / (component.size * (component.size - 1))
        const avgStrength = edgeCount > 0 ? totalStrength / edgeCount : 0

        // Find centroid (most connected node)
        let maxDegree = 0
        let centroid = nodeId

        for (const memberId of component) {
          const degree = (this.adjacencyMap.get(memberId)?.size || 0) + (this.reverseMap.get(memberId)?.size || 0)
          if (degree > maxDegree) {
            maxDegree = degree
            centroid = memberId
          }
        }

        clusters.push({
          centroid,
          members: Array.from(component),
          density,
          avgStrength,
        })
      }
    }

    return clusters.sort((a, b) => b.members.length - a.members.length)
  }

  /**
   * Calculate PageRank-style importance scores
   */
  calculateImportance(dampingFactor = 0.85, iterations = 20): Map<string, number> {
    const scores = new Map<string, number>()
    const nodeCount = this.adjacencyMap.size

    // Initialize scores
    for (const [nodeId] of Array.from(this.adjacencyMap)) {
      scores.set(nodeId, 1 / nodeCount)
    }

    // Iterative calculation
    for (let i = 0; i < iterations; i++) {
      const newScores = new Map<string, number>()

      for (const [nodeId] of Array.from(this.adjacencyMap)) {
        let score = (1 - dampingFactor) / nodeCount

        // Sum contributions from incoming links
        const incomingNodes = this.reverseMap.get(nodeId) || new Set()
        for (const sourceId of Array.from(incomingNodes)) {
          const sourceOutDegree = this.adjacencyMap.get(sourceId)?.size || 1
          const sourceScore = scores.get(sourceId) || 0
          score += dampingFactor * (sourceScore / sourceOutDegree)
        }

        newScores.set(nodeId, score)
      }

      // Update scores
      for (const [nodeId, score] of Array.from(newScores)) {
        scores.set(nodeId, score)
      }
    }

    return scores
  }

  /**
   * Get graph statistics
   */
  getStats(): {
    nodeCount: number
    edgeCount: number
    avgDegree: number
    maxDegree: number
    components: number
  } {
    let edgeCount = 0
    let maxDegree = 0
    let totalDegree = 0

    for (const [nodeId, targets] of Array.from(this.adjacencyMap)) {
      const degree = targets.size
      edgeCount += degree
      totalDegree += degree
      maxDegree = Math.max(maxDegree, degree)
    }

    const nodeCount = this.adjacencyMap.size
    const avgDegree = nodeCount > 0 ? totalDegree / nodeCount : 0

    return {
      nodeCount,
      edgeCount,
      avgDegree,
      maxDegree,
      components: 0, // Would need separate calculation
    }
  }
}

export const semanticGraph = new SemanticGraphEngine()
