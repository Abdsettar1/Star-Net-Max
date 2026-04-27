"use client"

import { useEffect, useRef, useState } from "react"
import { motion } from "framer-motion"
import { peerDiscovery } from "@/lib/starnet/protocol/peer-discovery"
import { sgnProtocolEngine } from "@/lib/starnet/protocol/sgn-protocol"
import { Activity, Zap, Users } from "lucide-react"

interface Node {
  id: string
  x: number
  y: number
  vx: number
  vy: number
  size: number
  reputation: number
  connections: number
  isLocal: boolean
}

interface NetworkVisualizerProps {
  identityId: string
}

export default function NetworkVisualizer({ identityId }: NetworkVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [nodes, setNodes] = useState<Node[]>([])
  const [stats, setStats] = useState({ peers: 0, messages: 0, latency: 0 })
  const animationRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    const updateNetwork = () => {
      const peers = peerDiscovery.getPeers()
      const connections = sgnProtocolEngine.getConnectedPeers()
      const networkStats = sgnProtocolEngine.getStats()

      // Create nodes from discovered peers
      const newNodes: Node[] = []

      // Add local node in center
      newNodes.push({
        id: identityId,
        x: 400,
        y: 300,
        vx: 0,
        vy: 0,
        size: 15,
        reputation: 100,
        connections: connections.length,
        isLocal: true,
      })

      // Add peer nodes
      peers.forEach((peer, index) => {
        const angle = (index / peers.length) * Math.PI * 2
        const distance = 150 + Math.random() * 100

        newNodes.push({
          id: peer.id,
          x: 400 + Math.cos(angle) * distance,
          y: 300 + Math.sin(angle) * distance,
          vx: (Math.random() - 0.5) * 0.5,
          vy: (Math.random() - 0.5) * 0.5,
          size: 8 + peer.reputation / 20,
          reputation: peer.reputation,
          connections: connections.filter((c) => c.peerId === peer.id).length,
          isLocal: false,
        })
      })

      setNodes(newNodes)
      setStats({
        peers: peers.length,
        messages: networkStats.messagesSent + networkStats.messagesReceived,
        latency: networkStats.averageLatency,
      })
    }

    updateNetwork()
    const interval = setInterval(updateNetwork, 3000)

    return () => clearInterval(interval)
  }, [identityId])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const animate = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      // Draw connections
      if (nodes.length > 0) {
        const localNode = nodes[0]
        const connectedPeers = sgnProtocolEngine.getConnectedPeers()

        nodes.slice(1).forEach((node) => {
          const isConnected = connectedPeers.some((p) => p.peerId === node.id)

          if (isConnected || Math.random() < 0.3) {
            ctx.beginPath()
            ctx.moveTo(localNode.x, localNode.y)
            ctx.lineTo(node.x, node.y)
            ctx.strokeStyle = isConnected ? "rgba(20, 184, 166, 0.3)" : "rgba(100, 100, 150, 0.1)"
            ctx.lineWidth = isConnected ? 2 : 1
            ctx.stroke()

            // Animated packets
            if (isConnected && Math.random() < 0.1) {
              const progress = Math.random()
              const px = localNode.x + (node.x - localNode.x) * progress
              const py = localNode.y + (node.y - localNode.y) * progress

              ctx.beginPath()
              ctx.arc(px, py, 2, 0, Math.PI * 2)
              ctx.fillStyle = "rgba(20, 184, 166, 0.8)"
              ctx.fill()
            }
          }
        })
      }

      // Draw nodes
      nodes.forEach((node) => {
        // Glow effect
        const gradient = ctx.createRadialGradient(node.x, node.y, 0, node.x, node.y, node.size * 2)
        gradient.addColorStop(
          0,
          node.isLocal ? "rgba(139, 92, 246, 0.3)" : `rgba(20, 184, 166, ${node.reputation / 500})`,
        )
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)")
        ctx.fillStyle = gradient
        ctx.fillRect(node.x - node.size * 2, node.y - node.size * 2, node.size * 4, node.size * 4)

        // Node circle
        ctx.beginPath()
        ctx.arc(node.x, node.y, node.size, 0, Math.PI * 2)
        ctx.fillStyle = node.isLocal ? "#8b5cf6" : "#14b8a6"
        ctx.fill()

        // Border
        ctx.strokeStyle = node.isLocal ? "#a78bfa" : "#2dd4bf"
        ctx.lineWidth = 2
        ctx.stroke()

        // Update position with physics
        node.x += node.vx
        node.y += node.vy

        // Boundary bounce
        if (node.x < node.size || node.x > 800 - node.size) node.vx *= -0.8
        if (node.y < node.size || node.y > 600 - node.size) node.vy *= -0.8

        // Friction
        node.vx *= 0.99
        node.vy *= 0.99

        // Attraction to center for non-local nodes
        if (!node.isLocal) {
          const dx = 400 - node.x
          const dy = 300 - node.y
          const distance = Math.sqrt(dx * dx + dy * dy)
          if (distance > 200) {
            node.vx += (dx / distance) * 0.01
            node.vy += (dy / distance) * 0.01
          }
        }
      })

      animationRef.current = requestAnimationFrame(animate)
    }

    animate()

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current)
      }
    }
  }, [nodes])

  return (
    <div className="p-6 rounded-xl bg-[#16162a] border border-[#2d2d5a]">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center">
            <Activity className="w-6 h-6 text-teal-400" />
          </div>
          <div>
            <h3 className="font-semibold text-white">Network Graph</h3>
            <p className="text-xs text-[#55557a] font-mono">Live P2P Connections</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20">
            <span className="text-xs text-emerald-400 font-mono">{stats.peers} PEERS</span>
          </div>
        </div>
      </div>

      {/* Canvas Visualizer */}
      <div className="relative mb-4 rounded-xl overflow-hidden bg-[#0d0d1a] border border-[#2d2d5a]">
        <canvas ref={canvasRef} width={800} height={600} className="w-full h-auto" style={{ maxHeight: "400px" }} />

        {/* Legend */}
        <div className="absolute bottom-4 left-4 flex gap-3">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0d0d1a]/90 backdrop-blur-sm border border-[#2d2d5a]">
            <div className="w-3 h-3 rounded-full bg-violet-500" />
            <span className="text-xs text-[#8888aa]">You</span>
          </div>
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0d0d1a]/90 backdrop-blur-sm border border-[#2d2d5a]">
            <div className="w-3 h-3 rounded-full bg-teal-500" />
            <span className="text-xs text-[#8888aa]">Peers</span>
          </div>
        </div>

        {/* Stats Overlay */}
        <div className="absolute top-4 right-4 flex gap-2">
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="px-3 py-2 rounded-lg bg-[#0d0d1a]/90 backdrop-blur-sm border border-[#2d2d5a]"
          >
            <div className="flex items-center gap-2">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-xs text-white font-mono">{stats.latency}ms</span>
            </div>
          </motion.div>
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="px-3 py-2 rounded-lg bg-[#0d0d1a]/90 backdrop-blur-sm border border-[#2d2d5a]"
          >
            <div className="flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-blue-400" />
              <span className="text-xs text-white font-mono">{stats.messages}</span>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Network Info */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "Active Nodes", value: nodes.length, color: "teal" },
          { label: "Messages", value: stats.messages, color: "blue" },
          { label: "Avg Latency", value: `${stats.latency}ms`, color: "amber" },
        ].map((item) => (
          <div key={item.label} className="p-3 rounded-lg bg-[#0d0d1a] border border-[#2d2d5a] text-center">
            <p className="text-lg font-bold text-white">{item.value}</p>
            <p className="text-[10px] text-[#8888aa] font-mono">{item.label}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
