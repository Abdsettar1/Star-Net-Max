"use client"

/**
 * Community Page — decentralized social feed.
 *
 * Lists posts from `communityEngine`, lets the user create new posts
 * (Flow-charged), react with emoji, and reply with comments. All
 * writes pass through the SVP filter via the engine itself, so the UI
 * only has to surface the resulting validation errors as toasts.
 */

import { useEffect, useMemo, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import {
  Heart,
  Lightbulb,
  Loader2,
  MessageCircle,
  PartyPopper,
  Pin,
  Send,
  Sparkles,
  ThumbsUp,
  Trash2,
  Users,
} from "lucide-react"
import { toast } from "sonner"
import { flowEconomy, type LiquidIdentityData } from "@/lib/starnet/core"
import {
  communityEngine,
  type Post,
  type PostComment,
  type ReactionType,
} from "@/lib/starnet/community/community-engine"

interface CommunityPageProps {
  identity: LiquidIdentityData
}

const POST_COST = 1

const REACTIONS: Array<{ type: ReactionType; icon: typeof ThumbsUp; color: string; label: string }> = [
  { type: "like", icon: ThumbsUp, color: "#3b82f6", label: "إعجاب" },
  { type: "love", icon: Heart, color: "#ec4899", label: "حب" },
  { type: "insightful", icon: Lightbulb, color: "#f59e0b", label: "ملهم" },
  { type: "celebrate", icon: PartyPopper, color: "#10b981", label: "احتفال" },
]

function formatRelative(ts: number): string {
  const diff = Date.now() - ts
  const min = Math.round(diff / 60_000)
  if (min < 1) return "الآن"
  if (min < 60) return `قبل ${min} دقيقة`
  const hr = Math.round(min / 60)
  if (hr < 24) return `قبل ${hr} ساعة`
  const days = Math.round(hr / 24)
  return `قبل ${days} يوم`
}

export default function CommunityPage({ identity }: CommunityPageProps) {
  const [posts, setPosts] = useState<Post[]>([])
  const [composeOpen, setComposeOpen] = useState(false)
  const [composeText, setComposeText] = useState("")
  const [composeTopic, setComposeTopic] = useState("")
  const [posting, setPosting] = useState(false)
  const [openComments, setOpenComments] = useState<Set<string>>(new Set())
  const [commentDraft, setCommentDraft] = useState<Record<string, string>>({})
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostComment[]>>({})

  useEffect(() => {
    let cancelled = false
    void communityEngine
      .initialize(identity.id)
      .then(() => !cancelled && setPosts(communityEngine.getPosts()))
    const refresh = () => setPosts(communityEngine.getPosts())
    communityEngine.on("postCreated", refresh)
    communityEngine.on("postDeleted", refresh)
    communityEngine.on("postUpdated", refresh)
    communityEngine.on("commentAdded", refresh)
    return () => {
      cancelled = true
      communityEngine.off("postCreated", refresh)
      communityEngine.off("postDeleted", refresh)
      communityEngine.off("postUpdated", refresh)
      communityEngine.off("commentAdded", refresh)
    }
  }, [identity.id])

  const toggleComments = async (postId: string) => {
    const next = new Set(openComments)
    if (next.has(postId)) {
      next.delete(postId)
    } else {
      next.add(postId)
      setCommentsByPost((s) => ({
        ...s,
        [postId]: communityEngine.getComments(postId),
      }))
    }
    setOpenComments(next)
  }

  const author = useMemo(
    () => ({
      id: identity.id,
      displayName: `أنت (${identity.id.slice(0, 8)})`,
      reputation: identity.reputation ?? 50,
    }),
    [identity.id, identity.reputation],
  )

  const handleCreatePost = async () => {
    if (!composeText.trim()) {
      toast.error("اكتب شيئاً قبل النشر")
      return
    }
    if (flowEconomy.getBalance(identity.id) < POST_COST) {
      toast.error("رصيد غير كافٍ", {
        description: `النشر يكلف ${POST_COST} تدفق`,
      })
      return
    }
    setPosting(true)
    try {
      await flowEconomy.consume(identity.id, "premium_features")
      await communityEngine.createPost(
        composeText,
        author,
        composeTopic.trim() || undefined,
      )
      toast.success("تم النشر")
      setComposeText("")
      setComposeTopic("")
      setComposeOpen(false)
    } catch (err) {
      toast.error("تعذّر النشر", {
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setPosting(false)
    }
  }

  const handleReact = async (postId: string, type: ReactionType) => {
    try {
      await communityEngine.toggleReaction(postId, identity.id, type)
    } catch (err) {
      toast.error("تعذّر التفاعل", {
        description: err instanceof Error ? err.message : undefined,
      })
    }
  }

  const handleDelete = async (postId: string) => {
    try {
      await communityEngine.deletePost(postId, identity.id)
      toast.success("تم حذف المنشور")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذّر الحذف")
    }
  }

  const handleAddComment = async (postId: string) => {
    const text = (commentDraft[postId] || "").trim()
    if (!text) return
    try {
      await communityEngine.addComment(postId, text, author)
      setCommentDraft((s) => ({ ...s, [postId]: "" }))
      setCommentsByPost((s) => ({
        ...s,
        [postId]: communityEngine.getComments(postId),
      }))
    } catch (err) {
      toast.error("تعذّر إرسال التعليق", {
        description: err instanceof Error ? err.message : undefined,
      })
    }
  }

  return (
    <div className="min-h-full p-4 md:p-6 bg-[#080c14]">
      <div className="max-w-3xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-pink-500/10 border border-pink-500/30 flex items-center justify-center">
              <Users className="w-5 h-5 text-pink-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">مجتمع StarNet</h1>
              <p className="text-xs text-slate-500">
                لامركزي، بدون خوارزميات سرية
              </p>
            </div>
          </div>
          <button
            onClick={() => setComposeOpen((v) => !v)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-pink-500 text-white text-sm font-medium hover:bg-pink-400 transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            منشور جديد
          </button>
        </div>

        {/* Composer */}
        <AnimatePresence>
          {composeOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="rounded-2xl bg-[#0d1117] border border-[#1e293b] p-4 space-y-3">
                <input
                  value={composeTopic}
                  onChange={(e) => setComposeTopic(e.target.value)}
                  placeholder="الموضوع (اختياري) — مثلاً: تقنية، حوار، فكرة"
                  className="w-full px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b] focus:border-pink-500/50 focus:outline-none text-white text-sm"
                />
                <textarea
                  value={composeText}
                  onChange={(e) => setComposeText(e.target.value)}
                  placeholder="ماذا تريد أن تشارك المجتمع؟"
                  rows={4}
                  className="w-full px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b] focus:border-pink-500/50 focus:outline-none text-white text-sm resize-none"
                />
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500">
                    التكلفة: {POST_COST} تدفق · يمر المنشور عبر بروتوكول القيم تلقائياً
                  </span>
                  <button
                    onClick={handleCreatePost}
                    disabled={posting}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-pink-500 text-white text-sm font-medium hover:bg-pink-400 disabled:opacity-50 transition-colors"
                  >
                    {posting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    نشر
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Posts */}
        <div className="space-y-4">
          {posts.length === 0 && (
            <div className="text-center py-12 text-slate-500 text-sm">
              لا توجد منشورات بعد. كن أول من يكتب!
            </div>
          )}
          {posts.map((post) => {
            const myReaction = post.reactions.find((r) => r.userId === identity.id)
            const isMine = post.author.id === identity.id
            const open = openComments.has(post.id)
            const comments = commentsByPost[post.id] || []
            return (
              <motion.article
                key={post.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl bg-[#0d1117] border border-[#1e293b] p-4 md:p-5"
              >
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-pink-500/20 to-violet-500/20 border border-pink-500/20 flex items-center justify-center text-pink-400 font-bold text-sm">
                      {post.author.displayName?.[0] ?? post.author.id[0]}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white">
                          {post.author.displayName ?? post.author.id.slice(0, 10)}
                        </span>
                        {post.isPinned && (
                          <span className="flex items-center gap-1 text-xs text-amber-400">
                            <Pin className="w-3 h-3" />
                            مثبّت
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {formatRelative(post.createdAt)}
                        {post.topic && (
                          <span className="mr-2 text-pink-400">
                            · #{post.topic}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {isMine && (
                    <button
                      onClick={() => handleDelete(post.id)}
                      className="text-slate-500 hover:text-rose-400 transition-colors"
                      title="حذف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <p className="text-sm text-slate-200 whitespace-pre-line leading-relaxed mb-3">
                  {post.content}
                </p>

                {/* Reactions */}
                <div className="flex items-center gap-1 flex-wrap">
                  {REACTIONS.map((r) => {
                    const count = post.reactions.filter((x) => x.type === r.type).length
                    const active = myReaction?.type === r.type
                    return (
                      <button
                        key={r.type}
                        onClick={() => handleReact(post.id, r.type)}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs transition-all ${
                          active
                            ? "bg-[#16162a] border border-pink-500/40 text-white"
                            : "border border-transparent hover:border-[#2d2d5a] text-slate-400"
                        }`}
                      >
                        <r.icon className="w-3.5 h-3.5" style={{ color: r.color }} />
                        {count > 0 && <span className="font-mono">{count}</span>}
                      </button>
                    )
                  })}
                  <button
                    onClick={() => toggleComments(post.id)}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-slate-400 hover:bg-[#16162a] border border-transparent hover:border-[#2d2d5a] transition-colors mr-auto"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{post.commentsCount} تعليق</span>
                  </button>
                </div>

                {/* Comments */}
                <AnimatePresence>
                  {open && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="mt-3 pt-3 border-t border-[#1e293b] space-y-3">
                        {comments.map((c) => (
                          <div key={c.id} className="flex gap-2">
                            <div className="w-7 h-7 rounded-full bg-pink-500/10 border border-pink-500/20 flex items-center justify-center text-pink-400 text-xs flex-shrink-0">
                              {c.author.displayName?.[0] ?? c.author.id[0]}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b]">
                                <div className="text-xs text-slate-300 font-medium mb-1">
                                  {c.author.displayName ?? c.author.id.slice(0, 10)}
                                </div>
                                <div className="text-sm text-slate-200">{c.content}</div>
                              </div>
                              <div className="text-[10px] text-slate-600 mt-1">
                                {formatRelative(c.createdAt)}
                              </div>
                            </div>
                          </div>
                        ))}
                        <div className="flex gap-2">
                          <input
                            value={commentDraft[post.id] || ""}
                            onChange={(e) =>
                              setCommentDraft((s) => ({
                                ...s,
                                [post.id]: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault()
                                void handleAddComment(post.id)
                              }
                            }}
                            placeholder="اكتب تعليقاً..."
                            className="flex-1 px-3 py-2 rounded-lg bg-[#080c14] border border-[#1e293b] focus:border-pink-500/50 focus:outline-none text-white text-sm"
                          />
                          <button
                            onClick={() => handleAddComment(post.id)}
                            className="px-3 rounded-lg bg-pink-500 text-white hover:bg-pink-400 transition-colors"
                          >
                            <Send className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.article>
            )
          })}
        </div>
      </div>
    </div>
  )
}
