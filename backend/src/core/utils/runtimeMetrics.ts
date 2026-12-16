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
    const routeKey = normalizeRouteKey(method, pathname);
    samples.push({
      ts: now,
      routeKey,
      statusCode,
      durationMs: Math.max(0, Math.round(durationMs)),
    });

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
};
