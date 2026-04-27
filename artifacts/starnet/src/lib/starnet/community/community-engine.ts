/**
 * Community Engine — decentralized social feed for StarNet.
 *
 * Posts, comments, likes, and member presence are persisted through
 * `distributedStorage` (replicated to peers when SGN is up) and
 * exposed through a tiny event bus so the UI can react in real time.
 *
 * Data model
 * ──────────
 *   Post            → top-level feed entry
 *   PostComment     → flat reply attached to a post
 *   PostReaction    → 1 reaction per identity per post (likes/loves/…)
 *
 * Every write goes through the SVP `valueEngine` so harmful content is
 * rejected at the source, before it ever lands on a peer's storage.
 */

import { cryptoEngine, logger } from "../core"
import { distributedStorage } from "../storage/distributed-storage"
import { valueEngine } from "../values/value-engine"

const STORAGE_KEY_POSTS = "starnet_community_posts"
const STORAGE_KEY_COMMENTS = "starnet_community_comments"
const POSTS_TTL_MS = 90 * 24 * 60 * 60 * 1000 // 90 days
const HISTORY_LIMIT = 500

export type ReactionType = "like" | "love" | "insightful" | "celebrate"

export interface PostAuthor {
  id: string
  displayName?: string
  reputation?: number
}

export interface PostReaction {
  userId: string
  type: ReactionType
  timestamp: number
}

export interface Post {
  id: string
  author: PostAuthor
  content: string
  topic?: string
  createdAt: number
  reactions: PostReaction[]
  commentsCount: number
  isPinned?: boolean
}

export interface PostComment {
  id: string
  postId: string
  author: PostAuthor
  content: string
  createdAt: number
}

export type CommunityEventListener = (data: unknown) => void

export class CommunityEngine {
  private static instance: CommunityEngine
  private posts = new Map<string, Post>()
  private comments = new Map<string, PostComment[]>()
  private listeners = new Map<string, CommunityEventListener[]>()
  private currentUserId = ""
  private initialized = false

  static getInstance(): CommunityEngine {
    if (!CommunityEngine.instance) {
      CommunityEngine.instance = new CommunityEngine()
    }
    return CommunityEngine.instance
  }

  async initialize(userId: string): Promise<void> {
    this.currentUserId = userId
    if (this.initialized) return
    this.initialized = true
    await this.loadFromStorage()
    if (this.posts.size === 0) {
      this.seedWelcomeContent(userId)
      await this.saveToStorage()
    }
  }

  // ============================================
  // PERSISTENCE
  // ============================================

  private async loadFromStorage(): Promise<void> {
    if (typeof window === "undefined") return
    try {
      const [storedPosts, storedComments] = await Promise.all([
        distributedStorage.getItem(STORAGE_KEY_POSTS),
        distributedStorage.getItem(STORAGE_KEY_COMMENTS),
      ])
      if (Array.isArray(storedPosts)) {
        this.posts = new Map(storedPosts as Array<[string, Post]>)
      }
      if (storedComments && typeof storedComments === "object") {
        this.comments = new Map(
          Object.entries(storedComments as Record<string, PostComment[]>),
        )
      }
    } catch (err) {
      logger.log("WARN", "CommunityEngine", "Failed to load community state", err)
    }
  }

  private async saveToStorage(): Promise<void> {
    if (typeof window === "undefined") return
    const trimmed = Array.from(this.posts.entries())
      .sort((a, b) => b[1].createdAt - a[1].createdAt)
      .slice(0, HISTORY_LIMIT)
    const commentsObj: Record<string, PostComment[]> = {}
    this.comments.forEach((arr, postId) => {
      commentsObj[postId] = arr.slice(-100)
    })
    await distributedStorage.setItem(STORAGE_KEY_POSTS, trimmed, {
      replicate: true,
      ttl: POSTS_TTL_MS,
    })
    await distributedStorage.setItem(STORAGE_KEY_COMMENTS, commentsObj, {
      replicate: true,
      ttl: POSTS_TTL_MS,
    })
  }

  private seedWelcomeContent(userId: string): void {
    const now = Date.now()
    const welcome: Post = {
      id: `post_welcome_${now}`,
      author: {
        id: "starnet-team",
        displayName: "فريق StarNet",
        reputation: 100,
      },
      content:
        "أهلاً بك في مجتمع StarNet! 🌟\n\nهذا فضاء لامركزي بالكامل لمشاركة الأفكار والمشاريع. كل المنشورات مشفّرة ومخزّنة على الشبكة P2P، بدون خوادم مركزية أو خوارزميات سرية.",
      topic: "إعلان",
      createdAt: now - 3600_000,
      reactions: [
        { userId, type: "love", timestamp: now - 1800_000 },
      ],
      commentsCount: 0,
      isPinned: true,
    }
    const community: Post = {
      id: `post_intro_${now + 1}`,
      author: {
        id: "starnet-team",
        displayName: "فريق StarNet",
        reputation: 100,
      },
      content:
        "كيف يعمل المجتمع؟ كل منشور يمر عبر بروتوكول القيم (SVP) لرفض المحتوى الضار قبل النشر، ثم يُنسخ تلقائياً إلى عدة أقران لضمان البقاء حتى لو خرج صاحبه عن الشبكة.",
      topic: "تعليم",
      createdAt: now - 7200_000,
      reactions: [],
      commentsCount: 0,
    }
    this.posts.set(welcome.id, welcome)
    this.posts.set(community.id, community)
  }

  // ============================================
  // POSTS
  // ============================================

  getPosts(): Post[] {
    return Array.from(this.posts.values()).sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1
      if (!a.isPinned && b.isPinned) return 1
      return b.createdAt - a.createdAt
    })
  }

  getPost(postId: string): Post | undefined {
    return this.posts.get(postId)
  }

  async createPost(
    content: string,
    author: PostAuthor,
    topic?: string,
  ): Promise<Post> {
    const trimmed = content.trim()
    if (!trimmed) throw new Error("Post content is empty")

    const analysis = await valueEngine.analyzeContent(trimmed)
    if (!analysis.isValid && analysis.score < 50) {
      throw new Error(
        `تم رفض المنشور (${analysis.violations.map((v) => v.type).join("، ") || "محتوى غير ملائم"})`,
      )
    }

    const id = await cryptoEngine.generateIdentityId()
    const post: Post = {
      id,
      author,
      content: trimmed,
      topic,
      createdAt: Date.now(),
      reactions: [],
      commentsCount: 0,
    }
    this.posts.set(id, post)
    await this.saveToStorage()
    this.emit("postCreated", post)
    return post
  }

  async deletePost(postId: string, userId: string): Promise<void> {
    const post = this.posts.get(postId)
    if (!post) return
    if (post.author.id !== userId) {
      throw new Error("لا يحق لك حذف هذا المنشور")
    }
    this.posts.delete(postId)
    this.comments.delete(postId)
    await this.saveToStorage()
    this.emit("postDeleted", postId)
  }

  async toggleReaction(
    postId: string,
    userId: string,
    type: ReactionType,
  ): Promise<Post | undefined> {
    const post = this.posts.get(postId)
    if (!post) return undefined
    const idx = post.reactions.findIndex((r) => r.userId === userId)
    if (idx >= 0) {
      if (post.reactions[idx].type === type) {
        post.reactions.splice(idx, 1)
      } else {
        post.reactions[idx] = { userId, type, timestamp: Date.now() }
      }
    } else {
      post.reactions.push({ userId, type, timestamp: Date.now() })
    }
    this.posts.set(postId, post)
    await this.saveToStorage()
    this.emit("postUpdated", post)
    return post
  }

  // ============================================
  // COMMENTS
  // ============================================

  getComments(postId: string): PostComment[] {
    return [...(this.comments.get(postId) || [])].sort(
      (a, b) => a.createdAt - b.createdAt,
    )
  }

  async addComment(
    postId: string,
    content: string,
    author: PostAuthor,
  ): Promise<PostComment> {
    const post = this.posts.get(postId)
    if (!post) throw new Error("Post not found")
    const trimmed = content.trim()
    if (!trimmed) throw new Error("Comment content is empty")

    const analysis = await valueEngine.analyzeContent(trimmed)
    if (!analysis.isValid && analysis.score < 50) {
      throw new Error("تم رفض التعليق لمخالفته بروتوكول القيم")
    }

    const id = await cryptoEngine.generateIdentityId()
    const comment: PostComment = {
      id,
      postId,
      author,
      content: trimmed,
      createdAt: Date.now(),
    }
    const list = this.comments.get(postId) || []
    list.push(comment)
    this.comments.set(postId, list)
    post.commentsCount = list.length
    this.posts.set(postId, post)
    await this.saveToStorage()
    this.emit("commentAdded", comment)
    return comment
  }

  // ============================================
  // EVENT BUS
  // ============================================

  on(event: string, callback: CommunityEventListener): void {
    const list = this.listeners.get(event) || []
    list.push(callback)
    this.listeners.set(event, list)
  }

  off(event: string, callback: CommunityEventListener): void {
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
        logger.log("WARN", "CommunityEngine", "Listener threw", err)
      }
    })
  }
}

export const communityEngine = CommunityEngine.getInstance()
