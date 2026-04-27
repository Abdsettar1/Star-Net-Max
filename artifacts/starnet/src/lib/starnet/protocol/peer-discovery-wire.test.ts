/**
 * Unit tests for the peer-discovery wire-message type guard.
 * Pure data — no engine state required.
 */

import { describe, expect, it } from "vitest"
import {
  isPeerDiscoveryWireMsg,
  type PeerListEntry,
  type PeerListRequestMsg,
  type PeerListResponseMsg,
} from "./peer-discovery-wire"

const sampleEntry: PeerListEntry = {
  peerId: "peer-1",
  publicKey: "pk",
  address: "peer://peer-1",
  capabilities: ["storage", "relay"],
}

describe("isPeerDiscoveryWireMsg / type guard", () => {
  it("accepts both valid message shapes", () => {
    const req: PeerListRequestMsg = {
      type: "peer-list-request",
      requesterId: "me",
      requestId: "req-1",
    }
    const resp: PeerListResponseMsg = {
      type: "peer-list-response",
      peers: [sampleEntry],
      requestId: "req-1",
    }

    expect(isPeerDiscoveryWireMsg(req)).toBe(true)
    expect(isPeerDiscoveryWireMsg(resp)).toBe(true)
  })

  it("rejects payloads with an unknown `type` field", () => {
    expect(isPeerDiscoveryWireMsg({ type: "peer-list-foo" })).toBe(false)
    expect(isPeerDiscoveryWireMsg({ type: "PEER-LIST-REQUEST" })).toBe(false)
    // Storage/replication messages must NOT be accepted by the
    // peer-discovery guard.
    expect(isPeerDiscoveryWireMsg({ type: "storage-fetch" })).toBe(false)
    expect(isPeerDiscoveryWireMsg({ type: "message-fetch" })).toBe(false)
  })

  it("rejects non-object payloads (null, primitives, arrays)", () => {
    expect(isPeerDiscoveryWireMsg(null)).toBe(false)
    expect(isPeerDiscoveryWireMsg(undefined)).toBe(false)
    expect(isPeerDiscoveryWireMsg("peer-list-request")).toBe(false)
    expect(isPeerDiscoveryWireMsg(0)).toBe(false)
    expect(isPeerDiscoveryWireMsg([])).toBe(false)
  })

  it("rejects objects with no `type` field at all", () => {
    expect(isPeerDiscoveryWireMsg({})).toBe(false)
    expect(isPeerDiscoveryWireMsg({ requesterId: "me" })).toBe(false)
  })

  it("narrows the discriminated union for the TS compiler", () => {
    const payload: unknown = {
      type: "peer-list-response",
      peers: [sampleEntry],
      requestId: "req-1",
    }
    if (isPeerDiscoveryWireMsg(payload)) {
      if (payload.type === "peer-list-response") {
        expect(payload.peers).toHaveLength(1)
        expect(payload.peers[0].peerId).toBe("peer-1")
        expect(payload.requestId).toBe("req-1")
      }
    } else {
      throw new Error("type guard should have accepted the response message")
    }
  })
})
