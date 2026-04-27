/**
 * Shared type contracts for the StarNet core layer.
 *
 * Pure data shapes — no runtime code lives here.
 */

// ============================================
// CRYPTO TYPES
// ============================================

export interface KeyPair {
  publicKey: CryptoKey
  privateKey: CryptoKey
  publicKeyRaw: ArrayBuffer
  privateKeyRaw: ArrayBuffer
}

export interface SealedData {
  iv: Uint8Array
  ciphertext: ArrayBuffer
}

export interface SignedMessage {
  message: string
  signature: ArrayBuffer
  publicKey: ArrayBuffer
}

// ============================================
// IDENTITY TYPES
// ============================================

export interface LiquidIdentityData {
  id: string
  publicKey: string
  encryptionPublicKey: string
  flowBalance: number
  reputation: number
  createdAt: number
  displayName?: string
  avatar?: string
  subIdentities: SubIdentity[]
  valueSignature: string
}

export interface SubIdentity {
  id: string
  alias: string
  context: string
  createdAt: number
  linkedToMain: boolean
}

export interface IdentityProof {
  identityId: string
  challenge: string
  signature: string
  timestamp: number
}

// ============================================
// FLOW ECONOMY TYPES
// ============================================

export interface FlowTransaction {
  id: string
  type: "grant" | "consume" | "transfer"
  amount: number
  reason: string
  fromId?: string
  toId: string
  timestamp: number
  hash: string
  previousHash: string
  signature?: string
}

export interface FlowBalance {
  identityId: string
  balance: number
  totalEarned: number
  totalSpent: number
  lastUpdated: number
}

export type GrantReason =
  | "new_identity"
  | "helpful_action"
  | "value_alignment"
  | "security_report"
  | "network_contribution"
  | "governance_participation"
  | "site_visit_reward"
  | "site_publish_bonus"

export type ServiceType =
  | "message_priority"
  | "storage_increase"
  | "compute_resources"
  | "governance_vote"
  | "premium_features"
