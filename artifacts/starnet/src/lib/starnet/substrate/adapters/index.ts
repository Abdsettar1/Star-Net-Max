/**
 * Substrate Adapters
 * Bridge between existing components and Substrate Entity model
 */

export * from "./message-entity"
export * from "./identity-entity"
export * from "./peer-entity"

import { MessageEntityAdapter } from "./message-entity"
import { IdentityEntityAdapter } from "./identity-entity"
import { PeerEntityAdapter } from "./peer-entity"

export const adapters = {
  message: MessageEntityAdapter,
  identity: IdentityEntityAdapter,
  peer: PeerEntityAdapter,
}
