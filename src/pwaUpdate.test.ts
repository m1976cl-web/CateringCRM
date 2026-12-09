import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createUpdateChecker,
  hasPendingPwaUpdate,
  notifyPwaUpdateAvailable,
  onPwaUpdateAvailable,
  resetPwaUpdateFlag,
  shouldAutoReloadForUpdate,
} from "./pwaUpdate";

describe("pwaUpdate", () => {
  beforeEach(() => {
    resetPwaUpdateFlag();
  });

  it("defers auto-reload only while editing a form field", () => {
    expect(shouldAutoReloadForUpdate(null)).toBe(true);
    expect(shouldAutoReloadForUpdate({ tagName: "BODY" })).toBe(true);
    expect(shouldAutoReloadForUpdate({ tagName: "BUTTON" })).toBe(true);
    expect(shouldAutoReloadForUpdate({ tagName: "INPUT" })).toBe(false);
    expect(shouldAutoReloadForUpdate({ tagName: "textarea" })).toBe(false);
    expect(shouldAutoReloadForUpdate({ tagName: "SELECT" })).toBe(false);
    expect(shouldAutoReloadForUpdate({ tagName: "DIV", isContentEditable: true })).toBe(false);
  });

  it("throttles service worker update checks and skips when offline", () => {
    const update = vi.fn(async () => {});
    let currentTime = 100_000;
    let online = false;

    const check = createUpdateChecker(
      { update },
      {
        minIntervalMs: 60_000,
        now: () => currentTime,
        isOnline: () => online,
      },
    );

    check();
    expect(update).not.toHaveBeenCalled();

    online = true;
    check();
    expect(update).toHaveBeenCalledTimes(1);

    currentTime += 30_000;
    check();
    expect(update).toHaveBeenCalledTimes(1);

    currentTime += 30_000;
    check();
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("notifies listeners once when an update is pending", () => {
    const events: string[] = [];
    const unsubscribe = onPwaUpdateAvailable(() => events.push("update"));

    notifyPwaUpdateAvailable();
    notifyPwaUpdateAvailable();

    expect(hasPendingPwaUpdate()).toBe(true);
    expect(events).toHaveLength(1);
    unsubscribe();
  });
});
