import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getCachedHomepageServerData,
  clearServerHomepageCache,
  HomepageServerPayload,
} from "../serverHomepageCache";

describe("getCachedHomepageServerData", () => {
  beforeEach(() => {
    clearServerHomepageCache();
  });

  it("caches valid homepage SSR data in memory and clears on invalidation", async () => {
    const validPayload: HomepageServerPayload = {
      backendProducts: [{ _id: "1", name: "Helmet" }],
      browseGearProducts: [{ _id: "2", name: "Gloves" }],
      storeSettings: { supportEmail: "contact@store4riders.com" },
      homepageConfig: { hero: { title: "Hero" } },
      storeReviews: [{ rating: 5 }],
    };

    const fetcher = vi.fn().mockResolvedValue(validPayload);

    const first = await getCachedHomepageServerData(fetcher);
    const second = await getCachedHomepageServerData(fetcher);

    expect(first).toEqual(validPayload);
    expect(second).toEqual(validPayload);
    expect(fetcher).toHaveBeenCalledTimes(1);

    clearServerHomepageCache();
    await getCachedHomepageServerData(fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not cache empty/fallback payloads when backend is unavailable", async () => {
    const emptyPayload: HomepageServerPayload = {
      backendProducts: [],
      browseGearProducts: [],
      storeSettings: null,
      homepageConfig: null,
      storeReviews: [],
    };
    const validPayload: HomepageServerPayload = {
      backendProducts: [{ _id: "1", name: "Helmet" }],
      browseGearProducts: [],
      storeSettings: null,
      homepageConfig: { hero: { title: "Hero" } },
      storeReviews: [],
    };

    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(emptyPayload)
      .mockResolvedValueOnce(validPayload);

    const first = await getCachedHomepageServerData(fetcher);
    expect(first).toEqual(emptyPayload);

    const second = await getCachedHomepageServerData(fetcher);
    expect(second).toEqual(validPayload);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("keeps homepage SSR data cached for 5 minutes by default before refreshing", async () => {
    vi.useFakeTimers();
    try {
      const validPayload: HomepageServerPayload = {
        backendProducts: [{ _id: "1", name: "Helmet" }],
        browseGearProducts: [],
        storeSettings: null,
        homepageConfig: { hero: { title: "Hero" } },
        storeReviews: [],
      };
      const fetcher = vi.fn().mockResolvedValue(validPayload);

      await getCachedHomepageServerData(fetcher);
      expect(fetcher).toHaveBeenCalledTimes(1);

      // Still warm after 4 minutes (past the previous 60s expiry)
      vi.advanceTimersByTime(4 * 60 * 1000);
      await getCachedHomepageServerData(fetcher);
      expect(fetcher).toHaveBeenCalledTimes(1);

      // Refreshes after full 5-minute TTL expires
      vi.advanceTimersByTime(61 * 1000);
      await getCachedHomepageServerData(fetcher);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not populate stale cache when invalidated while fetcher is in flight", async () => {
    const stalePayload: HomepageServerPayload = {
      backendProducts: [{ _id: "1", name: "Old Helmet" }],
      browseGearProducts: [],
      storeSettings: null,
      homepageConfig: { hero: { title: "Old Hero" } },
      storeReviews: [],
    };
    const freshPayload: HomepageServerPayload = {
      backendProducts: [{ _id: "1", name: "Updated Helmet" }],
      browseGearProducts: [],
      storeSettings: null,
      homepageConfig: { hero: { title: "Updated Hero" } },
      storeReviews: [],
    };

    let resolveFirstFetch!: (payload: HomepageServerPayload) => void;
    const firstFetchPromise = new Promise<HomepageServerPayload>((resolve) => {
      resolveFirstFetch = resolve;
    });

    const fetcher = vi
      .fn()
      .mockReturnValueOnce(firstFetchPromise)
      .mockResolvedValueOnce(freshPayload);

    const pendingFirst = getCachedHomepageServerData(fetcher);

    clearServerHomepageCache();

    const freshResult = await getCachedHomepageServerData(fetcher);
    expect(freshResult).toEqual(freshPayload);

    resolveFirstFetch(stalePayload);
    expect(await pendingFirst).toEqual(stalePayload);

    const cachedAfterStaleSettled = await getCachedHomepageServerData(fetcher);
    expect(cachedAfterStaleSettled).toEqual(freshPayload);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("serves stale valid homepage immediately after soft TTL while refreshing once in background", async () => {
    vi.useFakeTimers();
    try {
      const oldPayload: HomepageServerPayload = {
        backendProducts: [{ _id: "1", name: "Old Helmet" }],
        browseGearProducts: [],
        homepageConfig: { hero: { title: "Old Hero" } },
        storeReviews: [],
      };
      const newPayload: HomepageServerPayload = {
        backendProducts: [{ _id: "2", name: "New Helmet" }],
        browseGearProducts: [],
        homepageConfig: { hero: { title: "New Hero" } },
        storeReviews: [],
      };
      const fetcher = vi
        .fn()
        .mockResolvedValueOnce(oldPayload)
        .mockResolvedValueOnce(newPayload);

      expect(await getCachedHomepageServerData(fetcher)).toEqual(oldPayload);
      expect(fetcher).toHaveBeenCalledTimes(1);

      // Advance past 5-min soft TTL, still within 60-min hard TTL
      vi.advanceTimersByTime(5 * 60 * 1000 + 1000);

      // 10 concurrent stale visitors all get old valid data instantly, with only 1 background refresh
      const staleResults = await Promise.all(
        Array.from({ length: 10 }, () => getCachedHomepageServerData(fetcher))
      );
      staleResults.forEach((res) => expect(res).toEqual(oldPayload));
      expect(fetcher).toHaveBeenCalledTimes(2);

      // Drain microtasks so background refresh commits
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(await getCachedHomepageServerData(fetcher)).toEqual(newPayload);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("preserves old valid homepage on failed or empty background refresh and backs off", async () => {
    vi.useFakeTimers();
    try {
      const validPayload: HomepageServerPayload = {
        backendProducts: [{ _id: "1", name: "Good Helmet" }],
        browseGearProducts: [],
        homepageConfig: { hero: { title: "Good Hero" } },
        storeReviews: [],
      };
      const emptyPayload: HomepageServerPayload = {
        backendProducts: [],
        browseGearProducts: [],
        homepageConfig: null,
        storeReviews: [],
      };

      const fetcher = vi
        .fn()
        .mockResolvedValueOnce(validPayload)
        .mockRejectedValueOnce(new Error("Backend down"))
        .mockResolvedValueOnce(emptyPayload);

      await getCachedHomepageServerData(fetcher, {
        softTtlMs: 5000,
        hardTtlMs: 60000,
        retryCooldownMs: 30000,
      });

      // Stale hit triggers failing background refresh -> old data preserved, no unhandled rejection
      vi.advanceTimersByTime(6000);
      expect(
        await getCachedHomepageServerData(fetcher, {
          softTtlMs: 5000,
          hardTtlMs: 60000,
          retryCooldownMs: 30000,
        })
      ).toEqual(validPayload);
      await Promise.resolve();
      await Promise.resolve();

      // Within 30s failure backoff -> does NOT hammer failing backend
      vi.advanceTimersByTime(5000);
      expect(
        await getCachedHomepageServerData(fetcher, {
          softTtlMs: 5000,
          hardTtlMs: 60000,
          retryCooldownMs: 30000,
        })
      ).toEqual(validPayload);
      expect(fetcher).toHaveBeenCalledTimes(2);

      // After cooldown expires, empty payload still does NOT overwrite valid stale cache
      vi.advanceTimersByTime(30000);
      expect(
        await getCachedHomepageServerData(fetcher, {
          softTtlMs: 5000,
          hardTtlMs: 60000,
          retryCooldownMs: 30000,
        })
      ).toEqual(validPayload);
      await Promise.resolve();
      await Promise.resolve();
      expect(fetcher).toHaveBeenCalledTimes(3);
      expect(
        await getCachedHomepageServerData(fetcher, {
          softTtlMs: 5000,
          hardTtlMs: 60000,
          retryCooldownMs: 30000,
        })
      ).toEqual(validPayload);
    } finally {
      vi.useRealTimers();
    }
  });

  it("discards stale background refresh if invalidated mid-flight", async () => {
    vi.useFakeTimers();
    try {
      const oldPayload: HomepageServerPayload = {
        backendProducts: [{ _id: "1", name: "Old" }],
        browseGearProducts: [],
        homepageConfig: { hero: { title: "Old" } },
        storeReviews: [],
      };
      const freshAfterEdit: HomepageServerPayload = {
        backendProducts: [{ _id: "2", name: "Fresh Admin Edit" }],
        browseGearProducts: [],
        homepageConfig: { hero: { title: "Fresh" } },
        storeReviews: [],
      };

      let resolveBg!: (payload: HomepageServerPayload) => void;
      const bgPromise = new Promise<HomepageServerPayload>((resolve) => {
        resolveBg = resolve;
      });

      const fetcher = vi
        .fn()
        .mockResolvedValueOnce(oldPayload)
        .mockReturnValueOnce(bgPromise)
        .mockResolvedValueOnce(freshAfterEdit);

      await getCachedHomepageServerData(fetcher, { softTtlMs: 5000, hardTtlMs: 60000 });
      vi.advanceTimersByTime(6000);
      expect(await getCachedHomepageServerData(fetcher, { softTtlMs: 5000, hardTtlMs: 60000 })).toEqual(oldPayload);

      // Admin edits homepage while background refresh is still running
      clearServerHomepageCache();
      expect(await getCachedHomepageServerData(fetcher, { softTtlMs: 5000, hardTtlMs: 60000 })).toEqual(freshAfterEdit);

      // Old background refresh finally resolves -> must NOT overwrite freshAfterEdit
      resolveBg(oldPayload);
      await Promise.resolve();
      await Promise.resolve();

      expect(await getCachedHomepageServerData(fetcher, { softTtlMs: 5000, hardTtlMs: 60000 })).toEqual(freshAfterEdit);
    } finally {
      vi.useRealTimers();
    }
  });
});
