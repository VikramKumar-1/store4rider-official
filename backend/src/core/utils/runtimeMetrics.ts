import { monitorEventLoopDelay } from "node:perf_hooks";

interface RequestSample {
  ts: number;
  routeKey: string;
  statusCode: number;
  durationMs: number;
}

interface SlowDbSample {
  ts: number;
  target: string;
  durationMs: number;
}

export interface CronRunStatus {
  lastRunAt: string | null;
  ok: boolean | null;
  summary: string | null;
}

export interface FlowRouteStats {
  successCount: number;
  clientErrorCount: number;
  serverErrorCount: number;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastStatusCode: number | null;
  totalDurationMs: number;
  totalCount: number;
}

const ONE_HOUR_MS = 60 * 60 * 1000;
const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const MAX_SAMPLES = 2000;
const MAX_SLOW_DB_SAMPLES = 500;
const SLOW_THRESHOLD_MS = 1500;

let eventLoopMonitor: ReturnType<typeof monitorEventLoopDelay> | null = null;
try {
  eventLoopMonitor = monitorEventLoopDelay({ resolution: 20 });
  eventLoopMonitor.enable();
} catch {
  eventLoopMonitor = null;
}

const samples: RequestSample[] = [];
const slowDbSamples: SlowDbSample[] = [];
let inFlightRequests = 0;

const flowStats: Record<string, FlowRouteStats> = {};
const dbTableStats: Record<string, { hits: number; maxMs: number; totalMs: number }> = {};
const guestSyncStats = {
  successRuns: 0,
  failedRuns: 0,
  ordersLinkedCount: 0,
  lastRunAt: null as string | null,
  lastError: null as string | null,
};

interface PendingRouteDelta {
  hits: number;
  err4xx: number;
  err5xx: number;
  maxMs: number;
}

let pendingRedisDelta = {
  req: 0,
  e4: 0,
  e5: 0,
  e429: 0,
  slow: 0,
  routes: new Map<string, PendingRouteDelta>(),
};

let flushTimerStarted = false;
function ensureRedisFlushTimer(): void {
  if (flushTimerStarted || process.env.NODE_ENV === "test") return;
  flushTimerStarted = true;
  const timer = setInterval(() => {
    void flushPendingMetricsToRedis();
  }, 10000);
  if (typeof timer.unref === "function") {
    timer.unref();
  }
}

async function flushPendingMetricsToRedis(): Promise<void> {
  if (
    pendingRedisDelta.req === 0 &&
    pendingRedisDelta.routes.size === 0
  ) {
    return;
  }
  try {
    const { redisClient, isRedisConnected } = await import("../cache/redis");
    if (!redisClient || !isRedisConnected) return;

    const batch = pendingRedisDelta;
    pendingRedisDelta = {
      req: 0,
      e4: 0,
      e5: 0,
      e429: 0,
      slow: 0,
      routes: new Map(),
    };

    const nowSec = Math.floor(Date.now() / 1000);
    const minBucket = Math.floor(nowSec / 60);
    const hourBucket = Math.floor(nowSec / 3600);
    const minKey = `s4r:metrics:m:${minBucket}`;
    const routeKey = `s4r:metrics:r:${hourBucket}`;

    const pipe = redisClient.pipeline();
    if (batch.req > 0) pipe.hincrby(minKey, "req", batch.req);
    if (batch.e4 > 0) pipe.hincrby(minKey, "e4", batch.e4);
    if (batch.e5 > 0) pipe.hincrby(minKey, "e5", batch.e5);
    if (batch.e429 > 0) pipe.hincrby(minKey, "e429", batch.e429);
    if (batch.slow > 0) pipe.hincrby(minKey, "slow", batch.slow);
    pipe.expire(minKey, 1000);

    for (const [route, d] of batch.routes.entries()) {
      if (d.hits > 0) pipe.hincrby(routeKey, `${route}|h`, d.hits);
      if (d.err4xx > 0) pipe.hincrby(routeKey, `${route}|4`, d.err4xx);
      if (d.err5xx > 0) pipe.hincrby(routeKey, `${route}|5`, d.err5xx);
    }
    pipe.expire(routeKey, 3900);

    await Promise.race([
      pipe.exec(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1000)),
    ]);
  } catch {
    // Non-critical: local RAM fallback always remains intact
  }
}

function matchFlowKey(method: string, routeKey: string): string | null {
  const m = method.toUpperCase();
  if (m !== "POST") return null;
  if (routeKey === "POST /cart/items") return "cart_add";
  if (routeKey === "POST /orders") return "order_create";
  if (routeKey === "POST /orders/verify" || routeKey === "POST /orders/verify-payment") return "payment_verify";
  if (routeKey.startsWith("POST /orders/webhook") || routeKey.startsWith("POST /payments/webhook")) return "payment_webhook";
  if (routeKey === "POST /auth/login") return "auth_login";
  if (routeKey === "POST /auth/send-register-otp") return "auth_register_otp";
  if (routeKey === "POST /auth/register") return "auth_register";
  if (routeKey === "POST /auth/forgot-password" || routeKey === "POST /auth/reset-password" || routeKey === "POST /auth/reset-password-otp") return "auth_password_reset";
  return null;
}

const cronRuns: Record<"reconcile30m" | "reconcile2m" | "reconcileEod", CronRunStatus> = {
  reconcile30m: { lastRunAt: null, ok: null, summary: null },
  reconcile2m: { lastRunAt: null, ok: null, summary: null },
  reconcileEod: { lastRunAt: null, ok: null, summary: null },
};

function normalizeRouteKey(method: string, pathname: string): string {
  const clean = pathname
    .replace(/^\/api\/v\d+/, "")
    .replace(/\/[0-9a-f]{24}(?=\/|$)/gi, "/:id")
    .replace(/\/[0-9a-f]{8}-[0-9a-f-]{27}(?=\/|$)/gi, "/:uuid")
    .replace(/\/OD-[A-Z0-9-]+(?=\/|$)/gi, "/:orderRef")
    .replace(/\/\d{4,}(?=\/|$)/g, "/:num");
  return `${method.toUpperCase()} ${clean || "/"}`;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

export const runtimeMetrics = {
  beginRequest(): void {
    inFlightRequests += 1;
  },

  endRequest(method: string, pathname: string, statusCode: number, durationMs: number): void {
    inFlightRequests = Math.max(0, inFlightRequests - 1);
    if (pathname.endsWith("/health")) return;

    const now = Date.now();
    const roundedDuration = Math.max(0, Math.round(durationMs));
    const routeKey = normalizeRouteKey(method, pathname);
    samples.push({
      ts: now,
      routeKey,
      statusCode,
      durationMs: roundedDuration,
    });

    // Queue lightweight 10s batch delta for cross-worker PM2 aggregation
    ensureRedisFlushTimer();
    pendingRedisDelta.req += 1;
    if (statusCode === 429) pendingRedisDelta.e429 += 1;
    if (statusCode >= 500) pendingRedisDelta.e5 += 1;
    else if (statusCode >= 400) pendingRedisDelta.e4 += 1;
    if (roundedDuration >= SLOW_THRESHOLD_MS) pendingRedisDelta.slow += 1;
    if (pendingRedisDelta.routes.size < 120 || pendingRedisDelta.routes.has(routeKey)) {
      let rDelta = pendingRedisDelta.routes.get(routeKey);
      if (!rDelta) {
        rDelta = { hits: 0, err4xx: 0, err5xx: 0, maxMs: 0 };
        pendingRedisDelta.routes.set(routeKey, rDelta);
      }
      rDelta.hits += 1;
      if (statusCode >= 500) rDelta.err5xx += 1;
      else if (statusCode >= 400) rDelta.err4xx += 1;
      if (roundedDuration > rDelta.maxMs) rDelta.maxMs = roundedDuration;
    }

    const flowKey = matchFlowKey(method, routeKey);
    if (flowKey) {
      let bucket = flowStats[flowKey];
      if (!bucket) {
        bucket = {
          successCount: 0,
          clientErrorCount: 0,
          serverErrorCount: 0,
          lastSuccessAt: null,
          lastFailureAt: null,
          lastStatusCode: null,
          totalDurationMs: 0,
          totalCount: 0,
        };
        flowStats[flowKey] = bucket;
      }
      const iso = new Date(now).toISOString();
      bucket.totalCount += 1;
      bucket.totalDurationMs += Math.max(0, Math.round(durationMs));
      bucket.lastStatusCode = statusCode;
      if (statusCode >= 500) {
        bucket.serverErrorCount += 1;
        bucket.lastFailureAt = iso;
      } else if (statusCode >= 400) {
        bucket.clientErrorCount += 1;
        bucket.lastFailureAt = iso;
      } else {
        bucket.successCount += 1;
        bucket.lastSuccessAt = iso;
      }
    }

    if (samples.length > MAX_SAMPLES) {
      samples.splice(0, samples.length - MAX_SAMPLES);
    }
  },

  recordCronRun(
    job: "reconcile30m" | "reconcile2m" | "reconcileEod",
    info: { ok: boolean; summary: string }
  ): void {
    cronRuns[job] = {
      lastRunAt: new Date().toISOString(),
      ok: info.ok,
      summary: info.summary,
    };
  },

  recordSlowDbQuery(collection: string, operation: string, durationMs: number): void {
    const cleanCollection = (collection || "unknown").replace(/[^a-zA-Z0-9_.-]/g, "");
    const cleanOp = (operation || "query").replace(/[^a-zA-Z0-9_.-]/g, "");
    slowDbSamples.push({
      ts: Date.now(),
      target: `${cleanCollection}.${cleanOp}`,
      durationMs: Math.round(durationMs),
    });
    if (slowDbSamples.length > MAX_SLOW_DB_SAMPLES) {
      slowDbSamples.splice(0, slowDbSamples.length - MAX_SLOW_DB_SAMPLES);
    }
  },

  recordDbCommand(collection: string, operation: string, durationMs: number): void {
    const cleanCollection = (collection || "unknown").replace(/[^a-zA-Z0-9_.-]/g, "");
    const cleanOp = (operation || "query").replace(/[^a-zA-Z0-9_.-]/g, "");
    const target = `${cleanCollection}.${cleanOp}`;
    let bucket = dbTableStats[target];
    if (!bucket) {
      if (Object.keys(dbTableStats).length >= 60) return;
      bucket = { hits: 0, maxMs: 0, totalMs: 0 };
      dbTableStats[target] = bucket;
    }
    const ms = Math.max(0, Math.round(durationMs));
    bucket.hits += 1;
    bucket.totalMs += ms;
    if (ms > bucket.maxMs) bucket.maxMs = ms;
  },

  getSnapshot() {
    const now = Date.now();
    const cutoff1h = now - ONE_HOUR_MS;
    const cutoff15m = now - FIFTEEN_MIN_MS;

    // Prune samples older than 1h
    while (samples.length > 0 && samples[0].ts < cutoff1h) {
      samples.shift();
    }
    while (slowDbSamples.length > 0 && slowDbSamples[0].ts < cutoff1h) {
      slowDbSamples.shift();
    }

    const last15mLatencies: number[] = [];
    let requestsLast15m = 0;
    let error4xxLast15m = 0;
    let error5xxLast15m = 0;
    let rateLimited429Last15m = 0;
    let slowRequestsLast1h = 0;

    const routeAgg = new Map<string, { durations: number[]; errors4xx: number; errors5xx: number }>();

    for (const s of samples) {
      if (s.durationMs >= SLOW_THRESHOLD_MS) {
        slowRequestsLast1h += 1;
      }

      if (s.ts >= cutoff15m) {
        requestsLast15m += 1;
        last15mLatencies.push(s.durationMs);
        if (s.statusCode === 429) rateLimited429Last15m += 1;
        if (s.statusCode >= 500) error5xxLast15m += 1;
        else if (s.statusCode >= 400) error4xxLast15m += 1;
      }

      let bucket = routeAgg.get(s.routeKey);
      if (!bucket) {
        bucket = { durations: [], errors4xx: 0, errors5xx: 0 };
        routeAgg.set(s.routeKey, bucket);
      }
      bucket.durations.push(s.durationMs);
      if (s.statusCode >= 500) bucket.errors5xx += 1;
      else if (s.statusCode >= 400) bucket.errors4xx += 1;
    }

    last15mLatencies.sort((a, b) => a - b);
    const p50Ms = percentile(last15mLatencies, 50);
    const p95Ms = percentile(last15mLatencies, 95);
    const rpm15m = Math.round((requestsLast15m / 15) * 10) / 10;
    const error5xxRatePct =
      requestsLast15m > 0 ? Math.round((error5xxLast15m / requestsLast15m) * 1000) / 10 : 0;

    const routeMetrics = Array.from(routeAgg.entries()).map(([route, agg]) => {
      const sorted = [...agg.durations].sort((a, b) => a - b);
      return {
        route,
        hits: agg.durations.length,
        p95Ms: percentile(sorted, 95),
        errors4xx: agg.errors4xx,
        errors5xx: agg.errors5xx,
      };
    });

    const slowestRoutes = [...routeMetrics]
      .sort((a, b) => b.p95Ms - a.p95Ms)
      .slice(0, 5);

    const topHitRoutes = [...routeMetrics]
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 5);

    const eventLoopLagMs = eventLoopMonitor
      ? Math.round((eventLoopMonitor.percentile(95) / 1e6) * 10) / 10
      : null;

    const dbAgg = new Map<string, { hits: number; maxMs: number; sumMs: number }>();
    for (const d of slowDbSamples) {
      let bucket = dbAgg.get(d.target);
      if (!bucket) {
        bucket = { hits: 0, maxMs: 0, sumMs: 0 };
        dbAgg.set(d.target, bucket);
      }
      bucket.hits += 1;
      bucket.sumMs += d.durationMs;
      if (d.durationMs > bucket.maxMs) bucket.maxMs = d.durationMs;
    }

    const slowestDbQueries = Array.from(dbAgg.entries())
      .map(([target, agg]) => ({
        target,
        hits: agg.hits,
        maxMs: agg.maxMs,
        avgMs: Math.round(agg.sumMs / agg.hits),
      }))
      .sort((a, b) => b.maxMs - a.maxMs)
      .slice(0, 5);

    const activeDbTables = Object.entries(dbTableStats)
      .map(([target, agg]) => ({
        target,
        hits: agg.hits,
        maxMs: agg.maxMs,
        avgMs: Math.round(agg.totalMs / agg.hits),
      }))
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 6);

    return {
      inFlightRequests,
      requestsLast15m,
      rpm15m,
      error4xxLast15m,
      error5xxLast15m,
      rateLimited429Last15m,
      error5xxRatePct,
      p50Ms,
      p95Ms,
      slowRequestsLast1h,
      slowestRoutes,
      topHitRoutes,
      slowDbQueriesLast1h: slowDbSamples.length,
      slowestDbQueries,
      activeDbTables,
      eventLoopLagMs,
      crons: { ...cronRuns },
      flows: { ...flowStats },
      guestSync: { ...guestSyncStats },
    };
  },

  recordGuestOrderSync(info: { ok: boolean; linkedCount?: number; error?: string }): void {
    guestSyncStats.lastRunAt = new Date().toISOString();
    if (info.ok) {
      guestSyncStats.successRuns += 1;
      guestSyncStats.ordersLinkedCount += Number(info.linkedCount || 0);
    } else {
      guestSyncStats.failedRuns += 1;
      guestSyncStats.lastError = info.error || "Guest order linking failed";
    }
  },

  async getClusterMergedSnapshot() {
    const local = this.getSnapshot();
    try {
      const { redisClient, isRedisConnected } = await import("../cache/redis");
      if (!redisClient || !isRedisConnected) {
        return local;
      }

      await flushPendingMetricsToRedis();

      const nowSec = Math.floor(Date.now() / 1000);
      const curMin = Math.floor(nowSec / 60);
      const curHour = Math.floor(nowSec / 3600);

      const pipe = redisClient.pipeline();
      for (let i = 0; i < 15; i += 1) {
        pipe.hgetall(`s4r:metrics:m:${curMin - i}`);
      }
      pipe.hgetall(`s4r:metrics:r:${curHour}`);
      pipe.hgetall(`s4r:metrics:r:${curHour - 1}`);

      const results: any = await Promise.race([
        pipe.exec(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 800)),
      ]);

      if (!Array.isArray(results)) return local;

      let req15m = 0;
      let e4_15m = 0;
      let e5_15m = 0;
      let e429_15m = 0;
      let slow15m = 0;

      for (let i = 0; i < 15; i += 1) {
        const [err, obj] = results[i] || [];
        if (err || !obj) continue;
        req15m += Number(obj.req || 0);
        e4_15m += Number(obj.e4 || 0);
        e5_15m += Number(obj.e5 || 0);
        e429_15m += Number(obj.e429 || 0);
        slow15m += Number(obj.slow || 0);
      }

      const routeMerged = new Map<string, { hits: number; e4: number; e5: number; p95Ms: number }>();
      for (const localRoute of local.topHitRoutes) {
        routeMerged.set(localRoute.route, {
          hits: 0,
          e4: 0,
          e5: 0,
          p95Ms: localRoute.p95Ms,
        });
      }
      for (const localSlow of local.slowestRoutes) {
        const existing = routeMerged.get(localSlow.route);
        if (existing) existing.p95Ms = Math.max(existing.p95Ms, localSlow.p95Ms);
      }

      for (const idx of [15, 16]) {
        const [err, obj] = results[idx] || [];
        if (err || !obj) continue;
        for (const [field, val] of Object.entries(obj)) {
          const sep = field.lastIndexOf("|");
          if (sep <= 0) continue;
          const rKey = field.slice(0, sep);
          const metric = field.slice(sep + 1);
          const num = Number(val || 0);
          let entry = routeMerged.get(rKey);
          if (!entry) {
            entry = { hits: 0, e4: 0, e5: 0, p95Ms: 0 };
            routeMerged.set(rKey, entry);
          }
          if (metric === "h") entry.hits += num;
          else if (metric === "4") entry.e4 += num;
          else if (metric === "5") entry.e5 += num;
        }
      }

      const mergedTopHits = Array.from(routeMerged.entries())
        .map(([route, v]) => ({
          route,
          hits: v.hits,
          p95Ms: v.p95Ms,
          errors4xx: v.e4,
          errors5xx: v.e5,
        }))
        .filter((r) => r.hits > 0)
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 5);

      return {
        ...local,
        requestsLast15m: Math.max(local.requestsLast15m, req15m),
        rpm15m: Math.round((Math.max(local.requestsLast15m, req15m) / 15) * 10) / 10,
        error4xxLast15m: Math.max(local.error4xxLast15m, e4_15m),
        error5xxLast15m: Math.max(local.error5xxLast15m, e5_15m),
        rateLimited429Last15m: Math.max(local.rateLimited429Last15m, e429_15m),
        slowRequestsLast1h: Math.max(local.slowRequestsLast1h, slow15m),
        topHitRoutes: mergedTopHits.length > 0 ? mergedTopHits : local.topHitRoutes,
      };
    } catch {
      return local;
    }
  },
};
