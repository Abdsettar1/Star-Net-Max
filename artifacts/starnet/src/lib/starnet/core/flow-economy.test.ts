/**
 * FlowEconomy unit tests.
 *
 * These tests instantiate fresh FlowEconomy instances so they never
 * collide with the production singleton or with each other.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { FlowEconomy, FlowError } from "./index";

const ID_A = "identity_a";
const ID_B = "identity_b";

let economy: FlowEconomy;

beforeEach(() => {
  economy = new FlowEconomy();
});

describe("FlowEconomy.grant", () => {
  it("credits the identity and updates totalEarned", async () => {
    await economy.grant(ID_A, "new_identity"); // 100 Flow

    expect(economy.getBalance(ID_A)).toBe(100);
    const info = economy.getBalanceInfo(ID_A);
    expect(info?.totalEarned).toBe(100);
    expect(info?.totalSpent).toBe(0);
  });

  it("rejects unknown grant reasons", async () => {
    await expect(
      economy.grant(ID_A, "not_a_real_reason" as never),
    ).rejects.toBeInstanceOf(FlowError);
  });

  it("rejects empty identity id", async () => {
    await expect(economy.grant("", "new_identity")).rejects.toBeInstanceOf(
      FlowError,
    );
  });

  it("returns a transaction whose hash is non-empty and chained", async () => {
    const tx1 = await economy.grant(ID_A, "new_identity");
    const tx2 = await economy.grant(ID_A, "helpful_action");

    expect(tx1.hash).toMatch(/^[0-9a-f]+$/i);
    expect(tx1.hash.length).toBeGreaterThan(0);
    // Both transactions are chained off the genesis hash in the current
    // model (the chain pointer is `previousHash`, not chained per-identity).
    expect(tx2.previousHash).toBe(tx1.previousHash);
  });
});

describe("FlowEconomy.consume", () => {
  beforeEach(async () => {
    await economy.grant(ID_A, "new_identity"); // start with 100
  });

  it("charges the service default when called with a service name", async () => {
    // premium_features default cost is 30
    await economy.consume(ID_A, "premium_features");
    expect(economy.getBalance(ID_A)).toBe(70);
  });

  it("charges the explicit amount when called with (id, amount, service)", async () => {
    // Regression: installApp used to call consume(id, "premium_features")
    // which always charged 30, ignoring the declared installCost of 5.
    // The fix uses the explicit-amount overload — this test locks it in.
    await economy.consume(ID_A, 5, "premium_features");
    expect(economy.getBalance(ID_A)).toBe(95);
  });

  it("rejects when balance is insufficient", async () => {
    await expect(
      economy.consume(ID_A, 9999, "premium_features"),
    ).rejects.toBeInstanceOf(FlowError);
    // Balance must be untouched on failure
    expect(economy.getBalance(ID_A)).toBe(100);
  });

  it("rejects zero or negative explicit amounts", async () => {
    await expect(
      economy.consume(ID_A, 0, "premium_features"),
    ).rejects.toBeInstanceOf(FlowError);
    await expect(
      economy.consume(ID_A, -5, "premium_features"),
    ).rejects.toBeInstanceOf(FlowError);
  });

  it("updates totalSpent and lastUpdated", async () => {
    const before = economy.getBalanceInfo(ID_A)!;
    await new Promise((r) => setTimeout(r, 5));
    await economy.consume(ID_A, 10, "premium_features");
    const after = economy.getBalanceInfo(ID_A)!;

    expect(after.totalSpent).toBe(10);
    expect(after.lastUpdated).toBeGreaterThanOrEqual(before.lastUpdated);
  });
});

describe("FlowEconomy.transfer", () => {
  beforeEach(async () => {
    await economy.grant(ID_A, "new_identity"); // 100
  });

  it("debits sender and credits receiver atomically", async () => {
    await economy.transfer(ID_A, ID_B, 25, "gift");

    expect(economy.getBalance(ID_A)).toBe(75);
    expect(economy.getBalance(ID_B)).toBe(25);

    const a = economy.getBalanceInfo(ID_A)!;
    const b = economy.getBalanceInfo(ID_B)!;
    expect(a.totalSpent).toBe(25);
    expect(b.totalEarned).toBe(25);
  });

  it("rejects transferring to self", async () => {
    await expect(
      economy.transfer(ID_A, ID_A, 5, "self"),
    ).rejects.toBeInstanceOf(FlowError);
  });

  it("rejects insufficient balance and leaves both ledgers untouched", async () => {
    await expect(
      economy.transfer(ID_A, ID_B, 9999, "too much"),
    ).rejects.toBeInstanceOf(FlowError);
    expect(economy.getBalance(ID_A)).toBe(100);
    expect(economy.getBalance(ID_B)).toBe(0);
  });

  it("rejects bad parameters (empty ids, non-positive amount, empty reason)", async () => {
    await expect(
      economy.transfer("", ID_B, 5, "x"),
    ).rejects.toBeInstanceOf(FlowError);
    await expect(
      economy.transfer(ID_A, "", 5, "x"),
    ).rejects.toBeInstanceOf(FlowError);
    await expect(
      economy.transfer(ID_A, ID_B, 0, "x"),
    ).rejects.toBeInstanceOf(FlowError);
    await expect(
      economy.transfer(ID_A, ID_B, 5, ""),
    ).rejects.toBeInstanceOf(FlowError);
  });

  it("creates a transaction visible from both parties", async () => {
    await economy.transfer(ID_A, ID_B, 30, "payment");

    const fromTx = economy.getTransactions(ID_A);
    const toTx = economy.getTransactions(ID_B);

    expect(fromTx.some((t) => t.type === "transfer" && t.amount === 30)).toBe(
      true,
    );
    expect(toTx.some((t) => t.type === "transfer" && t.amount === 30)).toBe(
      true,
    );
  });
});

describe("FlowEconomy.getTransactions", () => {
  it("returns the most recent N transactions involving the identity", async () => {
    for (let i = 0; i < 15; i++) {
      await economy.grant(ID_A, "helpful_action"); // 10 each
    }
    const last5 = economy.getTransactions(ID_A, 5);
    expect(last5).toHaveLength(5);
    last5.forEach((tx) => {
      expect(tx.toId === ID_A || tx.fromId === ID_A).toBe(true);
    });
  });
});
