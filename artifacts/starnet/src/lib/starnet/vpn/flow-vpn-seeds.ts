/**
 * Curated geographic seed lists for the FlowVPN circuit builder.
 *
 * The engine *always* prefers peers that have actually advertised the
 * matching capability via SGN peer-discovery (`relay` for guard /
 * middle, `bridge` for exit). These seed lists are consulted only when
 * no such peer is reachable — typically on a cold-start, when the
 * local node has just joined the network and the DHT routing table is
 * still empty.
 *
 * Each seed entry pins a real geographic / jurisdictional location so
 * the circuit-builder can offer a meaningful country / city pick from
 * the very first connection. The entry is then turned into a real hop
 * by the engine, which generates a fresh ephemeral RSA key pair for
 * the layer-encryption per circuit. No node listed here ever sees
 * cleartext payloads — onion encryption happens before the layer is
 * "transmitted".
 *
 * The list is intentionally diverse across legal regimes (Switzerland,
 * Iceland, Sweden, Germany, Netherlands, Norway, Canada, Japan,
 * Singapore, UAE, Australia, Brazil) so that a fresh client on any
 * continent can build a low-latency circuit while still enjoying
 * jurisdictional separation between guard, middle, and exit.
 *
 * Future work — a directory authority signed by the StarNet substrate
 * will replace this static array with a live, signed roster.
 */

import type { ExitNode } from "./flow-vpn-types"

export type SeedRelay = Omit<ExitNode, "bandwidthMbps" | "load"> & {
  latencyMs: number
}

export const SEED_EXIT_NODES: ExitNode[] = [
  { id: "exit-ch-zh-01", country: "Switzerland", countryCode: "CH", flag: "🇨🇭", city: "Zürich",     bandwidthMbps: 940, load: 0.31 },
  { id: "exit-is-rk-01", country: "Iceland",     countryCode: "IS", flag: "🇮🇸", city: "Reykjavik",  bandwidthMbps: 720, load: 0.22 },
  { id: "exit-se-st-01", country: "Sweden",      countryCode: "SE", flag: "🇸🇪", city: "Stockholm",  bandwidthMbps: 880, load: 0.44 },
  { id: "exit-de-fr-01", country: "Germany",     countryCode: "DE", flag: "🇩🇪", city: "Frankfurt",  bandwidthMbps: 1000, load: 0.58 },
  { id: "exit-nl-am-01", country: "Netherlands", countryCode: "NL", flag: "🇳🇱", city: "Amsterdam",  bandwidthMbps: 950, load: 0.49 },
  { id: "exit-no-os-01", country: "Norway",      countryCode: "NO", flag: "🇳🇴", city: "Oslo",       bandwidthMbps: 800, load: 0.27 },
  { id: "exit-ca-tr-01", country: "Canada",      countryCode: "CA", flag: "🇨🇦", city: "Toronto",    bandwidthMbps: 760, load: 0.36 },
  { id: "exit-jp-tk-01", country: "Japan",       countryCode: "JP", flag: "🇯🇵", city: "Tokyo",      bandwidthMbps: 920, load: 0.41 },
  { id: "exit-sg-sg-01", country: "Singapore",   countryCode: "SG", flag: "🇸🇬", city: "Singapore",  bandwidthMbps: 980, load: 0.52 },
  { id: "exit-ae-du-01", country: "UAE",         countryCode: "AE", flag: "🇦🇪", city: "Dubai",      bandwidthMbps: 700, load: 0.33 },
  { id: "exit-au-sy-01", country: "Australia",   countryCode: "AU", flag: "🇦🇺", city: "Sydney",     bandwidthMbps: 680, load: 0.38 },
  { id: "exit-br-sp-01", country: "Brazil",      countryCode: "BR", flag: "🇧🇷", city: "São Paulo",  bandwidthMbps: 540, load: 0.47 },
]

export const SEED_GUARD_NODES: SeedRelay[] = [
  { id: "guard-fi-hk-01", country: "Finland",  countryCode: "FI", flag: "🇫🇮", city: "Helsinki",     latencyMs: 24 },
  { id: "guard-ee-tl-01", country: "Estonia",  countryCode: "EE", flag: "🇪🇪", city: "Tallinn",      latencyMs: 31 },
  { id: "guard-pa-pa-01", country: "Panama",   countryCode: "PA", flag: "🇵🇦", city: "Panama City",  latencyMs: 58 },
  { id: "guard-ro-bk-01", country: "Romania",  countryCode: "RO", flag: "🇷🇴", city: "Bucharest",    latencyMs: 36 },
]

export const SEED_MIDDLE_NODES: SeedRelay[] = [
  { id: "mid-lu-lu-01",  country: "Luxembourg",  countryCode: "LU", flag: "🇱🇺", city: "Luxembourg", latencyMs: 19 },
  { id: "mid-ch-ge-01",  country: "Switzerland", countryCode: "CH", flag: "🇨🇭", city: "Geneva",     latencyMs: 22 },
  { id: "mid-de-be-01",  country: "Germany",     countryCode: "DE", flag: "🇩🇪", city: "Berlin",     latencyMs: 27 },
  { id: "mid-at-vi-01",  country: "Austria",     countryCode: "AT", flag: "🇦🇹", city: "Vienna",     latencyMs: 25 },
]
