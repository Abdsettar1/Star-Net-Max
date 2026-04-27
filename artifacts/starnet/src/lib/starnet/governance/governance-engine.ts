/**
 * Governance Engine — proposal + voting subsystem for StarNet.
 *
 * Decentralized governance for protocol changes, treasury allocations,
 * and community policies. Each vote costs Flow (governance_vote service)
 * and is recorded with the voter's identity to prevent double-voting.
 *
 * Data model
 * ──────────
 *   Proposal       → a question with multiple options + lifecycle state
 *   Vote           → one identity → one option per proposal
 *
 * Voting power is currently 1-identity-1-vote. Quadratic voting and
 * reputation-weighted voting are intentionally future work; the data
 * model carries the necessary fields so the migration is non-breaking.
 */

import { cryptoEngine, flowEconomy, logger } from "../core"
import { distributedStorage } from "../storage/distributed-storage"

const STORAGE_KEY_PROPOSALS = "starnet_governance_proposals"
const STORAGE_KEY_VOTES = "starnet_governance_votes"
const PROPOSALS_TTL_MS = 365 * 24 * 60 * 60 * 1000

export type ProposalStatus = "active" | "passed" | "rejected" | "expired"
export type ProposalCategory =
  | "protocol"
  | "treasury"
  | "policy"
  | "feature"
  | "community"

export interface ProposalOption {
  id: string
  label: string
  description?: string
}

export interface Proposal {
  id: string
  title: string
  description: string
  category: ProposalCategory
  options: ProposalOption[]
  authorId: string
  authorName?: string
  createdAt: number
  endsAt: number
  status: ProposalStatus
  /** Vote count per option id, kept in sync with the votes map. */
  tally: Record<string, number>
  totalVotes: number
}

export interface Vote {
  id: string
  proposalId: string
  voterId: string
  optionId: string
  timestamp: number
  flowCost: number
}

export type GovernanceEventListener = (data: unknown) => void

const DAY_MS = 24 * 60 * 60 * 1000

export class GovernanceEngine {
  private static instance: GovernanceEngine
  private proposals = new Map<string, Proposal>()
  /** Keyed by proposalId → array of votes for that proposal. */
  private votes = new Map<string, Vote[]>()
  private listeners = new Map<string, GovernanceEventListener[]>()
  private initialized = false

  static getInstance(): GovernanceEngine {
    if (!GovernanceEngine.instance) {
      GovernanceEngine.instance = new GovernanceEngine()
    }
    return GovernanceEngine.instance
  }

  async initialize(): Promise<void> {
    if (this.initialized) return
    this.initialized = true
    await this.loadFromStorage()
    if (this.proposals.size === 0) {
      this.seedSampleProposals()
      await this.saveToStorage()
    }
    this.expireStaleProposals()
  }

  // ============================================
  // PERSISTENCE
  // ============================================

  private async loadFromStorage(): Promise<void> {
    if (typeof window === "undefined") return
    try {
      const [storedProposals, storedVotes] = await Promise.all([
        distributedStorage.getItem(STORAGE_KEY_PROPOSALS),
        distributedStorage.getItem(STORAGE_KEY_VOTES),
      ])
      if (Array.isArray(storedProposals)) {
        this.proposals = new Map(storedProposals as Array<[string, Proposal]>)
      }
      if (storedVotes && typeof storedVotes === "object") {
        this.votes = new Map(
          Object.entries(storedVotes as Record<string, Vote[]>),
        )
      }
    } catch (err) {
      logger.log("WARN", "GovernanceEngine", "Failed to load state", err)
    }
  }

  private async saveToStorage(): Promise<void> {
    if (typeof window === "undefined") return
    const votesObj: Record<string, Vote[]> = {}
    this.votes.forEach((arr, pid) => (votesObj[pid] = arr))
    await distributedStorage.setItem(STORAGE_KEY_PROPOSALS, [...this.proposals], {
      replicate: true,
      ttl: PROPOSALS_TTL_MS,
    })
    await distributedStorage.setItem(STORAGE_KEY_VOTES, votesObj, {
      replicate: true,
      ttl: PROPOSALS_TTL_MS,
    })
  }

  private seedSampleProposals(): void {
    const now = Date.now()
    const samples: Proposal[] = [
      {
        id: `prop_${now}_1`,
        title: "زيادة منحة الهوية الجديدة إلى 200 Flow",
        description:
          "اقتراح لزيادة المنحة الترحيبية للمستخدمين الجدد من 100 إلى 200 Flow لتسهيل بدء الاستخدام واكتشاف التطبيقات المدفوعة.",
        category: "treasury",
        options: [
          { id: "yes", label: "موافق", description: "نعم، زيادة إلى 200 Flow" },
          { id: "no", label: "غير موافق", description: "الإبقاء على 100 Flow" },
        ],
        authorId: "starnet-team",
        authorName: "فريق StarNet",
        createdAt: now - 2 * DAY_MS,
        endsAt: now + 5 * DAY_MS,
        status: "active",
        tally: { yes: 0, no: 0 },
        totalVotes: 0,
      },
      {
        id: `prop_${now}_2`,
        title: "إضافة خيار التحقق المجتمعي للمواقع",
        description:
          "السماح للمستخدمين بتقييم المواقع المنشورة عبر StarNet ووسم المواقع الموثوقة بشارة 'تحقق مجتمعي'.",
        category: "feature",
        options: [
          { id: "yes", label: "نعم، نضيف الميزة" },
          { id: "no", label: "لا، نؤجلها" },
          { id: "abstain", label: "ممتنع" },
        ],
        authorId: "starnet-team",
        authorName: "فريق StarNet",
        createdAt: now - DAY_MS,
        endsAt: now + 6 * DAY_MS,
        status: "active",
        tally: { yes: 0, no: 0, abstain: 0 },
        totalVotes: 0,
      },
      {
        id: `prop_${now}_3`,
        title: "تشديد بروتوكول القيم على المحتوى المكرّر",
        description:
          "إضافة كاشف تكرار آلي إلى SVP لمنع منشورات السبام التي تكرر النص نفسه عبر عدة هويات.",
        category: "policy",
        options: [
          { id: "yes", label: "موافق" },
          { id: "no", label: "غير موافق" },
        ],
        authorId: "starnet-team",
        authorName: "فريق StarNet",
        createdAt: now - 3 * DAY_MS,
        endsAt: now + 4 * DAY_MS,
        status: "active",
        tally: { yes: 0, no: 0 },
        totalVotes: 0,
      },
    ]
    samples.forEach((p) => this.proposals.set(p.id, p))
  }

  // ============================================
  // QUERIES
  // ============================================

  getProposals(): Proposal[] {
    this.expireStaleProposals()
    return Array.from(this.proposals.values()).sort(
      (a, b) => b.createdAt - a.createdAt,
    )
  }

  getActiveProposals(): Proposal[] {
    return this.getProposals().filter((p) => p.status === "active")
  }

  getProposal(id: string): Proposal | undefined {
    return this.proposals.get(id)
  }

  getVotesForProposal(proposalId: string): Vote[] {
    return this.votes.get(proposalId) || []
  }

  getUserVote(proposalId: string, userId: string): Vote | undefined {
    return this.getVotesForProposal(proposalId).find(
      (v) => v.voterId === userId,
    )
  }

  // ============================================
  // MUTATIONS
  // ============================================

  async createProposal(input: {
    title: string
    description: string
    category: ProposalCategory
    options: Array<{ label: string; description?: string }>
    authorId: string
    authorName?: string
    durationDays?: number
  }): Promise<Proposal> {
    const title = input.title.trim()
    const description = input.description.trim()
    if (!title || !description) throw new Error("العنوان والوصف مطلوبان")
    if (input.options.length < 2) throw new Error("يجب توفير خيارين على الأقل")

    const id = await cryptoEngine.generateIdentityId()
    const options: ProposalOption[] = input.options.map((opt, i) => ({
      id: `opt_${i}_${opt.label.replace(/\s+/g, "_")}`.toLowerCase(),
      label: opt.label,
      description: opt.description,
    }))
    const tally: Record<string, number> = {}
    options.forEach((o) => (tally[o.id] = 0))

    const now = Date.now()
    const proposal: Proposal = {
      id,
      title,
      description,
      category: input.category,
      options,
      authorId: input.authorId,
      authorName: input.authorName,
      createdAt: now,
      endsAt: now + (input.durationDays ?? 7) * DAY_MS,
      status: "active",
      tally,
      totalVotes: 0,
    }
    this.proposals.set(id, proposal)
    await this.saveToStorage()
    this.emit("proposalCreated", proposal)
    return proposal
  }

  /**
   * Cast or change a vote. Costs `governance_vote` Flow per vote (1 by
   * default). Throws if the proposal is closed, the option is unknown,
   * or the user has insufficient Flow.
   */
  async castVote(
    proposalId: string,
    voterId: string,
    optionId: string,
  ): Promise<Vote> {
    const proposal = this.proposals.get(proposalId)
    if (!proposal) throw new Error("الاقتراح غير موجود")
    if (proposal.status !== "active" || proposal.endsAt < Date.now()) {
      throw new Error("هذا الاقتراح مغلق")
    }
    if (!proposal.options.some((o) => o.id === optionId)) {
      throw new Error("خيار غير صالح")
    }

    const existing = this.getUserVote(proposalId, voterId)
    if (existing && existing.optionId === optionId) {
      throw new Error("لقد صوّتت بهذا الخيار مسبقاً")
    }

    let flowCost = 0
    if (!existing) {
      const tx = await flowEconomy.consume(voterId, "governance_vote")
      flowCost = tx.amount
    }

    const id = await cryptoEngine.generateIdentityId()
    const now = Date.now()
    const vote: Vote = {
      id,
      proposalId,
      voterId,
      optionId,
      timestamp: now,
      flowCost,
    }

    const list = this.votes.get(proposalId) || []
    if (existing) {
      const idx = list.findIndex((v) => v.id === existing.id)
      if (idx >= 0) list.splice(idx, 1)
      proposal.tally[existing.optionId] = Math.max(
        0,
        (proposal.tally[existing.optionId] || 0) - 1,
      )
      proposal.totalVotes = Math.max(0, proposal.totalVotes - 1)
    }
    list.push(vote)
    this.votes.set(proposalId, list)
    proposal.tally[optionId] = (proposal.tally[optionId] || 0) + 1
    proposal.totalVotes += 1
    this.proposals.set(proposalId, proposal)
    await this.saveToStorage()
    this.emit("voteCast", { vote, proposal })
    return vote
  }

  // ============================================
  // INTERNAL
  // ============================================

  private expireStaleProposals(): void {
    const now = Date.now()
    let mutated = false
    this.proposals.forEach((p) => {
      if (p.status === "active" && p.endsAt < now) {
        const winner = Object.entries(p.tally).sort((a, b) => b[1] - a[1])[0]
        const yesId = p.options.find((o) =>
          ["yes", "موافق"].some((y) => o.id.includes(y) || o.label.includes(y)),
        )?.id
        if (winner && yesId && winner[0] === yesId) {
          p.status = "passed"
        } else if (p.totalVotes === 0) {
          p.status = "expired"
        } else {
          p.status = winner && winner[1] > 0 ? "rejected" : "expired"
        }
        mutated = true
      }
    })
    if (mutated) {
      void this.saveToStorage()
    }
  }

  // ============================================
  // EVENT BUS
  // ============================================

  on(event: string, callback: GovernanceEventListener): void {
    const list = this.listeners.get(event) || []
    list.push(callback)
    this.listeners.set(event, list)
  }

  off(event: string, callback: GovernanceEventListener): void {
    const list = this.listeners.get(event) || []
    const idx = list.indexOf(callback)
    if (idx >= 0) {
      list.splice(idx, 1)
      this.listeners.set(event, list)
    }
  }

  private emit(event: string, data: unknown): void {
    const list = this.listeners.get(event) || []
    list.forEach((cb) => {
      try {
        cb(data)
      } catch (err) {
        logger.log("WARN", "GovernanceEngine", "Listener threw", err)
      }
    })
  }
}

export const governanceEngine = GovernanceEngine.getInstance()
