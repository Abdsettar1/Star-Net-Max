/**
 * ═══════════════════════════════════════════════════════════════
 * Message Replication Engine
 * ═══════════════════════════════════════════════════════════════
 *
 * Replicates encrypted messages across the SGN peer mesh for
 * survivability, with TTL-based expiry and a gossip fill-in for
 * peers that come online late.
 *
 *   - In-memory map  — fast hot path (`getMessage`, `getStats`)
 *   - Distributed storage — durable per-peer persistence with TTL
 *   - SGN messaging  — replicate / fetch / delete / gossip wire ops
 *
 * Implementation is split for readability:
 *   - `message-replication-types.ts` — types, message contracts, tunables
 *   - `message-replication.ts`       — this file — engine + singleton
 */

import {
  RequestCorrelator,
  RequestTimeoutError,
  cryptoEngine,
  logger,
} from "../core"
import { distributedStorage } from "../storage/distributed-storage"

import { peerDiscovery } from "./peer-discovery"
import { sgnProtocolEngine } from "./sgn-protocol"

import {
  FETCH_TIMEOUT_MS,
  GOSSIP_FANOUT,
  GOSSIP_INTERVAL_MS,
  MAX_GOSSIP_MESSAGES,
  MAX_MESSAGE_AGE_MS,
  MIN_REPLICAS,
  REPLICATION_TIMEOUT_MS,
  TARGET_REPLICAS,
  TTL_CHECK_INTERVAL_MS,
  isReplicationWireMsg,
  type MessageGossip,
  type ReplicatedMessage,
  type ReplicationAck,
  type ReplicationRequest,
  type ReplicationStats,
  type ReplicationStatus,
} from "./message-replication-types"

// Re-export the type surface so existing imports
// `from "@/lib/starnet/protocol/message-replication"` keep working.
export type {
  MessageGossip,
  ReplicatedMessage,
  ReplicationAck,
  ReplicationRequest,
  ReplicationStats,
  ReplicationStatus,
} from "./message-replication-types"

class MessageReplicationEngine {
  private messages = new Map<string, ReplicatedMessage>()
  private replicationQueue: ReplicatedMessage[] = []
  private gossipInterval: ReturnType<typeof setInterval> | null = null
  private ttlCheckInterval: ReturnType<typeof setInterval> | null = null
  private pendingReplications = new Map<string, number>()

  /**
   * Tracks in-flight `message-fetch` requests so the matching
   * `message-fetch-response` can resolve the awaiting `getMessage`
   * call. Each entry is keyed by a fresh `requestId` and carries the
   * originally-requested `messageId` for response validation.
   */
  private fetchCorrelator = new RequestCorrelator<ReplicatedMessage>()
  private fetchMessageIdByRequestId = new Map<string, string>()

  // ============================================
  // LIFECYCLE
  // ============================================

  async initialize(): Promise<void> {
    logger.log("INFO", "MessageReplication", "Initializing...")

    await this.loadMessages()
    this.setupMessageHandlers()
    this.startGossip()
    this.startTTLCheck()

    logger.log("INFO", "MessageReplication", "Initialized")
  }

  shutdown(): void {
    if (this.gossipInterval) clearInterval(this.gossipInterval)
    if (this.ttlCheckInterval) clearInterval(this.ttlCheckInterval)
    this.gossipInterval = null
    this.ttlCheckInterval = null
    // Unblock any awaiting `getMessage` callers instead of leaving
    // them dangling on the timeout when the engine is torn down.
    this.fetchCorrelator.rejectAll("MessageReplicationEngine shutdown")
    this.fetchMessageIdByRequestId.clear()
    logger.log("INFO", "MessageReplication", "Shutdown complete")
  }

  // ============================================
  // PUBLIC CRUD
  // ============================================

  /** Persist a message and replicate it to up to `TARGET_REPLICAS` peers. */
  async replicateMessage(
    content: unknown,
    senderId: string,
    receiverId: string,
    ttl: number = MAX_MESSAGE_AGE_MS,
  ): Promise<ReplicatedMessage> {
    const timestamp = Date.now()
    const messageId = await cryptoEngine.hash(
      JSON.stringify({ content, senderId, receiverId, timestamp }),
    )

    const message: ReplicatedMessage = {
      id: messageId,
      content,
      senderId,
      receiverId,
      timestamp,
      ttl,
      expiresAt: timestamp + ttl,
      replicaCount: 0,
      replicas: [],
      hash: await cryptoEngine.hash(JSON.stringify(content)),
      signature: "",
    }

    this.messages.set(messageId, message)
    await this.saveMessage(message)
    this.replicationQueue.push(message)
    await this.performReplication(message)

    logger.log(
      "INFO",
      "MessageReplication",
      "Replicated message:",
      messageId.substring(0, 16),
    )
    return message
  }

  /**
   * Read a message by id. Cache fall-through: memory → distributed
   * storage → peers. Returns `undefined` for missing/expired messages.
   */
  async getMessage(messageId: string): Promise<ReplicatedMessage | undefined> {
    let message = this.messages.get(messageId)

    if (!message) {
      const stored = (await distributedStorage.getItem(`msg:${messageId}`)) as
        | ReplicatedMessage
        | null
        | undefined
      message = stored || undefined
      if (message) this.messages.set(messageId, message)
    }

    if (message && this.hasExpired(message)) {
      await this.deleteMessage(messageId)
      return undefined
    }

    if (!message) {
      message = await this.requestFromPeers(messageId)
    }

    return message
  }

  /**
   * Delete a message and notify every known replica peer.
   *
   * NOTE: the previous implementation looked up the message via
   * `this.messages.get(...)` *after* deleting it, which always
   * returned `undefined` and so never broadcast the deletion. We now
   * snapshot `replicas` before the local delete.
   */
  async deleteMessage(messageId: string): Promise<void> {
    const snapshot = this.messages.get(messageId)
    const replicas = snapshot?.replicas ?? []

    this.messages.delete(messageId)
    await distributedStorage.removeItem(`msg:${messageId}`)

    for (const peerId of replicas) {
      try {
        await sgnProtocolEngine.sendMessage(peerId, "data", {
          type: "message-delete",
          messageId,
          timestamp: Date.now(),
        })
      } catch {
        logger.log(
          "WARN",
          "MessageReplication",
          "Failed to notify peer of deletion:",
          peerId.substring(0, 16),
        )
      }
    }

    logger.log(
      "INFO",
      "MessageReplication",
      "Deleted message:",
      messageId.substring(0, 16),
    )
  }

  // ============================================
  // INSPECTORS
  // ============================================

  getReplicationStatus(messageId: string): ReplicationStatus | null {
    const message = this.messages.get(messageId)
    if (!message) return null

    return {
      messageId,
      replicaCount: message.replicaCount,
      targetReplicas: TARGET_REPLICAS,
      isFullyReplicated: message.replicaCount >= TARGET_REPLICAS,
      expiresIn: Math.max(0, message.expiresAt - Date.now()),
    }
  }

  getStats(): ReplicationStats {
    const messages = Array.from(this.messages.values())
    const replicatedMessages = messages.filter(
      (m) => m.replicaCount >= MIN_REPLICAS,
    ).length

    const averageReplicaCount =
      messages.length > 0
        ? messages.reduce((sum, m) => sum + m.replicaCount, 0) / messages.length
        : 0

    return {
      totalMessages: messages.length,
      replicatedMessages,
      pendingReplications: this.pendingReplications.size,
      averageReplicaCount: Math.round(averageReplicaCount * 10) / 10,
    }
  }

  // ============================================
  // REPLICATION (private)
  // ============================================

  private async performReplication(message: ReplicatedMessage): Promise<void> {
    const storagePeers = peerDiscovery.findPeersWithCapability("storage")

    if (storagePeers.length === 0) {
      logger.log("WARN", "MessageReplication", "No storage peers available")
      return
    }

    // Select peers that don't already have the message.
    const targetPeers = storagePeers
      .filter((peer) => !message.replicas.includes(peer.id))
      .slice(0, TARGET_REPLICAS - message.replicaCount)

    const replicationPromises = targetPeers.map(async (peer) => {
      try {
        const request: ReplicationRequest = {
          messageId: message.id,
          message,
          requesterId: sgnProtocolEngine.getPeerId()?.id || "",
          priority: "normal",
        }

        const result = await sgnProtocolEngine.sendMessage(peer.id, "data", {
          type: "message-replicate",
          request,
        })

        if (result.status === "sent") {
          message.replicas.push(peer.id)
          message.replicaCount++
          await this.saveMessage(message)

          logger.log(
            "INFO",
            "MessageReplication",
            "Replicated to peer:",
            peer.id.substring(0, 16),
          )
          return true
        }
        return false
      } catch {
        logger.log(
          "WARN",
          "MessageReplication",
          "Failed to replicate to peer:",
          peer.id.substring(0, 16),
        )
        return false
      }
    })

    await Promise.allSettled(replicationPromises)

    if (message.replicaCount < MIN_REPLICAS) {
      this.pendingReplications.set(message.id, Date.now())
    } else {
      this.pendingReplications.delete(message.id)
    }
  }

  /**
   * Fan a `message-fetch` out to every known storage peer in
   * parallel under one shared `requestId`, then await the first
   * matching `message-fetch-response` via {@link fetchCorrelator}.
   *
   * Resolution rules:
   *   - First valid response (id matches the originally-requested
   *     `messageId`) wins; later duplicates from other peers are
   *     silently dropped by the correlator.
   *   - Returns `undefined` if no peer answers within
   *     {@link FETCH_TIMEOUT_MS} or the response id mismatches.
   */
  private async requestFromPeers(
    messageId: string,
  ): Promise<ReplicatedMessage | undefined> {
    const storagePeers = peerDiscovery.findPeersWithCapability("storage")
    if (storagePeers.length === 0) return undefined

    const requestId = this.fetchCorrelator.generateId()
    this.fetchMessageIdByRequestId.set(requestId, messageId)
    const awaitResponse = this.fetchCorrelator.await(
      requestId,
      FETCH_TIMEOUT_MS,
    )

    await Promise.allSettled(
      storagePeers.map(async (peer) => {
        try {
          await sgnProtocolEngine.sendMessage(peer.id, "data", {
            type: "message-fetch",
            messageId,
            requestId,
          })
        } catch {
          logger.log(
            "WARN",
            "MessageReplication",
            "Failed to request from peer:",
            peer.id.substring(0, 16),
          )
        }
      }),
    )

    try {
      const message = await awaitResponse
      // Validate the responder echoed the message id we asked for.
      if (message.id !== messageId) {
        logger.log(
          "WARN",
          "MessageReplication",
          "Peer returned mismatched message id:",
          [message.id, "expected:", messageId],
        )
        return undefined
      }
      return message
    } catch (err) {
      if (err instanceof RequestTimeoutError) {
        logger.log(
          "INFO",
          "MessageReplication",
          "Fetch timed out for message:",
          messageId.substring(0, 16),
        )
      }
      return undefined
    } finally {
      this.fetchMessageIdByRequestId.delete(requestId)
    }
  }

  // ============================================
  // WIRE HANDLERS (private)
  // ============================================

  /**
   * Wire the SGN `data` channel to handle the six replication
   * message variants. All payloads are validated through
   * {@link isReplicationWireMsg} — anything else is silently
   * ignored, never coerced.
   */
  private setupMessageHandlers(): void {
    sgnProtocolEngine.onMessage("data", async (message) => {
      const payload = message.payload
      if (!isReplicationWireMsg(payload)) return

      switch (payload.type) {
        case "message-replicate":
          await this.handleReplicationRequest(payload.request, message.senderId)
          return
        case "message-fetch":
          await this.handleFetchRequest(
            payload.messageId,
            payload.requestId,
            message.senderId,
          )
          return
        case "message-fetch-response":
          await this.handleFetchResponse(payload.message, payload.requestId)
          return
        case "message-delete":
          await this.deleteMessage(payload.messageId)
          return
        case "message-gossip":
          await this.handleGossip(payload)
          return
        case "replication-ack":
          // Acks are observational for now — replica counts are advanced
          // optimistically when the originating `sendMessage` resolves.
          return
      }
    })
  }

  private async handleReplicationRequest(
    request: ReplicationRequest,
    fromPeer: string,
  ): Promise<void> {
    const { message } = request

    if (this.messages.has(message.id)) {
      logger.log(
        "INFO",
        "MessageReplication",
        "Already have message:",
        message.id.substring(0, 16),
      )
      return
    }

    if (this.hasExpired(message)) {
      logger.log("INFO", "MessageReplication", "Message expired, not storing")
      return
    }

    this.messages.set(message.id, message)
    await this.saveMessage(message)

    const ack: ReplicationAck = {
      messageId: message.id,
      peerId: sgnProtocolEngine.getPeerId()?.id || "",
      timestamp: Date.now(),
      success: true,
    }

    await sgnProtocolEngine.sendMessage(fromPeer, "data", {
      type: "replication-ack",
      ack,
    })

    logger.log(
      "INFO",
      "MessageReplication",
      "Stored replica:",
      message.id.substring(0, 16),
    )
  }

  private async handleFetchRequest(
    messageId: string,
    requestId: string,
    fromPeer: string,
  ): Promise<void> {
    const message = this.messages.get(messageId)
    if (message && !this.hasExpired(message)) {
      // Echo the originator's requestId verbatim so the requesting
      // side's correlator can match the response.
      await sgnProtocolEngine.sendMessage(fromPeer, "data", {
        type: "message-fetch-response",
        message,
        requestId,
      })
      logger.log(
        "INFO",
        "MessageReplication",
        "Sent message to peer:",
        fromPeer.substring(0, 16),
      )
    }
  }

  private async handleFetchResponse(
    message: ReplicatedMessage,
    requestId: string,
  ): Promise<void> {
    // Cache locally — even unsolicited responses are a valid hint
    // that the peer is willing to share this message.
    if (!this.messages.has(message.id) && !this.hasExpired(message)) {
      this.messages.set(message.id, message)
      await this.saveMessage(message)
      logger.log(
        "INFO",
        "MessageReplication",
        "Received message from peer:",
        message.id.substring(0, 16),
      )
    }

    // Resolve the awaiting `getMessage` if the requestId matches a
    // pending correlator entry. Returns false (silently) for late
    // duplicates after another peer already won.
    this.fetchCorrelator.resolve(requestId, message)
  }

  private async handleGossip(gossip: MessageGossip): Promise<void> {
    const missingIds = gossip.messageIds.filter((id) => !this.messages.has(id))
    if (missingIds.length === 0) return

    logger.log("INFO", "MessageReplication", "Missing", [
      missingIds.length,
      "messages, requesting...",
    ])
    for (const messageId of missingIds) {
      await this.requestFromPeers(messageId)
    }
  }

  // ============================================
  // BACKGROUND TASKS (private)
  // ============================================

  private startGossip(): void {
    this.gossipInterval = setInterval(async () => {
      const messageIds = Array.from(this.messages.keys()).slice(
        -MAX_GOSSIP_MESSAGES,
      )
      if (messageIds.length === 0) return

      const gossip: MessageGossip = {
        messageIds,
        fromPeer: sgnProtocolEngine.getPeerId()?.id || "",
        timestamp: Date.now(),
      }

      const peers = peerDiscovery.getPeers().slice(0, GOSSIP_FANOUT)
      for (const peer of peers) {
        try {
          await sgnProtocolEngine.sendMessage(peer.id, "data", {
            type: "message-gossip",
            ...gossip,
          })
        } catch {
          // Best-effort; ignore gossip send failures.
        }
      }
    }, GOSSIP_INTERVAL_MS)
  }

  private startTTLCheck(): void {
    this.ttlCheckInterval = setInterval(async () => {
      const now = Date.now()
      const expiredMessages: string[] = []

      for (const [messageId, message] of this.messages) {
        if (this.hasExpired(message)) expiredMessages.push(messageId)
      }

      for (const messageId of expiredMessages) {
        await this.deleteMessage(messageId)
        logger.log(
          "INFO",
          "MessageReplication",
          "Expired message:",
          messageId.substring(0, 16),
        )
      }

      // Retry pending replications that have been stuck past the timeout.
      for (const [messageId, timestamp] of this.pendingReplications) {
        if (now - timestamp > REPLICATION_TIMEOUT_MS) {
          const message = this.messages.get(messageId)
          if (message) await this.performReplication(message)
        }
      }
    }, TTL_CHECK_INTERVAL_MS)
  }

  // ============================================
  // PERSISTENCE HELPERS (private)
  // ============================================

  private hasExpired(message: ReplicatedMessage): boolean {
    return Date.now() > message.expiresAt
  }

  private async saveMessage(message: ReplicatedMessage): Promise<void> {
    const ttl = message.expiresAt - Date.now()
    if (ttl > 0) {
      await distributedStorage.setItem(`msg:${message.id}`, message, {
        ttl,
        replicate: false, // Replication is handled here, not by the storage layer.
      })
    }
  }

  private async loadMessages(): Promise<void> {
    // Messages are loaded on-demand from distributed storage in `getMessage`.
    logger.log("INFO", "MessageReplication", "Ready to load messages on demand")
  }
}

/** Process-wide singleton. */
export const messageReplicationEngine = new MessageReplicationEngine()
