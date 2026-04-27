/**
 * Protocol Layer - Main Export
 */

export { sgnProtocolEngine } from "./sgn-protocol"
export type { PeerId, PeerConnection, SGNMessage, NetworkStats } from "./sgn-protocol"

export { peerDiscovery } from "./peer-discovery"
export type { DiscoveredPeer, PeerCapability, DiscoveryConfig } from "./peer-discovery"

export { distributedRouting } from "./distributed-routing"
export type { RouteRequest, RouteResponse, RouteMetrics } from "./distributed-routing"

export { consensusEngine } from "./consensus"
export type { ConsensusProposal, ConsensusSignature, ConsensusConfig, ConsensusResult } from "./consensus"
