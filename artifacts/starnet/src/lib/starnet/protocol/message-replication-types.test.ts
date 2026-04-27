/**
 * Unit tests for the message-replication wire-message type guard.
 * Pure data — no engine state required.
 */

import { describe, expect, it } from "vitest"
import {
  isReplicationWireMsg,
  type DeleteWireMsg,
  type FetchResponseWireMsg,
  type FetchWireMsg,
  type GossipWireMsg,
  type ReplicateWireMsg,
  type ReplicatedMessage,
  type ReplicationAckWireMsg,
} from "./message-replication-types"

const sampleMessage: ReplicatedMessage = {
  id: "m",
  content: { hello: "world" },
  senderId: "s",
  receiverId: "r",
  timestamp: 0,
  ttl: 1_000,
  expiresAt: 1_000,
  replicaCount: 0,
  replicas: [],
  hash: "h",
  signature: "",
}

describe("isReplicationWireMsg / type guard", () => {
  it("accepts each of the six valid message shapes", () => {
    const replicate: ReplicateWireMsg = {
      type: "message-replicate",
      request: {
        messageId: "m",
        message: sampleMessage,
        requesterId: "r",
        priority: "normal",
      },
    }
    const ack: ReplicationAckWireMsg = {
      type: "replication-ack",
      ack: { messageId: "m", peerId: "p", timestamp: 0, success: true },
    }
    const fetchMsg: FetchWireMsg = {
      type: "message-fetch",
      messageId: "m",
      requestId: "req-1",
    }
    const fetchResp: FetchResponseWireMsg = {
      type: "message-fetch-response",
      message: sampleMessage,
      requestId: "req-1",
    }
    const del: DeleteWireMsg = {
      type: "message-delete",
      messageId: "m",
      timestamp: 0,
    }
    const gossip: GossipWireMsg = {
      type: "message-gossip",
      messageIds: ["a", "b"],
      fromPeer: "p",
      timestamp: 0,
    }

    expect(isReplicationWireMsg(replicate)).toBe(true)
    expect(isReplicationWireMsg(ack)).toBe(true)
    expect(isReplicationWireMsg(fetchMsg)).toBe(true)
    expect(isReplicationWireMsg(fetchResp)).toBe(true)
    expect(isReplicationWireMsg(del)).toBe(true)
    expect(isReplicationWireMsg(gossip)).toBe(true)
  })

  it("rejects payloads with an unknown `type` field", () => {
    expect(isReplicationWireMsg({ type: "anything-else" })).toBe(false)
    expect(isReplicationWireMsg({ type: "MESSAGE-REPLICATE" })).toBe(false) // case-sensitive
    // Storage messages must NOT be accepted by the replication guard.
    expect(isReplicationWireMsg({ type: "storage-replicate" })).toBe(false)
  })

  it("rejects non-object payloads (null, primitives, arrays)", () => {
    expect(isReplicationWireMsg(null)).toBe(false)
    expect(isReplicationWireMsg(undefined)).toBe(false)
    expect(isReplicationWireMsg("message-fetch")).toBe(false)
    expect(isReplicationWireMsg(42)).toBe(false)
    expect(isReplicationWireMsg([])).toBe(false)
  })

  it("rejects objects with no `type` field at all", () => {
    expect(isReplicationWireMsg({})).toBe(false)
    expect(isReplicationWireMsg({ messageId: "m" })).toBe(false)
  })

  it("narrows the discriminated union for the TS compiler", () => {
    const payload: unknown = { type: "message-fetch", messageId: "m" }
    if (isReplicationWireMsg(payload)) {
      // After the guard, `payload` is `ReplicationWireMsg`. Switch on the
      // discriminator to access narrowed fields.
      if (payload.type === "message-fetch") {
        expect(payload.messageId).toBe("m")
      }
    } else {
      throw new Error("type guard should have accepted the fetch message")
    }
  })
})
