/**
 * One-shot bootstrap routine for the StarNet core.
 *
 * Called when an identity is first created — grants the initial Flow
 * balance and surfaces critical-level diagnostics if anything fails.
 */

import { logger } from "./logger"
import { StarNetError } from "./errors"
import { flowEconomy } from "./flow-economy"

export async function initializeStarNet(identityId: string): Promise<void> {
  try {
    logger.log("INFO", "StarNet", "Initializing StarNet core")

    await flowEconomy.grant(identityId, "new_identity")
    logger.log("INFO", "StarNet", "Initial flow granted")

    logger.log("INFO", "StarNet", "StarNet core initialized successfully")
  } catch (error) {
    logger.log("CRITICAL", "StarNet", "Failed to initialize StarNet", error)
    throw new StarNetError("INIT_FAILED", "Failed to initialize StarNet", error)
  }
}
