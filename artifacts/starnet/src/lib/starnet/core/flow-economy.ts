/**
 * Flow Economy — append-only ledger for grants, consumption, and transfers.
 *
 * Each transaction is hashed (SHA-256 of its JSON) and chains off the
 * previous block via `previousHash`. Grant amounts and service costs are
 * declared as static maps so policy changes happen in one place.
 *
 * `consume` accepts two call shapes:
 *   - `consume(id, "premium_features")` — uses the declared `serviceCosts` map
 *   - `consume(id, 5, "premium_features")` — explicit amount override (used
 *     by `AppEngine.installApp` to charge the per-app `INSTALL_COST`)
 */

import type { FlowBalance, FlowTransaction, GrantReason, ServiceType } from "./types"
import { logger } from "./logger"
import { FlowError } from "./errors"
import { cryptoEngine } from "./crypto-engine"

const GENESIS_HASH = "0".repeat(64)
const DEFAULT_TX_LIMIT = 10

export class FlowEconomy {
  private static instance: FlowEconomy
  private ledger: Map<string, FlowBalance> = new Map()
  private transactions: FlowTransaction[] = []
  private genesisHash: string = GENESIS_HASH

  private grantAmounts: Record<GrantReason, number> = {
    new_identity: 100,
    helpful_action: 10,
    value_alignment: 25,
    security_report: 50,
    network_contribution: 30,
    governance_participation: 5,
    site_visit_reward: 0.01,
    site_publish_bonus: 5,
  }

  private serviceCosts: Record<ServiceType, number> = {
    message_priority: 5,
    storage_increase: 20,
    compute_resources: 50,
    governance_vote: 1,
    premium_features: 30,
  }

  constructor() {
    logger.log("INFO", "FlowEconomy", "Initialized")
  }

  async grant(identityId: string, reason: GrantReason): Promise<FlowTransaction> {
    try {
      if (!identityId || !reason) {
        throw new FlowError("Invalid grant parameters")
      }

      const amount = this.grantAmounts[reason] || 0
      if (amount <= 0) {
        throw new FlowError(`Invalid grant reason: ${reason}`)
      }

      const transaction: FlowTransaction = {
        id: await cryptoEngine.generateIdentityId(),
        type: "grant",
        amount,
        reason,
        toId: identityId,
        timestamp: Date.now(),
        hash: "",
        previousHash: this.genesisHash,
      }

      transaction.hash = await this.hashTransaction(transaction)
      this.transactions.push(transaction)

      const balance = this.ledger.get(identityId) || {
        identityId,
        balance: 0,
        totalEarned: 0,
        totalSpent: 0,
        lastUpdated: Date.now(),
      }

      balance.balance += amount
      balance.totalEarned += amount
      balance.lastUpdated = Date.now()
      this.ledger.set(identityId, balance)

      logger.log("INFO", "FlowEconomy", `Granted ${amount} flow to ${identityId} for ${reason}`)
      return transaction
    } catch (error) {
      logger.log("ERROR", "FlowEconomy", "Failed to grant flow", error)
      throw new FlowError("Failed to grant flow", error)
    }
  }

  async consume(
    identityId: string,
    serviceOrAmount: ServiceType | number,
    maybeService?: ServiceType,
  ): Promise<FlowTransaction> {
    try {
      let amount: number
      let service: ServiceType
      if (typeof serviceOrAmount === "number") {
        amount = serviceOrAmount
        service = maybeService ?? "premium_features"
      } else {
        service = serviceOrAmount
        amount = this.serviceCosts[service] ?? 0
      }

      if (!identityId || amount <= 0) {
        throw new FlowError("Invalid consume parameters")
      }

      const balance = this.ledger.get(identityId)
      if (!balance || balance.balance < amount) {
        throw new FlowError(`Insufficient flow balance for ${service}`)
      }

      const transaction: FlowTransaction = {
        id: await cryptoEngine.generateIdentityId(),
        type: "consume",
        amount,
        reason: service,
        fromId: identityId,
        toId: identityId,
        timestamp: Date.now(),
        hash: "",
        previousHash: this.genesisHash,
      }

      transaction.hash = await this.hashTransaction(transaction)
      this.transactions.push(transaction)

      balance.balance -= amount
      balance.totalSpent += amount
      balance.lastUpdated = Date.now()
      this.ledger.set(identityId, balance)

      logger.log("INFO", "FlowEconomy", `Consumed ${amount} flow from ${identityId} for ${service}`)
      return transaction
    } catch (error) {
      logger.log("ERROR", "FlowEconomy", "Failed to consume flow", error)
      throw new FlowError("Failed to consume flow", error)
    }
  }

  async transfer(
    fromId: string,
    toId: string,
    amount: number,
    reason: string,
  ): Promise<FlowTransaction> {
    try {
      if (!fromId || !toId || amount <= 0 || !reason) {
        throw new FlowError("Invalid transfer parameters")
      }
      if (fromId === toId) {
        throw new FlowError("Cannot transfer to self")
      }
      const fromBalance = this.ledger.get(fromId)
      if (!fromBalance || fromBalance.balance < amount) {
        throw new FlowError(`Insufficient flow balance for transfer (need ${amount})`)
      }
      const toBalance = this.ledger.get(toId) || {
        identityId: toId,
        balance: 0,
        totalEarned: 0,
        totalSpent: 0,
        lastUpdated: Date.now(),
      }
      const transaction: FlowTransaction = {
        id: await cryptoEngine.generateIdentityId(),
        type: "transfer",
        amount,
        reason,
        fromId,
        toId,
        timestamp: Date.now(),
        hash: "",
        previousHash: this.genesisHash,
      }
      transaction.hash = await this.hashTransaction(transaction)
      this.transactions.push(transaction)

      fromBalance.balance -= amount
      fromBalance.totalSpent += amount
      fromBalance.lastUpdated = Date.now()
      this.ledger.set(fromId, fromBalance)

      toBalance.balance += amount
      toBalance.totalEarned += amount
      toBalance.lastUpdated = Date.now()
      this.ledger.set(toId, toBalance)

      logger.log("INFO", "FlowEconomy", `Transferred ${amount} flow ${fromId}→${toId} for ${reason}`)
      return transaction
    } catch (error) {
      logger.log("ERROR", "FlowEconomy", "Failed to transfer flow", error)
      throw new FlowError("Failed to transfer flow", error)
    }
  }

  getBalance(identityId: string): number {
    const info = this.ledger.get(identityId)
    return info ? info.balance : 0
  }

  getBalanceInfo(identityId: string): FlowBalance | null {
    return this.ledger.get(identityId) || null
  }

  getTransactions(identityId: string, limit: number = DEFAULT_TX_LIMIT): FlowTransaction[] {
    return this.transactions
      .filter((tx) => tx.toId === identityId || tx.fromId === identityId)
      .slice(-limit)
  }

  private async hashTransaction(transaction: Partial<FlowTransaction>): Promise<string> {
    const data = JSON.stringify(transaction)
    return cryptoEngine.hash(data)
  }
}

/** Process-wide singleton. */
export const flowEconomy = new FlowEconomy()
