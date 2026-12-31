import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

interface MockRedisState {
  store: Map<string, string>;
  sets: Map<string, Set<string>>;
  handlers: Record<string, (...args: any[]) => void>;
  keysCalls: number;
  flushCalls: number;
  scanCalls: number;
  unlinkCalls: string[][];
  evalCalls: Array<{ script: string; numKeys: number; key: string; token: string }>;
  failCommands: boolean;
  oomCommands: boolean;
  memoryInfo: string;
}

function createMockRedisHarness() {
  const state: MockRedisState = {
    store: new Map(),
    sets: new Map(),
    handlers: {},
    keysCalls: 0,
    flushCalls: 0,
    scanCalls: 0,
    unlinkCalls: [],
    evalCalls: [],
    failCommands: false,
    oomCommands: false,
    memoryInfo: "used_memory:40000000\nmaxmemory:268435456\n",
  };

  const maybeFail = (isWrite = false) => {
    if (state.failCommands) {
      throw new Error("ECONNREFUSED");
    }
    if (isWrite && state.oomCommands) {
      throw new Error("OOM command not allowed when used memory > 'maxmemory'.");
    }
  };

  const matchGlob = (key: string, pattern: string): boolean => {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp(`^${escaped}$`).test(key);
  };

  const mockClient: any = {
    status: "ready",
    on: vi.fn((event: string, cb: (...args: any[]) => void) => {
      state.handlers[event] = cb;
    }),
    get: vi.fn(async (key: string) => {
      maybeFail();
      return state.store.get(key) ?? null;
    }),
    set: vi.fn(async (key: string, val: string, ...args: any[]) => {
      maybeFail(true);
      const hasNx = args.includes("NX");
      if (hasNx && state.store.has(key)) {
        return null;
      }
      state.store.set(key, val);
      return "OK";
    }),
    info: vi.fn(async () => {
      maybeFail();
      return state.memoryInfo;
    }),
    del: vi.fn(async (...keys: string[]) => {
      maybeFail();
      let count = 0;
      for (const k of keys) {
        if (state.store.delete(k)) count += 1;
      }
      return count;
    }),
    unlink: vi.fn(async (...keys: string[]) => {
      maybeFail();
      state.unlinkCalls.push(keys);
      let count = 0;
      for (const k of keys) {
        if (state.store.delete(k)) count += 1;
      }
      return count;
    }),
    scan: vi.fn(async (cursor: string, _matchKw: string, pattern: string, _countKw: string, count: number) => {
      maybeFail();
      state.scanCalls += 1;
      const allMatches = Array.from(state.store.keys()).filter((k) => matchGlob(k, pattern));
      const start = Number(cursor) || 0;
      const chunk = allMatches.slice(start, start + Math.max(1, count));
      const nextCursor = start + chunk.length < allMatches.length ? String(start + chunk.length) : "0";
      return [nextCursor, chunk];
    }),
    incr: vi.fn(async (key: string) => {
      maybeFail();
      const next = Number(state.store.get(key) || "0") + 1;
      state.store.set(key, String(next));
      return next;
    }),
    expire: vi.fn(async () => {
      maybeFail();
      return 1;
    }),
    ttl: vi.fn(async () => {
      maybeFail();
      return 3600;
    }),
    eval: vi.fn(async (script: string, numKeys: number, key: string, token: string) => {
      maybeFail();
      state.evalCalls.push({ script, numKeys, key, token });
      if (state.store.get(key) === token) {
        state.store.delete(key);
        return 1;
      }
      return 0;
    }),
    sadd: vi.fn(async (key: string, ...members: string[]) => {
      maybeFail();
      let set = state.sets.get(key);
      if (!set) {
        set = new Set();
        state.sets.set(key, set);
      }
      let added = 0;
      for (const m of members) {
        if (!set.has(m)) {
          set.add(m);
          added += 1;
        }
      }
      return added;
    }),
    spop: vi.fn(async (key: string, count: number = 1) => {
      maybeFail();
      const set = state.sets.get(key);
      if (!set || set.size === 0) return [];
      const popped = Array.from(set).slice(0, count);
      for (const item of popped) set.delete(item);
      return popped;
    }),
    pipeline: vi.fn(() => {
      const ops: Array<() => Promise<any>> = [];
      const pipe = {
        sadd: (key: string, ...members: string[]) => {
          ops.push(() => mockClient.sadd(key, ...members));
          return pipe;
        },
        expire: (key: string, ttl: number) => {
          ops.push(() => mockClient.expire(key, ttl));
          return pipe;
        },
        exec: async () => {
          const results = [];
          for (const op of ops) {
            results.push([null, await op()]);
          }
          return results;
        },
      };
      return pipe;
    }),
    keys: vi.fn(async () => {
      state.keysCalls += 1;
      throw new Error("FORBIDDEN: KEYS must never be called in production");
    }),
    flushall: vi.fn(async () => {
      state.flushCalls += 1;
      throw new Error("FORBIDDEN: FLUSHALL must never be called");
    }),
    flushdb: vi.fn(async () => {
      state.flushCalls += 1;
      throw new Error("FORBIDDEN: FLUSHDB must never be called");
    }),
  };

  return { state, mockClient };
}

async function loadRedisModule(harness: ReturnType<typeof createMockRedisHarness>) {
  vi.resetModules();
  process.env.REDIS_URL = "redis://127.0.0.1:6379";
  delete process.env.DISABLE_SWR;
  vi.doMock("ioredis", () => ({
    default: vi.fn().mockImplementation(() => harness.mockClient),
  }));
  const mod = await import("../redis");
  harness.state.handlers.ready?.();
  return mod;
}

describe("Redis SWR, Distributed Lock, Anti-Resurrection & SCAN Safety", () => {
  const originalRedisUrl = process.env.REDIS_URL;
  const originalDisableSwr = process.env.DISABLE_SWR;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (originalRedisUrl === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = originalRedisUrl;
    }
    if (originalDisableSwr === undefined) {
      delete process.env.DISABLE_SWR;
    } else {
      process.env.DISABLE_SWR = originalDisableSwr;
    }
    vi.useRealTimers();
  });

  it("applyTtlJitter stays within +/-10% bounds and never returns less than 1", async () => {
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    for (let i = 0; i < 50; i++) {
      const val = redis.applyTtlJitter(100, 0.1);
      expect(val).toBeGreaterThanOrEqual(90);
      expect(val).toBeLessThanOrEqual(110);
    }
    expect(redis.applyTtlJitter(0, 0.1)).toBe(1);
    expect(redis.applyTtlJitter(300, 0)).toBe(300);
  });

  it("serves fresh SWR hit without invoking fetcher, then serves stale immediately while triggering 1 background rebuild", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T10:00:00Z"));
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({ name: "v1" })
      .mockResolvedValueOnce({ name: "v2" });

    // 1. Cold miss -> populates envelope
    const first = await redis.getOrSetSWR("homepage:test", fetcher, {
      softTtlSeconds: 60,
      hardTtlSeconds: 600,
      jitterRatio: 0,
    });
    expect(first).toEqual({ name: "v1" });
    expect(fetcher).toHaveBeenCalledTimes(1);

    // 2. Fresh hit -> zero DB calls
    const second = await redis.getOrSetSWR("homepage:test", fetcher, {
      softTtlSeconds: 60,
      hardTtlSeconds: 600,
      jitterRatio: 0,
    });
    expect(second).toEqual({ name: "v1" });
    expect(fetcher).toHaveBeenCalledTimes(1);

    // 3. Past soft TTL (61s), inside hard TTL (600s) -> returns stale immediately, rebuilds once in background
    vi.advanceTimersByTime(61_000);
    const staleRes = await redis.getOrSetSWR("homepage:test", fetcher, {
      softTtlSeconds: 60,
      hardTtlSeconds: 600,
      jitterRatio: 0,
    });
    expect(staleRes).toEqual({ name: "v1" });

    // Drain async fire-and-forget background rebuild promise chain
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }

    expect(fetcher).toHaveBeenCalledTimes(2);
    const freshAfterRebuild = await redis.getOrSetSWR("homepage:test", fetcher, {
      softTtlSeconds: 60,
      hardTtlSeconds: 600,
      jitterRatio: 0,
    });
    expect(freshAfterRebuild).toEqual({ name: "v2" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("coalesces 10 concurrent cold misses into exactly 1 DB fetch", async () => {
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    let dbCalls = 0;
    const fetcher = async () => {
      dbCalls += 1;
      await new Promise((r) => setTimeout(r, 40));
      return { items: [1, 2, 3], totalCount: 3 };
    };

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        redis.getOrSetSWR("products:cold-key", fetcher, {
          softTtlSeconds: 60,
          hardTtlSeconds: 600,
          jitterRatio: 0,
        })
      )
    );

    expect(dbCalls).toBe(1);
    for (const r of results) {
      expect(r).toEqual({ items: [1, 2, 3], totalCount: 3 });
    }
  });

  it("releases distributed lock only if caller still owns the token (Lua owner safety)", async () => {
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    const lockA = await redis.acquireRedisLock("lock:item:1", 1000);
    expect(lockA.acquired).toBe(true);

    // Simulate lock expiry and new owner B acquiring the same lock
    harness.state.store.set("lock:item:1", "owner-b-token");

    // Expired owner A tries to release -> Lua compare fails, owner B's lock stays intact
    const releasedByA = await redis.releaseRedisLock("lock:item:1", lockA.token, "redis");
    expect(releasedByA).toBe(false);
    expect(harness.state.store.get("lock:item:1")).toBe("owner-b-token");
    expect(harness.state.evalCalls.length).toBe(1);

    // Owner B releases -> succeeds
    const releasedByB = await redis.releaseRedisLock("lock:item:1", "owner-b-token", "redis");
    expect(releasedByB).toBe(true);
    expect(harness.state.store.has("lock:item:1")).toBe(false);
  });

  it("preserves old stale data when background rebuild fails or fails validate()", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T10:00:00Z"));
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    const initialFetcher = vi.fn().mockResolvedValue([{ id: "helmet-1" }]);
    await redis.getOrSetSWR("category:tree", initialFetcher, {
      softTtlSeconds: 60,
      hardTtlSeconds: 600,
      jitterRatio: 0,
      validate: (arr) => Array.isArray(arr) && arr.length > 0,
    });

    vi.advanceTimersByTime(65_000);

    // Failure case
    const failingFetcher = vi.fn().mockRejectedValue(new Error("Mongo timeout"));
    expect(
      await redis.getOrSetSWR("category:tree", failingFetcher, {
        softTtlSeconds: 60,
        hardTtlSeconds: 600,
        jitterRatio: 0,
        validate: (arr) => Array.isArray(arr) && arr.length > 0,
      })
    ).toEqual([{ id: "helmet-1" }]);
    await Promise.resolve();
    await Promise.resolve();
    expect(await redis.getCache("category:tree")).toEqual([{ id: "helmet-1" }]);

    // Empty invalid payload case
    const emptyFetcher = vi.fn().mockResolvedValue([]);
    expect(
      await redis.getOrSetSWR("category:tree", emptyFetcher, {
        softTtlSeconds: 60,
        hardTtlSeconds: 600,
        jitterRatio: 0,
        validate: (arr) => Array.isArray(arr) && arr.length > 0,
      })
    ).toEqual([{ id: "helmet-1" }]);
    await Promise.resolve();
    await Promise.resolve();
    expect(await redis.getCache("category:tree")).toEqual([{ id: "helmet-1" }]);
  });

  it("discards stale rebuild writes (including negative sentinel) when namespace version bumps mid-rebuild", async () => {
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    let finishFetch: ((val: any) => void) | null = null;
    const slowMissingFetcher = () =>
      new Promise<any>((resolve) => {
        finishFetch = resolve;
      });

    const pending = redis.getOrSetSWR("product_slug_v7_new-helmet", slowMissingFetcher, {
      softTtlSeconds: 60,
      hardTtlSeconds: 600,
      namespace: "product",
      negativeTtlSeconds: 90,
      jitterRatio: 0,
    });

    // Drain microtasks until fetcher has started and captured namespace version "0"
    for (let i = 0; i < 20 && !finishFetch; i++) {
      await Promise.resolve();
    }
    expect(finishFetch).not.toBeNull();
    await redis.bumpCacheVersion("product");
    finishFetch!(null);
    await pending;

    // Because version bumped mid-rebuild, negative sentinel MUST NOT be stored
    expect(harness.state.store.has("product_slug_v7_new-helmet")).toBe(false);
  });

  it("caches non-existent slugs as negative sentinel, returns null without hitting DB, and clears on deleteCache", async () => {
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    const fetcher = vi.fn().mockResolvedValue(null);
    expect(
      await redis.getOrSetSWR("product_slug_v7_ghost", fetcher, {
        softTtlSeconds: 60,
        hardTtlSeconds: 600,
        negativeTtlSeconds: 90,
        jitterRatio: 0,
      })
    ).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Subsequent read hits negative sentinel (0 extra DB calls)
    expect(
      await redis.getOrSetSWR("product_slug_v7_ghost", fetcher, {
        softTtlSeconds: 60,
        hardTtlSeconds: 600,
        negativeTtlSeconds: 90,
        jitterRatio: 0,
      })
    ).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await redis.getCache("product_slug_v7_ghost")).toBeNull();

    // Admin creates product -> deleteCache removes sentinel
    await redis.deleteCache("product_slug_v7_ghost");
    fetcher.mockResolvedValueOnce({ _id: "p1", slug: "ghost" });
    expect(
      await redis.getOrSetSWR("product_slug_v7_ghost", fetcher, {
        softTtlSeconds: 60,
        hardTtlSeconds: 600,
        negativeTtlSeconds: 90,
        jitterRatio: 0,
      })
    ).toEqual({ _id: "p1", slug: "ghost" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("falls back safely when Redis fails and preserves auth safety keys on reconnect", async () => {
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    harness.state.failCommands = true;
    await redis.setCache("blacklist:tok1", { revoked: true }, 600);
    await redis.setCache("bl_jti_2", { revoked: true }, 600);
    await redis.setCache("grace_rt_3", { user: "u1" }, 600);
    await redis.setCache("products_page_1", { items: ["old"] }, 600);

    const fetcher = vi.fn().mockResolvedValue({ ok: true });
    const val = await redis.getOrSetSWR("fallback:key", fetcher, {
      softTtlSeconds: 60,
      hardTtlSeconds: 300,
      jitterRatio: 0,
    });
    expect(val).toEqual({ ok: true });

    // Reconnect Redis -> ready handler clears catalog fallback memory but keeps auth safety markers
    harness.state.failCommands = false;
    harness.state.handlers.ready?.();
    harness.state.failCommands = true;

    expect(await redis.getCache("blacklist:tok1")).toEqual({ revoked: true });
    expect(await redis.getCache("bl_jti_2")).toEqual({ revoked: true });
    expect(await redis.getCache("grace_rt_3")).toEqual({ user: "u1" });
    expect(await redis.getCache("products_page_1")).toBeNull();
  });

  it("uses SCAN + UNLINK and NEVER calls KEYS/FLUSHALL/FLUSHDB across all cache clear helpers", async () => {
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    const seededKeys = [
      "products_v28_1",
      "product_slug_v7_abc",
      "aggs_helmets",
      "brands_all_v7_false",
      "brand_detail_axor",
      "blog_list_1",
      "reviews_1",
      "url_redirect_old",
      "search_trending_v1",
      "catalog_search_vocab_v1",
      "blacklist:keep_me",
    ];
    for (const k of seededKeys) {
      harness.state.store.set(k, JSON.stringify({ k }));
    }

    await redis.clearProductCaches(false);
    await redis.clearBrandCaches();
    await redis.clearBlogCaches();
    await redis.clearReviewCaches();
    await redis.clearUrlRedirectCaches();

    expect(harness.state.keysCalls).toBe(0);
    expect(harness.state.flushCalls).toBe(0);
    expect(harness.state.scanCalls).toBeGreaterThan(0);
    expect(harness.state.unlinkCalls.length).toBeGreaterThan(0);

    for (const k of seededKeys) {
      if (k === "blacklist:keep_me") {
        expect(harness.state.store.has(k)).toBe(true);
      } else {
        expect(harness.state.store.has(k)).toBe(false);
      }
    }
  });

  it("respects DISABLE_SWR=true kill-switch and preserves original cold-miss errors", async () => {
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    // Cold-miss error preserved verbatim
    class CustomNotFound extends Error {
      status = 404;
    }
    await expect(
      redis.getOrSetSWR(
        "product:missing-throw",
        async () => {
          throw new CustomNotFound("Product not found");
        },
        { softTtlSeconds: 60, hardTtlSeconds: 600 }
      )
    ).rejects.toBeInstanceOf(CustomNotFound);

    // Kill-switch bypasses SWR envelope
    process.env.DISABLE_SWR = "true";
    const plainFetcher = vi.fn().mockResolvedValue({ plain: true });
    expect(
      await redis.getOrSetSWR("plain:key", plainFetcher, {
        softTtlSeconds: 60,
        hardTtlSeconds: 600,
        jitterRatio: 0,
      })
    ).toEqual({ plain: true });
    const rawStored = JSON.parse(harness.state.store.get("plain:key") || "{}");
    expect(rawStored.__swr).toBeUndefined();
    expect(rawStored).toEqual({ plain: true });
  });

  it("records and pops dirty targets cleanly for event-based worker re-warm", async () => {
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);

    await redis.markCacheDirty({
      globalTargets: ["homepage", "brands", "homepage"],
      productSlugs: ["axor-apex", "  ", "axor-apex", "smk-stellar"],
    });

    const consumed = await redis.consumeDirtyCacheTargets();
    expect(consumed.globalTargets.sort()).toEqual(["brands", "homepage"]);
    expect(consumed.productSlugs.sort()).toEqual(["axor-apex", "smk-stellar"]);

    const emptyAgain = await redis.consumeDirtyCacheTargets();
    expect(emptyAgain).toEqual({ globalTargets: [], productSlugs: [] });
  });

  it("pauses non-critical cache writes under Redis >=70% memory pressure or OOM without dropping auth keys", async () => {
    const harness = createMockRedisHarness();
    // Simulate 80% used (214 MB / 268 MB)
    harness.state.memoryInfo = "used_memory:214748364\nmaxmemory:268435456\n";
    const redis = await loadRedisModule(harness);

    // First write triggers async INFO memory probe
    await redis.setCache("products_v28_probe", { a: 1 }, 60);
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }

    // Subsequent catalog write MUST be skipped while auth key STILL succeeds
    await redis.setCache("products_v28_skip", { huge: true }, 60);
    expect(harness.state.store.has("products_v28_skip")).toBe(false);

    await redis.setCache("blacklist:urgent_logout", { revoked: true }, 600);
    expect(harness.state.store.has("blacklist:urgent_logout")).toBe(true);

    // Simulate sudden OOM error on write: must NOT disconnect Redis or crash caller
    const harness2 = createMockRedisHarness();
    const redis2 = await loadRedisModule(harness2);
    harness2.state.oomCommands = true;
    await expect(redis2.setCache("products_v28_oom", { x: 1 }, 60)).resolves.toBeUndefined();
    expect(harness2.state.store.has("products_v28_oom")).toBe(false);

    // Auth key still reaches Redis once OOM clears (because isRedisConnected stayed true!)
    harness2.state.oomCommands = false;
    await redis2.setCache("blacklist:still_online", { revoked: true }, 600);
    expect(harness2.state.store.has("blacklist:still_online")).toBe(true);
  });

  it("keeps singleflight coalescing and negative caching active when DISABLE_SWR=true", async () => {
    const harness = createMockRedisHarness();
    const redis = await loadRedisModule(harness);
    process.env.DISABLE_SWR = "true";

    let dbCalls = 0;
    const fetcher = async () => {
      dbCalls += 1;
      await new Promise((r) => setTimeout(r, 30));
      return { ok: true };
    };

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        redis.getOrSetSWR("swr_off:coalesce", fetcher, {
          softTtlSeconds: 60,
          hardTtlSeconds: 600,
          jitterRatio: 0,
        })
      )
    );
    expect(dbCalls).toBe(1);
    results.forEach((r) => expect(r).toEqual({ ok: true }));
    expect(JSON.parse(harness.state.store.get("swr_off:coalesce") || "{}").__swr).toBeUndefined();

    // Negative cache still blocks repeat DB hits for missing slugs
    const missFetcher = vi.fn().mockResolvedValue(null);
    expect(
      await redis.getOrSetSWR("swr_off:missing", missFetcher, {
        softTtlSeconds: 60,
        hardTtlSeconds: 600,
        negativeTtlSeconds: 90,
        jitterRatio: 0,
      })
    ).toBeNull();
    expect(
      await redis.getOrSetSWR("swr_off:missing", missFetcher, {
        softTtlSeconds: 60,
        hardTtlSeconds: 600,
        negativeTtlSeconds: 90,
        jitterRatio: 0,
      })
    ).toBeNull();
    expect(missFetcher).toHaveBeenCalledTimes(1);
  });
});
