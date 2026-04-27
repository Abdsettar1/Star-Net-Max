/**
 * AppEngine unit tests.
 *
 * These tests use the production `appRegistry` (which ships with 6
 * built-in Arabic apps) and a fresh AppEngine + FlowEconomy per test.
 * `localStorage` is reset between tests so persistence stays isolated.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { AppEngine, INSTALL_COST, STORAGE_KEY, appRegistry, sandbox } from "./index";
import { flowEconomy } from "../core";

const IDENTITY = "test_identity";
const APP_ID = "secure-messaging";

// Permissions the secure-messaging manifest requires (from the registry):
// ["crypto", "storage", "network", "notifications"]
const ALL_PERMS = ["crypto", "storage", "network", "notifications"] as const;

let engine: AppEngine;

beforeEach(async () => {
  // Fresh state per test
  window.localStorage.clear();
  // Replace the production sandbox terminate/create with quick spies so
  // launchApp / stopApp don't pull in the full sandbox machinery.
  vi.spyOn(sandbox, "createInstance").mockImplementation(async (app) => ({
    id: `inst_${app.manifest.id}`,
    appId: app.manifest.id,
    startedAt: Date.now(),
    state: {},
    resources: { cpuUsage: 0, memoryUsage: 0, networkUsage: 0 },
  }));
  vi.spyOn(sandbox, "terminateInstance").mockResolvedValue();

  engine = new AppEngine();

  // Give the test identity 200 Flow so installs succeed.
  await flowEconomy.grant(IDENTITY, "new_identity"); // +100
  await flowEconomy.grant(IDENTITY, "new_identity"); // +100 -> 200
});

describe("AppEngine.installApp", () => {
  it("rejects unknown app ids", async () => {
    await expect(
      engine.installApp("not-a-real-app", [...ALL_PERMS], IDENTITY),
    ).rejects.toThrow(/غير موجود/);
  });

  it("rejects when a required permission is missing", async () => {
    // 'storage' and 'crypto' are mandatory. Drop 'crypto'.
    const without = [...ALL_PERMS].filter((p) => p !== "crypto");
    await expect(
      engine.installApp(APP_ID, without, IDENTITY),
    ).rejects.toThrow(/صلاحية/);
  });

  it("charges exactly INSTALL_COST Flow (regression: was charging 30 default)", async () => {
    const before = flowEconomy.getBalance(IDENTITY);
    await engine.installApp(APP_ID, [...ALL_PERMS], IDENTITY);
    const after = flowEconomy.getBalance(IDENTITY);

    expect(before - after).toBe(INSTALL_COST);
  });

  it("rejects when balance is below INSTALL_COST", async () => {
    const poor = "broke_user";
    await expect(
      engine.installApp(APP_ID, [...ALL_PERMS], poor),
    ).rejects.toThrow(/رصيد غير كافٍ/);
  });

  it("records the granted/denied permission split correctly", async () => {
    // Drop 'notifications' (optional)
    const partial = [...ALL_PERMS].filter((p) => p !== "notifications");
    const installed = await engine.installApp(APP_ID, partial, IDENTITY);

    expect(installed.permissions.granted).toEqual(partial);
    expect(installed.permissions.denied).toEqual(["notifications"]);
  });

  it("rejects double-install of the same app", async () => {
    await engine.installApp(APP_ID, [...ALL_PERMS], IDENTITY);
    await expect(
      engine.installApp(APP_ID, [...ALL_PERMS], IDENTITY),
    ).rejects.toThrow(/مثبت مسبقاً/);
  });

  it("persists the installed-apps list to localStorage", async () => {
    await engine.installApp(APP_ID, [...ALL_PERMS], IDENTITY);
    const raw = window.localStorage.getItem(STORAGE_KEY);
    expect(raw).toBeTruthy();
    const list = JSON.parse(raw!);
    expect(Array.isArray(list)).toBe(true);
    expect(list).toHaveLength(1);
    expect(list[0].manifest.id).toBe(APP_ID);
  });
});

describe("AppEngine.suspend / reactivate", () => {
  beforeEach(async () => {
    await engine.installApp(APP_ID, [...ALL_PERMS], IDENTITY);
  });

  it("suspendApp blocks subsequent launchApp calls", async () => {
    await engine.suspendApp(APP_ID, "policy violation");
    expect(engine.getInstalledApp(APP_ID)?.status).toBe("suspended");
    await expect(engine.launchApp(APP_ID)).rejects.toThrow(/معلق/);
  });

  it("reactivateApp restores launchability", async () => {
    await engine.suspendApp(APP_ID, "test");
    const reactivated = await engine.reactivateApp(APP_ID);
    expect(reactivated).toBe(true);
    expect(engine.getInstalledApp(APP_ID)?.status).toBe("installed");

    const inst = await engine.launchApp(APP_ID);
    expect(inst.appId).toBe(APP_ID);
    expect(engine.isRunning(APP_ID)).toBe(true);
  });

  it("reactivateApp on a non-suspended app is a no-op returning false", async () => {
    const result = await engine.reactivateApp(APP_ID);
    expect(result).toBe(false);
  });
});

describe("AppEngine.launch / stop", () => {
  beforeEach(async () => {
    await engine.installApp(APP_ID, [...ALL_PERMS], IDENTITY);
  });

  it("launchApp returns the same instance on repeat calls", async () => {
    const a = await engine.launchApp(APP_ID);
    const b = await engine.launchApp(APP_ID);
    expect(a.id).toBe(b.id);
    expect(engine.getRunningApps()).toHaveLength(1);
  });

  it("stopApp removes the running instance and reverts status to 'installed'", async () => {
    await engine.launchApp(APP_ID);
    await engine.stopApp(APP_ID);
    expect(engine.isRunning(APP_ID)).toBe(false);
    expect(engine.getInstalledApp(APP_ID)?.status).toBe("installed");
  });
});

describe("AppEngine.updatePermissions", () => {
  it("returns null for an uninstalled app", async () => {
    const result = await engine.updatePermissions(APP_ID, [...ALL_PERMS]);
    expect(result).toBeNull();
  });

  it("updates the granted/denied split and persists", async () => {
    await engine.installApp(APP_ID, [...ALL_PERMS], IDENTITY);

    const next = ["crypto", "storage"] as const;
    const updated = await engine.updatePermissions(APP_ID, [...next]);

    expect(updated?.permissions.granted).toEqual([...next]);
    expect(updated?.permissions.denied.sort()).toEqual(
      ["network", "notifications"].sort(),
    );

    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
    expect(raw[0].permissions.granted).toEqual([...next]);
  });
});

describe("AppEngine.uninstallApp", () => {
  beforeEach(async () => {
    await engine.installApp(APP_ID, [...ALL_PERMS], IDENTITY);
  });

  it("removes the app from the catalogue and clears its scoped storage", async () => {
    window.localStorage.setItem(`starnet_app_${APP_ID}_pref`, "x");
    window.localStorage.setItem(`starnet_app_${APP_ID}_data`, "y");
    window.localStorage.setItem(`unrelated_key`, "z");

    await engine.uninstallApp(APP_ID);

    expect(engine.isInstalled(APP_ID)).toBe(false);
    expect(window.localStorage.getItem(`starnet_app_${APP_ID}_pref`)).toBeNull();
    expect(window.localStorage.getItem(`starnet_app_${APP_ID}_data`)).toBeNull();
    expect(window.localStorage.getItem("unrelated_key")).toBe("z");
  });

  it("stops a running app before uninstalling", async () => {
    await engine.launchApp(APP_ID);
    expect(engine.isRunning(APP_ID)).toBe(true);
    await engine.uninstallApp(APP_ID);
    expect(engine.isRunning(APP_ID)).toBe(false);
  });
});

describe("appRegistry built-in catalogue", () => {
  it("ships with 6 default Arabic apps", () => {
    const all = appRegistry.getAllApps();
    expect(all.length).toBeGreaterThanOrEqual(6);
    const ids = all.map((a) => a.id);
    expect(ids).toContain("secure-messaging");
    expect(ids).toContain("encrypted-storage");
    expect(ids).toContain("flow-wallet");
    expect(ids).toContain("governance-hub");
  });

  it("searchApps matches by Arabic tag", () => {
    const results = appRegistry.searchApps("تشفير");
    expect(results.length).toBeGreaterThan(0);
  });
});
