import crypto from "node:crypto";
import Redis from "ioredis";
import { logger } from "../utils/logger";

const REDIS_URL = process.env.REDIS_URL;

let redisClient: Redis | null = null;
let isRedisConnected = false;

// Ultra-fast in-memory fallback cache with bounded TTL store (used only when Redis is offline)
const MAX_MEMORY_CACHE_SIZE = 500;
const memoryCache = new Map<string, { value: any; expiry: number }>();

// In-process singleflight map so concurrent requests in one Node process share a single DB rebuild
const inFlightRebuilds = new Map<string, Promise<any>>();
const inFlightBackground = new Set<string>();
const inProcessLocks = new Map<string, { token: string; expiry: number }>();

// Concurrency guard for cold DB rebuilds when Redis is unavailable or lock acquisition times out
const MAX_CONCURRENT_COLD_REBUILDS = 10;
let activeColdRebuilds = 0;

// Memory pressure guard for shared 256MB noeviction Redis (protects BullMQ queues & auth blacklists)
const REDIS_MEMORY_PRESSURE_RATIO = 0.7;
const MEMORY_CHECK_INTERVAL_MS = 15_000;
const OOM_BACKOFF_MS = 30_000;
let redisMemoryPressure = false;
let redisMemoryCheckAt = 0;
let redisMemoryCheckInFlight = false;
let redisOomBackoffUntil = 0;

// Sample high-frequency cache.hit logs so disk usage stays lean on production VPS
const CACHE_HIT_LOG_SAMPLE_RATE = 0.05;
const DEFAULT_MAX_CACHE_BYTES = 1.5 * 1024 * 1024; // 1.5 MB default payload cap for 256MB Redis safety
const DEFAULT_LOCK_TTL_MS = 10_000;
const DEFAULT_FETCH_TIMEOUT_MS = 7_000;
const DEFAULT_COLD_WAIT_MS = 1_500;
const SWR_ENVELOPE_VERSION = 1;
const NOT_FOUND_SENTINEL = { __swrNotFound: true } as const;
const LOCK_RELEASE_LUA =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

const DIRTY_GLOBAL_KEY = "s4r:cache:dirty_global";
const DIRTY_SLUGS_KEY = "s4r:cache:dirty_slugs";
const MAX_DIRTY_SLUGS = 100;

export interface SwrEnvelope<T = any> {
  __swr: number;
  data: T;
  freshUntil: number;
  staleUntil: number;
  version?: string;
}

export interface SwrOptions<T = any> {
  /** Soft TTL in seconds: after this elapses, stale data is served immediately while 1 background refresh runs. */
  softTtlSeconds: number;
  /** Hard TTL in seconds: physical Redis expiry after which no stale data remains. */
  hardTtlSeconds: number;
  /** Random jitter ratio (default 0.1 = +/-10%) applied to both soft and hard TTLs. */
  jitterRatio?: number;
  /** Optional invalidation namespace; bumped on admin mutations so stale rebuilds cannot resurrect old data. */
  namespace?: string;
  /** Optional distributed mutex TTL in ms (must exceed fetchTimeoutMs). */
  lockTtlMs?: number;
  /** Optional fetcher timeout in ms. */
  fetchTimeoutMs?: number;
  /** Max time (ms) a cold-miss loser waits for the lock holder before falling back safely. */
  coldWaitMs?: number;
  /** Max serialized JSON bytes allowed into Redis (protects 256MB noeviction Redis). */
  maxBytes?: number;
  /** Validate fetched payload before caching; returning false preserves existing stale data. */
  validate?: (value: T) => boolean;
  /** Cache explicit "not found" responses (fetcher returns null/undefined) for this short TTL (seconds). */
  negativeTtlSeconds?: number;
  /** Optional override for whether the value should be cached when null/undefined without negativeTtlSeconds. */
  allowNull?: boolean;
}

export interface RedisLockOptions {
  ttlMs?: number;
}

function isSwrDisabled(): boolean {
  return process.env.DISABLE_SWR === "true";
}

function isSwrEnvelope<T = any>(value: unknown): value is SwrEnvelope<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as SwrEnvelope).__swr === SWR_ENVELOPE_VERSION &&
    typeof (value as SwrEnvelope).freshUntil === "number" &&
    typeof (value as SwrEnvelope).staleUntil === "number"
  );
}

export function isSwrNotFoundSentinel(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { __swrNotFound?: boolean }).__swrNotFound === true
  );
}

export function applyTtlJitter(seconds: number, jitterRatio: number = 0.1): number {
  const safeBase = Math.max(1, Math.round(seconds));
  const clampedRatio = Math.max(0, Math.min(0.5, jitterRatio));
  if (clampedRatio === 0) return safeBase;
  const delta = safeBase * clampedRatio;
  const randomized = safeBase - delta + Math.random() * (delta * 2);
  return Math.max(1, Math.round(randomized));
}

function isAuthSafetyKey(key: string): boolean {
  return key.startsWith("blacklist:") || key.startsWith("bl_") || key.startsWith("grace_rt_");
}

function isPressureExemptKey(key: string): boolean {
  return (
    isAuthSafetyKey(key) ||
    key.startsWith("lock:") ||
    key.startsWith("cache_ver:") ||
    key.startsWith("reg_otp") ||
    key.startsWith("rate_")
  );
}

function isOomError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || "");
  return /OOM command not allowed/i.test(msg);
}

function refreshRedisMemoryPressureAsync(): void {
  if (!redisClient || !isRedisConnected) return;
  if (typeof (redisClient as any).info !== "function") return;
  const now = Date.now();
  if (now < redisOomBackoffUntil) {
    redisMemoryPressure = true;
    return;
  }
  if (redisMemoryCheckInFlight || now - redisMemoryCheckAt < MEMORY_CHECK_INTERVAL_MS) {
    return;
  }
  redisMemoryCheckInFlight = true;
  redisMemoryCheckAt = now;
  void (redisClient as any)
    .info("memory")
    .then((infoText: unknown) => {
      if (typeof infoText !== "string") return;
      const usedMatch = infoText.match(/used_memory:(\d+)/);
      const maxMatch = infoText.match(/maxmemory:(\d+)/);
      const usedBytes = usedMatch ? Number(usedMatch[1]) : 0;
      const maxBytes = maxMatch ? Number(maxMatch[1]) : 0;
      if (maxBytes > 0 && Number.isFinite(usedBytes)) {
        const ratio = usedBytes / maxBytes;
        const nextPressure = ratio >= REDIS_MEMORY_PRESSURE_RATIO;
        if (nextPressure && !redisMemoryPressure) {
          logger.warn(
            {
              event: "cache.memory_pressure",
              usedBytes,
              maxBytes,
              ratio: Number(ratio.toFixed(3)),
            },
            `[cache.memory_pressure] Redis at ${(ratio * 100).toFixed(1)}% memory; pausing non-critical cache writes`
          );
        }
        redisMemoryPressure = nextPressure;
      } else {
        redisMemoryPressure = false;
      }
    })
    .catch(() => {
      // Non-blocking memory probe failure; keep prior state
    })
    .finally(() => {
      redisMemoryCheckInFlight = false;
    });
}

function shouldSkipWriteForMemoryPressure(key: string): boolean {
  if (isPressureExemptKey(key)) return false;
  refreshRedisMemoryPressureAsync();
  return redisMemoryPressure || Date.now() < redisOomBackoffUntil;
}

function matchesGlobPattern(key: string, pattern: string): boolean {
  if (!pattern.includes("*")) return key === pattern;
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(key);
}

function shouldSampleHitLog(): boolean {
  return Math.random() < CACHE_HIT_LOG_SAMPLE_RATE;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  if (!timeoutMs || timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout after ${timeoutMs}ms (${label})`));
    }, timeoutMs);
    if (typeof timer.unref === "function") timer.unref();
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

const setMemoryCache = (key: string, value: any, ttlSeconds: number) => {
  const now = Date.now();
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  } else if (memoryCache.size >= MAX_MEMORY_CACHE_SIZE) {
    // Evict expired entries first before dropping the oldest live entry
    for (const [k, entry] of memoryCache.entries()) {
      if (now >= entry.expiry) {
        memoryCache.delete(k);
      }
      if (memoryCache.size < MAX_MEMORY_CACHE_SIZE) break;
    }
    if (memoryCache.size >= MAX_MEMORY_CACHE_SIZE) {
      for (const oldestKey of memoryCache.keys()) {
        if (!isAuthSafetyKey(oldestKey)) {
          memoryCache.delete(oldestKey);
          break;
        }
      }
    }
    if (memoryCache.size >= MAX_MEMORY_CACHE_SIZE) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey !== undefined) {
        memoryCache.delete(oldestKey);
      }
    }
  }
  memoryCache.set(key, {
    value,
    expiry: now + Math.max(1, ttlSeconds) * 1000,
  });
};

if (REDIS_URL) {
  try {
    redisClient = new Redis(REDIS_URL, {
      connectTimeout: 5000,       // 5s for reliable remote WAN connections
      commandTimeout: 2000,       // 2s per query over internet
      maxRetriesPerRequest: 1,    // Do not hang on failure
      enableOfflineQueue: false,  // CRITICAL: Do NOT hang API requests when Redis is disconnected!
      retryStrategy: (times) => Math.min(times * 1000, 5000), // Progressive reconnect attempt
    });

    redisClient.on("ready", () => {
      isRedisConnected = true;
      // Release stale catalog/API fallback heap memory on reconnect while preserving
      // any short-lived auth revocation/grace markers written during the Redis blip.
      const now = Date.now();
      for (const [k, entry] of memoryCache.entries()) {
        if (!isAuthSafetyKey(k) || now >= entry.expiry) {
          memoryCache.delete(k);
        }
      }
      (globalThis as any).__hasLoggedRedisOffline = false;
      logger.info("Connected to Redis Cache Engine");
    });

    redisClient.on("close", () => {
      isRedisConnected = false;
    });

    redisClient.on("end", () => {
      isRedisConnected = false;
    });

    redisClient.on("error", (err) => {
      isRedisConnected = false;
      if (!(globalThis as any).__hasLoggedRedisOffline) {
        (globalThis as any).__hasLoggedRedisOffline = true;
        logger.warn(`Redis Offline / Unreachable (${err.message || "Connection refused"}). Using instant Memory Cache fallback.`);
      }
    });
  } catch {
    isRedisConnected = false;
  }
} else {
  logger.info("No REDIS_URL provided. Using ultra-fast in-memory cache engine.");
}

async function rawSet(key: string, value: any, ttlSeconds: number, maxBytes?: number): Promise<boolean> {
  const safeTtl = Math.max(1, Math.round(ttlSeconds));
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return false;
  }
  const byteLen = Buffer.byteLength(serialized, "utf8");
  if (maxBytes && byteLen > maxBytes) {
    logger.warn(
      { event: "cache.skip_oversized", key, bytes: byteLen, maxBytes },
      `Skipped caching oversized payload for ${key}`
    );
    return false;
  }

  if (redisClient && isRedisConnected) {
    if (shouldSkipWriteForMemoryPressure(key)) {
      logger.debug(
        { event: "cache.memory_pressure_skip", key, bytes: byteLen },
        `[cache.memory_pressure_skip] ${key}`
      );
      return false;
    }
    try {
      await redisClient.set(key, serialized, "EX", safeTtl);
      return true;
    } catch (err) {
      if (isOomError(err)) {
        redisMemoryPressure = true;
        redisOomBackoffUntil = Date.now() + OOM_BACKOFF_MS;
        logger.warn(
          { event: "cache.oom_write_skipped", key, bytes: byteLen },
          `[cache.oom_write_skipped] Redis OOM guard activated for ${OOM_BACKOFF_MS}ms`
        );
        return false;
      }
      isRedisConnected = false;
      // Fall back to in-memory cache only if Redis command fails due to disconnect/network
    }
  }
  setMemoryCache(key, value, safeTtl);
  return true;
}

async function rawGet<T = any>(key: string): Promise<T | null> {
  if (redisClient && isRedisConnected) {
    try {
      const data = await redisClient.get(key);
      if (data) {
        return JSON.parse(data) as T;
      }
      return null;
    } catch {
      isRedisConnected = false;
      // Fall back to in-memory cache if Redis command fails
    }
  }

  const mem = memoryCache.get(key);
  if (mem) {
    if (Date.now() < mem.expiry) {
      return mem.value as T;
    }
    memoryCache.delete(key);
  }

  return null;
}

/**
 * Sets a value in cache (Redis if available, otherwise memory).
 */
export const setCache = async (key: string, value: any, ttlSeconds: number = 3600) => {
  await rawSet(key, value, ttlSeconds);
};

/**
 * Gets a value from cache (Redis first when connected so multi-process invalidations are instant;
 * in-memory fallback when Redis is unavailable).
 * Transparently unwraps SWR envelopes so legacy callers continue receiving plain payloads.
 */
export const getCache = async <T = any>(key: string): Promise<T | null> => {
  const entry = await rawGet<any>(key);
  if (entry === null || entry === undefined) return null;
  if (isSwrEnvelope<T>(entry)) {
    if (Date.now() >= entry.staleUntil || isSwrNotFoundSentinel(entry.data)) {
      return null;
    }
    return entry.data;
  }
  if (isSwrNotFoundSentinel(entry)) {
    return null;
  }
  return entry as T;
};

/**
 * Deletes a key from cache.
 */
export const deleteCache = async (key: string) => {
  memoryCache.delete(key);
  if (redisClient && isRedisConnected) {
    try {
      await redisClient.del(key);
    } catch {
      // Ignore
    }
  }
};

/**
 * Atomically sets a cache key only if it does not already exist (NX).
 * Returns true if the lock/key was acquired, false if it already existed.
 */
export const setCacheIfAbsent = async (key: string, value: any, ttlSeconds: number = 60): Promise<boolean> => {
  if (redisClient && isRedisConnected) {
    try {
      const result = await redisClient.set(key, JSON.stringify(value), "EX", ttlSeconds, "NX");
      return result === "OK";
    } catch {
      isRedisConnected = false;
      // Fall back to in-memory store if Redis command fails
    }
  }

  const existing = memoryCache.get(key);
  if (existing && Date.now() < existing.expiry) {
    return false;
  }
  setMemoryCache(key, value, ttlSeconds);
  return true;
};

/**
 * Atomically increments a counter in cache and ensures a TTL is applied.
 */
export const incrementCacheCounter = async (key: string, ttlSeconds: number): Promise<number> => {
  if (redisClient && isRedisConnected) {
    try {
      const next = await redisClient.incr(key);
      if (next === 1) {
        await redisClient.expire(key, ttlSeconds);
      } else {
        const ttl = await redisClient.ttl(key);
        if (ttl < 0) {
          await redisClient.expire(key, ttlSeconds);
        }
      }
      return next;
    } catch {
      isRedisConnected = false;
      // Fall back to in-memory store if Redis command fails
    }
  }

  const existing = memoryCache.get(key);
  if (existing && Date.now() < existing.expiry) {
    const next = Number(existing.value || 0) + 1;
    existing.value = next;
    return next;
  }
  setMemoryCache(key, 1, ttlSeconds);
  return 1;
};

/**
 * Atomically reads and deletes a cache key so it can only be consumed once.
 */
export const consumeCacheOnce = async <T = any>(key: string): Promise<T | null> => {
  if (redisClient && isRedisConnected) {
    try {
      const results = await redisClient.multi().get(key).del(key).exec();
      const raw = results?.[0]?.[1];
      if (typeof raw === "string") {
        return JSON.parse(raw) as T;
      }
      return null;
    } catch {
      isRedisConnected = false;
      // Fall back to in-memory cache if Redis command fails
    }
  }

  const mem = memoryCache.get(key);
  memoryCache.delete(key);
  if (mem && Date.now() < mem.expiry) {
    return mem.value as T;
  }
  return null;
};

/**
 * Non-blocking pattern delete using cursor-based SCAN + chunked UNLINK (with DEL fallback).
 * NEVER uses blocking KEYS or FLUSHALL/FLUSHDB in production.
 */
export const deleteByPatterns = async (
  patterns: string[],
  exactKeys: string[] = [],
  options: { scanCount?: number; chunkSize?: number } = {}
): Promise<number> => {
  const scanCount = options.scanCount ?? 200;
  const chunkSize = options.chunkSize ?? 100;
  let removed = 0;

  // Clean matching offline memoryCache entries (never removing auth safety keys via broad patterns)
  const memKeysToDelete: string[] = [];
  for (const key of memoryCache.keys()) {
    if (isAuthSafetyKey(key)) continue;
    if (exactKeys.includes(key) || patterns.some((p) => matchesGlobPattern(key, p))) {
      memKeysToDelete.push(key);
    }
  }
  for (const k of memKeysToDelete) {
    memoryCache.delete(k);
    removed += 1;
  }

  if (!redisClient || !isRedisConnected) {
    return removed;
  }

  const unlinkChunk = async (keys: string[]) => {
    for (let i = 0; i < keys.length; i += chunkSize) {
      const slice = keys.slice(i, i + chunkSize);
      if (slice.length === 0) continue;
      if (typeof (redisClient as any).unlink === "function") {
        try {
          await (redisClient as any).unlink(...slice);
          continue;
        } catch {
          // Fallback to DEL if UNLINK is unavailable on an older mock/server
        }
      }
      await redisClient!.del(...slice);
    }
  };

  try {
    const collectedExact = exactKeys.filter(Boolean);
    if (collectedExact.length > 0) {
      await unlinkChunk(collectedExact);
      removed += collectedExact.length;
    }

    for (const pattern of patterns) {
      if (!pattern) continue;
      if (typeof (redisClient as any).scan !== "function") {
        // Strict safety: never fall back to blocking KEYS
        logger.warn({ event: "cache.scan_unavailable", pattern }, "Redis SCAN unavailable; skipped pattern delete");
        continue;
      }

      let cursor = "0";
      let iterations = 0;
      const maxIterations = 500;
      do {
        const res = await (redisClient as any).scan(cursor, "MATCH", pattern, "COUNT", scanCount);
        const nextCursor = String(res?.[0] ?? "0");
        const batch: string[] = Array.isArray(res?.[1]) ? res[1] : [];
        if (batch.length > 0) {
          await unlinkChunk(batch);
          removed += batch.length;
        }
        cursor = nextCursor;
        iterations += 1;
      } while (cursor !== "0" && iterations < maxIterations);
    }
  } catch (err: any) {
    logger.warn({ event: "cache.delete_pattern_error", error: err?.message }, "Pattern cache delete warning");
  }

  return removed;
};

/**
 * Acquires a per-key distributed lock with auto-expiry (NX PX) and unique owner token.
 */
export async function acquireRedisLock(
  lockKey: string,
  ttlMs: number = DEFAULT_LOCK_TTL_MS
): Promise<{ acquired: boolean; token: string; mode: "redis" | "memory" }> {
  const token = crypto.randomUUID();
  const safeTtlMs = Math.max(500, Math.round(ttlMs));

  if (redisClient && isRedisConnected) {
    try {
      const result = await redisClient.set(lockKey, token, "PX", safeTtlMs, "NX");
      return { acquired: result === "OK", token, mode: "redis" };
    } catch {
      isRedisConnected = false;
      // Fall through to in-process lock map
    }
  }

  const now = Date.now();
  const existing = inProcessLocks.get(lockKey);
  if (existing && now < existing.expiry) {
    return { acquired: false, token, mode: "memory" };
  }
  inProcessLocks.set(lockKey, { token, expiry: now + safeTtlMs });
  return { acquired: true, token, mode: "memory" };
}

/**
 * Releases a distributed lock ONLY if the caller still owns it (atomic Lua compare-and-delete).
 */
export async function releaseRedisLock(
  lockKey: string,
  token: string,
  mode: "redis" | "memory" = "redis"
): Promise<boolean> {
  if (mode === "redis" && redisClient && isRedisConnected) {
    try {
      if (typeof (redisClient as any).eval === "function") {
        const res = await (redisClient as any).eval(LOCK_RELEASE_LUA, 1, lockKey, token);
        return Number(res) === 1;
      }
      // Safe fallback if mock lacks eval: compare then delete
      const current = await redisClient.get(lockKey);
      if (current === token) {
        await redisClient.del(lockKey);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  const existing = inProcessLocks.get(lockKey);
  if (existing && existing.token === token) {
    inProcessLocks.delete(lockKey);
    return true;
  }
  return false;
}

/**
 * Runs a callback under a per-key distributed mutex with unique owner token and safe Lua release.
 */
export async function withRedisLock<T>(
  key: string,
  fn: () => Promise<T>,
  options: RedisLockOptions = {}
): Promise<{ acquired: boolean; value?: T }> {
  const lockKey = `lock:${key}`;
  const lock = await acquireRedisLock(lockKey, options.ttlMs ?? DEFAULT_LOCK_TTL_MS);
  if (!lock.acquired) {
    return { acquired: false };
  }
  try {
    const value = await fn();
    return { acquired: true, value };
  } finally {
    await releaseRedisLock(lockKey, lock.token, lock.mode);
  }
}

/**
 * Namespace version tokens prevent slow background SWR rebuilds from overwriting fresh admin mutations.
 */
export async function getCacheVersion(namespace?: string): Promise<string> {
  if (!namespace) return "0";
  const key = `cache_ver:${namespace}`;
  const val = await rawGet<string | number>(key);
  return val !== null && val !== undefined ? String(val) : "0";
}

export async function bumpCacheVersion(namespace: string): Promise<string> {
  if (!namespace) return "0";
  const key = `cache_ver:${namespace}`;
  const next = await incrementCacheCounter(key, 7 * 24 * 3600);
  return String(next);
}

/**
 * Marks global or product-slug keys as dirty so s4r-worker re-warms them asynchronously
 * (naturally coalescing bulk edits / CSV imports into a single debounced pass).
 */
export async function markCacheDirty(opts: {
  globalTargets?: Array<"homepage" | "categories" | "brands" | "settings" | "listings">;
  productSlugs?: string[];
}): Promise<void> {
  if (!redisClient || !isRedisConnected) return;
  try {
    const pipe = typeof (redisClient as any).pipeline === "function" ? (redisClient as any).pipeline() : null;
    const targets = opts.globalTargets || [];
    const slugs = (opts.productSlugs || [])
      .map((s) => String(s || "").trim())
      .filter(Boolean)
      .slice(0, MAX_DIRTY_SLUGS);

    if (pipe) {
      if (targets.length > 0 && typeof redisClient.sadd === "function") {
        pipe.sadd(DIRTY_GLOBAL_KEY, ...targets);
        pipe.expire(DIRTY_GLOBAL_KEY, 300);
      }
      if (slugs.length > 0 && typeof redisClient.sadd === "function") {
        pipe.sadd(DIRTY_SLUGS_KEY, ...slugs);
        pipe.expire(DIRTY_SLUGS_KEY, 300);
      }
      await pipe.exec();
    } else if (typeof redisClient.sadd === "function") {
      if (targets.length > 0) {
        await redisClient.sadd(DIRTY_GLOBAL_KEY, ...targets);
        await redisClient.expire(DIRTY_GLOBAL_KEY, 300);
      }
      if (slugs.length > 0) {
        await redisClient.sadd(DIRTY_SLUGS_KEY, ...slugs);
        await redisClient.expire(DIRTY_SLUGS_KEY, 300);
      }
    }
  } catch {
    // Non-blocking best-effort dirty signaling
  }
}

export async function consumeDirtyCacheTargets(): Promise<{
  globalTargets: string[];
  productSlugs: string[];
}> {
  if (!redisClient || !isRedisConnected || typeof (redisClient as any).spop !== "function") {
    return { globalTargets: [], productSlugs: [] };
  }
  try {
    const [globalsRaw, slugsRaw] = await Promise.all([
      (redisClient as any).spop(DIRTY_GLOBAL_KEY, 20),
      (redisClient as any).spop(DIRTY_SLUGS_KEY, MAX_DIRTY_SLUGS),
    ]);
    const normalize = (raw: unknown): string[] => {
      if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === "string" && v.length > 0);
      if (typeof raw === "string" && raw.length > 0) return [raw];
      return [];
    };
    return {
      globalTargets: normalize(globalsRaw),
      productSlugs: normalize(slugsRaw),
    };
  } catch {
    return { globalTargets: [], productSlugs: [] };
  }
}

async function storeSwrValue<T>(
  key: string,
  value: T,
  options: SwrOptions<T>,
  capturedVersion: string
): Promise<boolean> {
  // Anti-resurrection check: drop write (including negative sentinel) if namespace version bumped mid-rebuild
  if (options.namespace) {
    const latestVersion = await getCacheVersion(options.namespace);
    if (latestVersion !== capturedVersion) {
      logger.info(
        { event: "cache.rebuild_discarded_stale_version", key, namespace: options.namespace },
        `Discarded stale cache rebuild for ${key} (version changed)`
      );
      return false;
    }
  }

  if (value === null || value === undefined) {
    if (options.negativeTtlSeconds && options.negativeTtlSeconds > 0) {
      const negTtl = applyTtlJitter(options.negativeTtlSeconds, options.jitterRatio ?? 0.1);
      return rawSet(key, NOT_FOUND_SENTINEL, negTtl, 1024);
    }
    if (!options.allowNull) {
      return false;
    }
  }

  if (options.validate && !options.validate(value)) {
    return false;
  }

  const jitter = options.jitterRatio ?? 0.1;
  const softTtl = applyTtlJitter(options.softTtlSeconds, jitter);
  // When DISABLE_SWR=true, write plain payload (no stale window) while keeping singleflight, lock, negative cache, and memory guard
  if (isSwrDisabled()) {
    return rawSet(key, value, softTtl, options.maxBytes ?? DEFAULT_MAX_CACHE_BYTES);
  }
  const hardTtlRaw = applyTtlJitter(options.hardTtlSeconds, jitter);
  const hardTtl = Math.max(softTtl + 1, hardTtlRaw);
  const now = Date.now();
  const envelope: SwrEnvelope<T> = {
    __swr: SWR_ENVELOPE_VERSION,
    data: value,
    freshUntil: now + softTtl * 1000,
    staleUntil: now + hardTtl * 1000,
    version: capturedVersion,
  };
  return rawSet(key, envelope, hardTtl, options.maxBytes ?? DEFAULT_MAX_CACHE_BYTES);
}

async function runSingleflightRebuild<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: SwrOptions<T>,
  mode: "miss" | "stale_bg"
): Promise<{ ok: boolean; value?: T; error?: unknown }> {
  const existing = inFlightRebuilds.get(key);
  if (existing && mode === "miss") {
    try {
      const val = await existing;
      return { ok: true, value: val };
    } catch (err) {
      return { ok: false, error: err };
    }
  }

  const startedAt = Date.now();
  const capturedVersion = await getCacheVersion(options.namespace);
  const fetchTimeoutMs = options.fetchTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;

  const task = (async () => {
    const value = await withTimeout(fetcher(), fetchTimeoutMs, `cache:${key}`);
    const stored = await storeSwrValue(key, value, options, capturedVersion);
    const durationMs = Date.now() - startedAt;
    logger.info(
      { event: "cache.rebuild", key, mode, durationMs, stored },
      `[cache.rebuild] ${key} (${mode}, ${durationMs}ms, stored=${stored})`
    );
    return value;
  })();

  if (mode === "miss") {
    inFlightRebuilds.set(key, task);
  }

  try {
    const value = await task;
    return { ok: true, value };
  } catch (err: any) {
    const durationMs = Date.now() - startedAt;
    logger.warn(
      { event: "cache.rebuild_failed", key, mode, durationMs, error: err?.message },
      `[cache.rebuild_failed] ${key} (${mode}, ${durationMs}ms): ${err?.message || "unknown error"}`
    );
    return { ok: false, error: err };
  } finally {
    if (mode === "miss" && inFlightRebuilds.get(key) === task) {
      inFlightRebuilds.delete(key);
    }
  }
}

/**
 * Stale-While-Revalidate cache accessor with:
 * - Soft TTL + longer Hard TTL with +/-10% jitter
 * - Per-key distributed rebuild lock (SET NX PX + unique UUID + atomic Lua release)
 * - In-process singleflight coalescing and Redis-down DB concurrency guard
 * - Namespace version guard preventing stale rebuilds from overwriting admin mutations
 * - Negative caching for non-existent records
 * - Kill-switch via DISABLE_SWR=true
 */
export async function getOrSetSWR<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: SwrOptions<T>
): Promise<T> {
  const swrDisabled = isSwrDisabled();
  const now = Date.now();
  const cachedEntry = await rawGet<any>(key);

  // 1. Negative cache hit (non-existent product/slug) — stays active even when DISABLE_SWR=true
  if (isSwrNotFoundSentinel(cachedEntry)) {
    logger.debug({ event: "cache.negative_hit", key }, `[cache.negative_hit] ${key}`);
    return null as unknown as T;
  }

  // 2. SWR envelope hit (fresh or stale; when DISABLE_SWR=true, stale entries fall through to coalesced rebuild)
  if (isSwrEnvelope<T>(cachedEntry)) {
    if (now < cachedEntry.freshUntil) {
      if (shouldSampleHitLog()) {
        logger.debug({ event: "cache.hit", key }, `[cache.hit] ${key}`);
      }
      return cachedEntry.data;
    }

    if (!swrDisabled && now < cachedEntry.staleUntil) {
      const staleAgeMs = now - cachedEntry.freshUntil;
      logger.info({ event: "cache.stale", key, staleAgeMs }, `[cache.stale] ${key} (staleAgeMs=${staleAgeMs})`);

      // Fire-and-forget background rebuild guarded by per-key process flag + distributed mutex
      if (!inFlightBackground.has(key)) {
        inFlightBackground.add(key);
        void (async () => {
          const lockKey = `lock:${key}`;
          const lock = await acquireRedisLock(lockKey, options.lockTtlMs ?? DEFAULT_LOCK_TTL_MS);
          if (!lock.acquired) {
            inFlightBackground.delete(key);
            return;
          }
          try {
            await runSingleflightRebuild(key, fetcher, options, "stale_bg");
          } finally {
            await releaseRedisLock(lockKey, lock.token, lock.mode);
            inFlightBackground.delete(key);
          }
        })().catch(() => {
          inFlightBackground.delete(key);
        });
      }

      return cachedEntry.data;
    }
  } else if (cachedEntry !== null && cachedEntry !== undefined) {
    // Legacy raw cached value written before SWR rollout: serve safely without crashing
    if (shouldSampleHitLog()) {
      logger.debug({ event: "cache.hit_legacy", key }, `[cache.hit_legacy] ${key}`);
    }
    return cachedEntry as T;
  }

  // 3. True Cold Miss: singleflight + distributed mutex so only 1 rebuild hits MongoDB
  logger.info({ event: "cache.miss", key }, `[cache.miss] ${key}`);

  const existingInFlight = inFlightRebuilds.get(key);
  if (existingInFlight) {
    return existingInFlight as Promise<T>;
  }

  const lockKey = `lock:${key}`;
  const lock = await acquireRedisLock(lockKey, options.lockTtlMs ?? DEFAULT_LOCK_TTL_MS);

  if (lock.acquired) {
    try {
      const res = await runSingleflightRebuild(key, fetcher, options, "miss");
      if (res.ok) {
        return res.value as T;
      }
      if (res.error !== undefined) {
        throw res.error;
      }
      throw new Error(`Cache rebuild failed for ${key}`);
    } finally {
      await releaseRedisLock(lockKey, lock.token, lock.mode);
    }
  }

  // Another process holds the rebuild lock: poll briefly with jitter, never hang permanently
  const coldWaitMs = options.coldWaitMs ?? DEFAULT_COLD_WAIT_MS;
  const deadline = Date.now() + coldWaitMs;
  while (Date.now() < deadline) {
    await sleep(50 + Math.floor(Math.random() * 35));
    const retryEntry = await rawGet<any>(key);
    if (isSwrNotFoundSentinel(retryEntry)) {
      return null as unknown as T;
    }
    if (isSwrEnvelope<T>(retryEntry) && Date.now() < retryEntry.staleUntil) {
      return retryEntry.data;
    }
    if (retryEntry !== null && retryEntry !== undefined && !isSwrEnvelope(retryEntry)) {
      return retryEntry as T;
    }
  }

  logger.warn({ event: "cache.lock_timeout", key, waitedMs: coldWaitMs }, `[cache.lock_timeout] ${key}`);

  // Concurrency-capped fallback so DB cannot be overwhelmed during slow rebuild or Redis outage
  if (activeColdRebuilds >= MAX_CONCURRENT_COLD_REBUILDS) {
    throw new Error(`Temporary load protection active while rebuilding cache key ${key}`);
  }
  activeColdRebuilds += 1;
  try {
    return await withTimeout(fetcher(), options.fetchTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS, `fallback:${key}`);
  } finally {
    activeColdRebuilds = Math.max(0, activeColdRebuilds - 1);
  }
}

export const clearProductCaches = async (preserveProductDetails: boolean = false) => {
  await bumpCacheVersion("products");
  if (!preserveProductDetails) {
    await bumpCacheVersion("product");
  }

  const patterns = [
    "products_*",
    ...(preserveProductDetails ? [] : ["product_*"]),
    "aggs_*",
    "cat_slug_*",
    "google_merchant_feed_*",
    "facebook_catalog_feed_*",
    "search_suggest_*",
  ];
  await deleteByPatterns(patterns, ["search_trending_v1", "catalog_search_vocab_v1"]);
};

export const clearBlogCaches = async () => {
  await bumpCacheVersion("blog");
  await deleteByPatterns(["blog_*"]);
};

export const clearBrandCaches = async () => {
  await bumpCacheVersion("brand");
  await deleteByPatterns(["brands_*", "brand_detail_*"]);
  await markCacheDirty({ globalTargets: ["brands"] });
};

export const clearReviewCaches = async () => {
  await bumpCacheVersion("reviews");
  await deleteByPatterns(["reviews_*"]);
};

export const clearUrlRedirectCaches = async () => {
  await bumpCacheVersion("url_redirect");
  await deleteByPatterns(["url_redirect_*"]);
};

export const clearLogisticsPipelineCaches = async () => {
  await deleteByPatterns(["admin_logistics_pipeline_totals_*"]);
};

export { redisClient, isRedisConnected };
