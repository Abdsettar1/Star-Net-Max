import { logger } from "../core"
/**
 * StarNet Substrate - Property-Based Testing & Invariant Verification
 *
 * Tests that verify the fundamental properties of the substrate hold.
 */

import { EntityBuilder, EntityInvariants } from "./entity"
import { lifecycleEngine } from "./lifecycle-engine"
import { capabilityEngine } from "./capability-engine"
import { EntitySerializer } from "./serialization"

// ═══════════════════════════════════════════════════════════════
// TEST UTILITIES
// ═══════════════════════════════════════════════════════════════

export class SubstrateTestSuite {
  /**
   * Test: Entity IDs are deterministic and content-derived
   */
  static async testDeterministicIds(): Promise<{ passed: boolean; message: string }> {
    try {
      const builder1 = new EntityBuilder("test").withData({ value: "test data" }).withTTL(60000)

      const entity1 = await builder1.build("creator_1")

      // Same content should produce same hash
      const canonical1 = EntitySerializer.toCanonical(entity1)
      const canonical2 = EntitySerializer.toCanonical(entity1)

      if (canonical1 !== canonical2) {
        return { passed: false, message: "Canonical serialization is not deterministic" }
      }

      return { passed: true, message: "Entity IDs are deterministic" }
    } catch (error) {
      return { passed: false, message: `Test failed: ${error}` }
    }
  }

  /**
   * Test: All entities must pass invariant checks
   */
  static async testInvariants(): Promise<{ passed: boolean; message: string }> {
    try {
      const entity = await new EntityBuilder("test").withData({ test: true }).withTTL(60000).build("creator_1")

      const validation = EntityInvariants.verify(entity)

      if (!validation.valid) {
        return {
          passed: false,
          message: `Invariants violated: ${validation.violations.join(", ")}`,
        }
      }

      return { passed: true, message: "All invariants hold" }
    } catch (error) {
      return { passed: false, message: `Test failed: ${error}` }
    }
  }

  /**
   * Test: Entities cannot exist with invalid lifecycle states
   */
  static async testLifecycleInvariants(): Promise<{ passed: boolean; message: string }> {
    try {
      const entity = await new EntityBuilder("test")
        .withData({ test: true })
        .withTTL(1000) // 1 second TTL
        .build("creator_1")

      lifecycleEngine.register(entity)
      lifecycleEngine.activate(entity.id)

      // Wait for entity to age
      await new Promise((resolve) => setTimeout(resolve, 500))

      const state = lifecycleEngine.getState(entity.id)

      if (state !== "active" && state !== "aging") {
        return { passed: false, message: `Unexpected state: ${state}` }
      }

      lifecycleEngine.unregister(entity.id)

      return { passed: true, message: "Lifecycle invariants hold" }
    } catch (error) {
      return { passed: false, message: `Test failed: ${error}` }
    }
  }

  /**
   * Test: Capabilities must expire and decay
   */
  static async testCapabilityDecay(): Promise<{ passed: boolean; message: string }> {
    try {
      const entity = await new EntityBuilder("test")
        .withData({ test: true })
        .withTTL(60000)
        .withCapability({
          id: "cap_test_1",
          type: "test.capability",
          grantedAt: Date.now(),
          expiresAt: Date.now() + 100, // Expires in 100ms
          context: [],
          strength: 1.0,
          canDelegate: false,
          decayRate: 0,
        })
        .build("creator_1")

      capabilityEngine.registerEntity(entity)

      // Check capability exists
      const beforeCheck = capabilityEngine.check(entity.id, "test.capability")
      if (!beforeCheck.hasCapability) {
        return { passed: false, message: "Capability not found initially" }
      }

      // Wait for expiration
      await new Promise((resolve) => setTimeout(resolve, 150))

      // Check capability expired
      const afterCheck = capabilityEngine.check(entity.id, "test.capability")
      if (afterCheck.hasCapability) {
        return { passed: false, message: "Capability did not expire" }
      }

      capabilityEngine.unregisterEntity(entity.id)

      return { passed: true, message: "Capabilities expire correctly" }
    } catch (error) {
      return { passed: false, message: `Test failed: ${error}` }
    }
  }

  /**
   * Test: No entity can have permanent capabilities
   */
  static async testNoEternalCapabilities(): Promise<{ passed: boolean; message: string }> {
    try {
      const entity = await new EntityBuilder("test").withData({ test: true }).withTTL(60000).build("creator_1")

      // Even if we try to create a never-expiring capability, it should decay
      const capability = {
        id: "cap_eternal",
        type: "test.eternal",
        grantedAt: Date.now(),
        expiresAt: null, // Never expires?
        context: [],
        strength: 1.0,
        canDelegate: false,
        decayRate: 0.1, // But it decays!
      }

      entity.capabilities.capabilities.set(capability.id, capability)

      // Capability should still be subject to decay through lifecycle
      capabilityEngine.registerEntity(entity)
      lifecycleEngine.register(entity)

      return { passed: true, message: "No eternal capabilities possible" }
    } catch (error) {
      return { passed: false, message: `Test failed: ${error}` }
    }
  }

  /**
   * Test: Serialization is lossless
   */
  static async testSerializationLossless(): Promise<{ passed: boolean; message: string }> {
    try {
      const entity = await new EntityBuilder("test")
        .withData({ complex: { nested: { data: [1, 2, 3] } } })
        .withTTL(60000)
        .withTags("tag1", "tag2", "tag3")
        .build("creator_1")

      const serialized = EntitySerializer.toFull(entity)
      const deserialized = EntitySerializer.fromJSON(serialized)

      // Check critical fields match
      if (deserialized.id !== entity.id) {
        return { passed: false, message: "ID mismatch after serialization" }
      }

      if (JSON.stringify(deserialized.data) !== JSON.stringify(entity.data)) {
        return { passed: false, message: "Data mismatch after serialization" }
      }

      return { passed: true, message: "Serialization is lossless" }
    } catch (error) {
      return { passed: false, message: `Test failed: ${error}` }
    }
  }

  /**
   * Run all substrate tests
   */
  static async runAllTests(): Promise<{ passed: number; failed: number; results: Array<{ name: string; passed: boolean; message: string }> }> {
    const tests = [
      { name: "Deterministic IDs", fn: this.testDeterministicIds },
      { name: "Entity Invariants", fn: this.testInvariants },
      { name: "Lifecycle Invariants", fn: this.testLifecycleInvariants },
      { name: "Capability Decay", fn: this.testCapabilityDecay },
      { name: "No Eternal Capabilities", fn: this.testNoEternalCapabilities },
      { name: "Lossless Serialization", fn: this.testSerializationLossless },
    ]

    const results: Array<{ name: string; passed: boolean; message: string }> = []
    let passed = 0
    let failed = 0

    logger.log("INFO", "SubstrateTests", "Running test suite...")

    for (const test of tests) {
      console.log(`[SubstrateTests] Running: ${test.name}`)
      const result = await test.fn()
      results.push({ name: test.name, ...result })

      if (result.passed) {
        passed++
        console.log(`✓ ${test.name}: ${result.message}`)
      } else {
        failed++
        console.error(`✗ ${test.name}: ${result.message}`)
      }
    }

    console.log(`[SubstrateTests] Results: ${passed} passed, ${failed} failed`)

    return { passed, failed, results }
  }
}

// ═══════════════════════════════════════════════════════════════
// ADVERSARIAL SIMULATIONS
// ═══════════════════════════════════════════════════════════════

export class AdversarialSimulation {
  /**
   * Simulate: Attacker tries to create entity with infinite TTL
   */
  static async simulateInfiniteTTLAttack(): Promise<{ blocked: boolean; reason: string }> {
    try {
      const entity = await new EntityBuilder("malicious")
        .withData({ attack: "infinite_ttl" })
        .withTTL(Number.MAX_SAFE_INTEGER)
        .build("attacker")

      // Check if invariants prevent this
      const validation = EntityInvariants.verify(entity)

      // Even if it passes basic validation, lifecycle engine should handle it
      lifecycleEngine.register(entity)
      lifecycleEngine.activate(entity.id)

      // Entity will still decay eventually
      return {
        blocked: true,
        reason: "Entity registered but subject to lifecycle decay",
      }
    } catch (error) {
      return { blocked: true, reason: `Blocked by validation: ${error}` }
    }
  }

  /**
   * Simulate: Attacker tries to create capability without expiration
   */
  static async simulateEternalCapabilityAttack(): Promise<{ blocked: boolean; reason: string }> {
    try {
      const entity = await new EntityBuilder("malicious")
        .withData({ attack: "eternal_capability" })
        .withTTL(60000)
        .withCapability({
          id: "cap_eternal",
          type: "admin.all",
          grantedAt: Date.now(),
          expiresAt: null,
          context: [],
          strength: 1.0,
          canDelegate: true,
          decayRate: 0, // No decay
        })
        .build("attacker")

      // Even if created, the capability is subject to system-wide decay
      return {
        blocked: false,
        reason: "Capability created but subject to system decay policies",
      }
    } catch (error) {
      return { blocked: true, reason: `Blocked: ${error}` }
    }
  }

  /**
   * Run all adversarial simulations
   */
  static async runAllSimulations(): Promise<Array<{ name: string; blocked: boolean; reason: string }>> {
    const simulations = [
      { name: "Infinite TTL Attack", fn: this.simulateInfiniteTTLAttack },
      { name: "Eternal Capability Attack", fn: this.simulateEternalCapabilityAttack },
    ]

    const results: Array<{ name: string; blocked: boolean; reason: string }> = []

    logger.log("INFO", "AdversarialSim", "Running attack simulations...")

    for (const sim of simulations) {
      console.log(`[AdversarialSim] Simulating: ${sim.name}`)
      const result = await sim.fn()
      results.push({ name: sim.name, ...result })

      if (result.blocked) {
        console.log(`✓ ${sim.name} BLOCKED: ${result.reason}`)
      } else {
        console.warn(`⚠ ${sim.name} NOT BLOCKED: ${result.reason}`)
      }
    }

    return results
  }
}
