const DEFAULT_HOMEPAGE_SOFT_TTL_MS = 5 * 60 * 1000;
const DEFAULT_HOMEPAGE_HARD_TTL_MS = 60 * 60 * 1000;
const DEFAULT_RETRY_COOLDOWN_MS = 30 * 1000;

export interface HomepageServerPayload {
  backendProducts: any[];
  browseGearProducts: any[];
  touringGearProducts?: any[];
  storeSettings?: any;
  homepageConfig: any;
  storeReviews: any[];
}

export interface HomepageCacheOptions {
  softTtlMs?: number;
  hardTtlMs?: number;
  retryCooldownMs?: number;
}

interface HomepageCacheEntry {
  data: HomepageServerPayload;
  freshUntil: number;
  staleUntil: number;
}

interface HomepageCacheState {
  cachedEntry: HomepageCacheEntry | null;
  inFlightPromise: Promise<HomepageServerPayload> | null;
  generation: number;
  nextRefreshAt: number;
}

const GLOBAL_HOMEPAGE_CACHE_KEY = Symbol.for("store4riders.serverHomepageCache");

function getHomepageCacheState(): HomepageCacheState {
  const g = globalThis as Record<symbol, HomepageCacheState | undefined>;
  if (!g[GLOBAL_HOMEPAGE_CACHE_KEY]) {
    g[GLOBAL_HOMEPAGE_CACHE_KEY] = {
      cachedEntry: null,
      inFlightPromise: null,
      generation: 0,
      nextRefreshAt: 0,
    };
  }
  return g[GLOBAL_HOMEPAGE_CACHE_KEY];
}

function isValidHomepagePayload(data: HomepageServerPayload | null | undefined): data is HomepageServerPayload {
  if (!data || typeof data !== "object") return false;
  const hasProducts = Array.isArray(data.backendProducts) && data.backendProducts.length > 0;
  const hasConfig = Boolean(data.homepageConfig);
  return hasProducts && hasConfig;
}

function startSingleflightFetch(
  state: HomepageCacheState,
  fetcher: () => Promise<HomepageServerPayload>,
  softTtlMs: number,
  hardTtlMs: number,
  retryCooldownMs: number
): Promise<HomepageServerPayload> {
  if (state.inFlightPromise) {
    return state.inFlightPromise;
  }

  const requestGeneration = state.generation;
  const effectiveHardTtlMs = Math.max(softTtlMs + 1000, hardTtlMs);
  let settled = false;
  let promise: Promise<HomepageServerPayload> | null = null;

  promise = (async () => {
    try {
      const data = await fetcher();
      if (state.generation === requestGeneration) {
        if (isValidHomepagePayload(data)) {
          const updatedAt = Date.now();
          state.cachedEntry = {
            data,
            freshUntil: updatedAt + softTtlMs,
            staleUntil: updatedAt + effectiveHardTtlMs,
          };
          state.nextRefreshAt = 0;
        } else {
          // Never overwrite valid stale data with empty/partial payloads; back off briefly
          state.nextRefreshAt = Date.now() + retryCooldownMs;
        }
      }
      return data;
    } catch (err) {
      if (state.generation === requestGeneration) {
        state.nextRefreshAt = Date.now() + retryCooldownMs;
      }
      throw err;
    } finally {
      settled = true;
      if (promise && state.inFlightPromise === promise) {
        state.inFlightPromise = null;
      }
    }
  })();

  if (!settled) {
    state.inFlightPromise = promise;
  }
  return promise;
}

/**
 * Serves homepage SSR data from an in-memory Stale-While-Revalidate cache:
 * - Fresh hit (< 5 min): returned immediately with zero backend calls.
 * - Stale hit (5 min - 60 min): returned immediately while 1 singleflight background refresh updates it.
 * - Hard miss / after admin invalidation: coalesced singleflight fetch (never caches empty/failed payloads).
 */
export async function getCachedHomepageServerData(
  fetcher: () => Promise<HomepageServerPayload>,
  ttlOrOptions: number | HomepageCacheOptions = DEFAULT_HOMEPAGE_SOFT_TTL_MS
): Promise<HomepageServerPayload> {
  const options: HomepageCacheOptions =
    typeof ttlOrOptions === "number" ? { softTtlMs: ttlOrOptions } : ttlOrOptions;
  const softTtlMs = options.softTtlMs ?? DEFAULT_HOMEPAGE_SOFT_TTL_MS;
  const hardTtlMs = options.hardTtlMs ?? DEFAULT_HOMEPAGE_HARD_TTL_MS;
  const retryCooldownMs = options.retryCooldownMs ?? DEFAULT_RETRY_COOLDOWN_MS;

  const state = getHomepageCacheState();
  const now = Date.now();

  if (state.cachedEntry) {
    if (now < state.cachedEntry.freshUntil) {
      return state.cachedEntry.data;
    }

    if (now < state.cachedEntry.staleUntil) {
      // Serve stale immediately; trigger at most 1 background refresh (respecting failure backoff)
      if (!state.inFlightPromise && now >= state.nextRefreshAt) {
        const bgPromise = startSingleflightFetch(
          state,
          fetcher,
          softTtlMs,
          hardTtlMs,
          retryCooldownMs
        );
        // Prevent unhandled promise rejection inside detached background refresh
        bgPromise.catch(() => {});
      }
      return state.cachedEntry.data;
    }
  }

  return startSingleflightFetch(state, fetcher, softTtlMs, hardTtlMs, retryCooldownMs);
}

/**
 * Immediately clears the in-memory homepage SSR cache and bumps generation so
 * any in-flight stale refresh cannot resurrect outdated homepage data.
 */
export function clearServerHomepageCache(): void {
  const state = getHomepageCacheState();
  state.generation += 1;
  state.cachedEntry = null;
  state.inFlightPromise = null;
  state.nextRefreshAt = 0;
}
