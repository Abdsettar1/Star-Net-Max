/**
 * Vitest global setup.
 *
 * - Silences the StarNet `Logger` so tests don't flood stdout.
 * - Ensures `globalThis.crypto.subtle` is available for engines that
 *   call into Web Crypto (jsdom provides `crypto.getRandomValues` but
 *   not always `subtle`). Node 20+ exposes it on `node:crypto.webcrypto`.
 * - Replaces the `distributedStorage` IndexedDB-backed layer with an
 *   in-memory map per test so state never leaks between tests, and
 *   clears `localStorage` and `flowEconomy` ledgers in `beforeEach`.
 */

import { beforeEach, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { logger, flowEconomy } from "@/lib/starnet/core";
import { distributedStorage } from "@/lib/starnet/storage/distributed-storage";

if (typeof globalThis.crypto === "undefined" || !globalThis.crypto.subtle) {
  Object.defineProperty(globalThis, "crypto", {
    value: webcrypto,
    configurable: true,
    writable: true,
  });
}

logger.setConsoleEnabled(false);

const memoryStore = new Map<string, unknown>();

beforeEach(() => {
  // Reset the in-memory distributed-storage stand-in.
  memoryStore.clear();
  vi.spyOn(distributedStorage, "getItem").mockImplementation(
    async (key: string) =>
      memoryStore.has(key) ? memoryStore.get(key) : null,
  );
  vi.spyOn(distributedStorage, "setItem").mockImplementation(
    async (key: string, value: unknown) => {
      memoryStore.set(key, value);
    },
  );
  vi.spyOn(distributedStorage, "removeItem").mockImplementation(
    async (key: string) => {
      memoryStore.delete(key);
    },
  );

  // Reset localStorage between tests (jsdom)
  if (typeof window !== "undefined") {
    window.localStorage.clear();
  }

  // Reset the FlowEconomy singleton's internal state between tests so
  // balances and the transaction log don't accumulate across cases.
  type Resettable = {
    ledger: Map<unknown, unknown>;
    transactions: unknown[];
  };
  const internal = flowEconomy as unknown as Resettable;
  internal.ledger.clear();
  internal.transactions.length = 0;
});
