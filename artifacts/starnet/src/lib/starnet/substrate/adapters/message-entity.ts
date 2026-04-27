/**
 * Message Entity Adapter
 * Adapts messaging system to work with Substrate Entity model
 */

import { type Entity, EntityBuilder, type Capability } from "../entity"
import type { Message } from "../../messaging"

const MESSAGE_TTL = 30 * 24 * 60 * 60 * 1000 // 30 days
const GROUP_MESSAGE_TTL = 90 * 24 * 60 * 60 * 1000 // 90 days

export class MessageEntityAdapter {
  /**
   * Convert Message to Entity
   */
  static async toEntity(message: Message, creatorId: string): Promise<Entity> {
    const builder = new EntityBuilder("message")
      .withData({
        chatId: message.chatId,
        senderId: message.senderId,
        receiverId: message.receiverId,
        content: message.content,
        contentType: message.contentType,
        metadata: message.metadata,
      })
      .withTTL(MESSAGE_TTL)
      .withTemporalRules({
        renewalPolicy: "impossible", // Messages cannot be renewed once created
        decayThreshold: 0.95, // Start decay at 95% of lifetime
        decayFunction: "exponential",
        canRenew: false,
        maxRenewals: 0,
        renewalCost: 0,
      })
      .withTags("message", message.contentType, message.chatId)

    // Add read capability (temporary)
    const readCapability: Capability = {
      id: `read_${message.id}`,
      type: "message.read",
      grantedAt: Date.now(),
      expiresAt: Date.now() + MESSAGE_TTL,
      context: [message.receiverId],
      strength: 1.0,
      canDelegate: false,
      decayRate: 0.001,
    }

    builder.withCapability(readCapability)

    // If reply, add relationship
    if (message.replyTo) {
      builder.withRelationship({
        targetId: message.replyTo,
        type: "reference",
        strength: 1.0,
        createdAt: Date.now(),
      })
    }

    return builder.build(creatorId)
  }

  /**
   * Convert Entity back to Message
   */
  static fromEntity(entity: Entity): Message {
    // The opaque `entity.data` was written by {@link toEntity} above —
    // re-narrow it to the exact shape we serialised so consumers get
    // proper type safety without a blanket `any` escape hatch.
    const data = entity.data as unknown as {
      chatId: Message["chatId"]
      senderId: Message["senderId"]
      receiverId: Message["receiverId"]
      content: Message["content"]
      contentType: Message["contentType"]
      metadata: Message["metadata"]
    }

    return {
      id: entity.id,
      chatId: data.chatId,
      senderId: data.senderId,
      receiverId: data.receiverId,
      content: data.content,
      contentType: data.contentType,
      timestamp: entity.lifecycle.createdAt,
      status: this.mapLifecycleToStatus(entity.lifecycle.state),
      isEncrypted: true,
      metadata: data.metadata,
      replyTo: entity.metadata.relationships.find((r) => r.type === "reference")?.targetId,
    }
  }

  private static mapLifecycleToStatus(state: string): Message["status"] {
    switch (state) {
      case "birth":
        return "sending"
      case "active":
        return "sent"
      case "aging":
        return "delivered"
      case "decaying":
        return "read"
      default:
        return "failed"
    }
  }
}
