"use client";

import React from "react";
import { format } from "date-fns";
import {
  Activity,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  HardDrive,
  Layers,
  Search,
  Server,
  Truck,
  XCircle,
  AlertTriangle,
} from "lucide-react";
import { ISystemHealthReport } from "@store4riders/shared-types";

interface SystemHealthTabProps {
  report?: ISystemHealthReport;
  isLoading: boolean;
}

const formatUptime = (seconds: number) => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
};

const getServiceBadge = (status: string) => {
  switch (status) {
    case "healthy":
    case "operational":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "fallback_memory":
    case "degraded":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "down":
    case "misconfigured":
      return "bg-red-50 text-red-700 border-red-200";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
};

export function SystemHealthTab({ report, isLoading }: SystemHealthTabProps) {
  if (isLoading || !report) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        Checking database, cache, search, and payment gateway health...
      </div>
    );
  }

  const alerts: string[] = [];
  if (report.database.status !== "healthy") alerts.push(`MongoDB is ${report.database.status}`);
  if (report.host?.diskUsedPct !== null && report.host?.diskUsedPct !== undefined && report.host.diskUsedPct >= 80) {
    alerts.push(`VPS Disk is ${report.host.diskUsedPct}% full (${report.host.diskFreeGb ?? "?"} GB free)`);
  }
  if (report.traffic && report.traffic.slowRequestsLast1h > 0) {
    alerts.push(`${report.traffic.slowRequestsLast1h} slow API request(s) (>1.5s) in last 1h`);
  }
  if (report.dbQueries && report.dbQueries.slowQueriesLast1h > 0) {
    alerts.push(`${report.dbQueries.slowQueriesLast1h} slow MongoDB query(s) (>=200ms) in last 1h`);
  }
  if (report.traffic && report.traffic.error5xxLast15m > 0) {
    alerts.push(`${report.traffic.error5xxLast15m} server error(s) in last 15m`);
  }
  if (report.traffic && (report.traffic.rateLimited429Last15m || 0) >= 5) {
    alerts.push(`${report.traffic.rateLimited429Last15m} rate-limited (429) spam/bot hits in last 15m`);
  }
  if (report.queues && (report.queues.email.failed > 0 || report.queues.snapmintWebhook.failed > 0)) {
    alerts.push(
      `Queue failures: Email (${report.queues.email.failed}), Snapmint (${report.queues.snapmintWebhook.failed})`
    );
  }
  if (report.recentSystemErrors24h > 0) {
    alerts.push(`${report.recentSystemErrors24h} unhandled 500 error(s) in last 24h`);
  }

  return (
    <div className="space-y-5">
      {/* Plain-English Health Verdict */}
      <div
        className={`rounded-xl border px-4 py-3 flex items-start gap-3 text-xs ${
          alerts.length === 0
            ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
            : report.overallStatus === "critical"
            ? "bg-red-50 border-red-200 text-red-900"
            : "bg-amber-50 border-amber-200 text-amber-900"
        }`}
      >
        {alerts.length === 0 ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        ) : (
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        )}
        <div>
          <p className="font-bold">
            {alerts.length === 0
              ? "All systems operational — no disk, traffic, queue, or gateway issues detected."
              : `Attention needed (${alerts.length}):`}
          </p>
          {alerts.length > 0 && (
            <ul className="mt-1 list-disc list-inside space-y-0.5 text-[11px]">
              {alerts.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Infrastructure Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* MongoDB */}
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Database className="w-4 h-4 text-slate-500" />
              MongoDB Atlas
            </span>
            <span
              className={`px-2 py-0.5 text-[10px] font-semibold uppercase rounded border ${getServiceBadge(
                report.database.status
              )}`}
            >
              {report.database.status}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Ping latency:{" "}
            <span className="font-mono font-semibold text-slate-800">
              {report.database.latencyMs !== null ? `${report.database.latencyMs} ms` : "—"}
            </span>
          </p>
        </div>

        {/* Redis */}
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <HardDrive className="w-4 h-4 text-slate-500" />
              Redis Cache
            </span>
            <span
              className={`px-2 py-0.5 text-[10px] font-semibold uppercase rounded border ${getServiceBadge(
                report.redis.status
              )}`}
            >
              {report.redis.status === "fallback_memory" ? "Memory Fallback" : report.redis.status}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Ping latency:{" "}
            <span className="font-mono font-semibold text-slate-800">
              {report.redis.latencyMs !== null ? `${report.redis.latencyMs} ms` : "In-memory"}
            </span>
          </p>
        </div>

        {/* Meilisearch */}
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Search className="w-4 h-4 text-slate-500" />
              Meilisearch
            </span>
            <span
              className={`px-2 py-0.5 text-[10px] font-semibold uppercase rounded border ${getServiceBadge(
                report.meilisearch.status
              )}`}
            >
              {report.meilisearch.status.replace("_", " ")}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Ping latency:{" "}
            <span className="font-mono font-semibold text-slate-800">
              {report.meilisearch.latencyMs !== null ? `${report.meilisearch.latencyMs} ms` : "—"}
            </span>
          </p>
        </div>

        {/* API Runtime */}
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Cpu className="w-4 h-4 text-slate-500" />
              Backend API
            </span>
            <span className="px-2 py-0.5 text-[10px] font-semibold uppercase rounded border bg-emerald-50 text-emerald-700 border-emerald-200">
              {report.api.status}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Uptime{" "}
            <span className="font-mono font-semibold text-slate-800">
              {formatUptime(report.api.uptimeSeconds)}
            </span>{" "}
            &middot; {report.api.memoryUsedMb} MB
            {report.host?.eventLoopLagMs !== null && report.host?.eventLoopLagMs !== undefined && (
              <> &middot; Delay {report.host.eventLoopLagMs} ms</>
            )}
          </p>
        </div>
      </div>

      {/* Host Disk + Live Traffic & Latency (Zero DB Bloat) */}
      {(report.host || report.traffic) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {report.host && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Server className="w-4 h-4 text-slate-500" />
                  VPS Disk &amp; Node Runtime
                </h3>
                {report.host.diskUsedPct !== null && (
                  <span
                    className={`px-2 py-0.5 text-[10px] font-semibold uppercase rounded border ${
                      report.host.diskUsedPct >= 90
                        ? "bg-red-50 text-red-700 border-red-200"
                        : report.host.diskUsedPct >= 80
                        ? "bg-amber-50 text-amber-700 border-amber-200"
                        : "bg-emerald-50 text-emerald-700 border-emerald-200"
                    }`}
                  >
                    {report.host.diskUsedPct}% Disk Used
                  </span>
                )}
              </div>
              <div className="space-y-1.5 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>Disk Free / Total</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {report.host.diskFreeGb !== null
                      ? `${report.host.diskFreeGb} GB / ${report.host.diskTotalGb} GB`
                      : "—"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Node Heap Used</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {report.host.heapUsedMb} / {report.host.heapTotalMb} MB
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Server Busy Delay</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {report.host.eventLoopLagMs !== null
                      ? `${report.host.eventLoopLagMs} ms (${report.host.eventLoopLagMs >= 50 ? "Busy" : "Smooth"})`
                      : "—"}
                  </span>
                </div>
              </div>
            </div>
          )}

          {report.traffic && (
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-slate-500" />
                  Live API Traffic &amp; Latency (Last 15m / 1h)
                </h3>
                <span className="text-[11px] font-mono text-slate-500">
                  Active Now: {report.traffic.inFlightRequests}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">API Traffic Load</div>
                  <div className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                    {report.traffic.rpm15m} calls/min
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {report.traffic.requestsLast15m} API calls in 15m (server load, not unique users)
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">Typical Speed</div>
                  <div
                    className={`text-sm font-bold mt-0.5 tabular-nums ${
                      report.traffic.p95Ms >= 1000 ? "text-amber-700" : "text-slate-900"
                    }`}
                  >
                    {report.traffic.p95Ms} ms{" "}
                    <span className="text-[10px] font-medium text-slate-500">
                      ({report.traffic.p95Ms >= 1000 ? "Slow" : "Fast"})
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    95% of requests finish within this
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">Failed Calls (15m)</div>
                  <div className="text-[11px] font-semibold mt-0.5 tabular-nums space-y-0.5">
                    <div className="text-amber-700" title="HTTP 4xx: Bad input, wrong password, validation, or rate-limit">
                      4xx (Input/Auth): {report.traffic.error4xxLast15m}
                    </div>
                    <div className={report.traffic.error5xxLast15m > 0 ? "text-red-600" : "text-emerald-700"}>
                      5xx (Server Crash): {report.traffic.error5xxLast15m}
                    </div>
                    {(report.traffic.rateLimited429Last15m || 0) > 0 && (
                      <div className="text-red-600">
                        429 (Blocked Spam): {report.traffic.rateLimited429Last15m}
                      </div>
                    )}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">Very Slow (&gt;1.5s)</div>
                  <div
                    className={`text-sm font-bold mt-0.5 tabular-nums ${
                      report.traffic.slowRequestsLast1h > 0 ? "text-amber-700" : "text-emerald-700"
                    }`}
                  >
                    {report.traffic.slowRequestsLast1h}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Calls over 1.5s in last 1h
                  </div>
                </div>
              </div>

              {(() => {
                const topSlowRoute = report.traffic.slowestRoutes[0];
                const topSlowDb = report.dbQueries?.slowestQueries?.[0];
                const recommendations: Array<{ level: "warn" | "crit" | "ok"; title: string; action: string }> = [];

                if (report.host?.diskUsedPct !== null && report.host?.diskUsedPct !== undefined && report.host.diskUsedPct >= 80) {
                  recommendations.push({
                    level: report.host.diskUsedPct >= 90 ? "crit" : "warn",
                    title: `VPS Disk ${report.host.diskUsedPct}% full (${report.host.diskFreeGb ?? "?"} GB free)`,
                    action: "Enable pm2-logrotate and clean old backups/logs (du -sh ~/.pm2/logs /var/log /backup).",
                  });
                }
                if (topSlowDb && topSlowDb.maxMs >= 200) {
                  recommendations.push({
                    level: topSlowDb.maxMs >= 500 ? "crit" : "warn",
                    title: `Slow DB query: ${topSlowDb.target} (${topSlowDb.maxMs} ms)`,
                    action: "Add a MongoDB index or reduce query payload on this collection.",
                  });
                }
                if (report.database.latencyMs !== null && report.database.latencyMs > 500) {
                  recommendations.push({
                    level: "warn",
                    title: `High MongoDB ping (${report.database.latencyMs} ms)`,
                    action: "Check VPS CPU/RAM load or MongoDB service health.",
                  });
                }
                if (report.host?.eventLoopLagMs !== null && report.host?.eventLoopLagMs !== undefined && report.host.eventLoopLagMs >= 50) {
                  recommendations.push({
                    level: "warn",
                    title: `Server CPU busy (${report.host.eventLoopLagMs} ms event-loop lag)`,
                    action: "Check heavy traffic or synchronous CPU work on the Node process.",
                  });
                }
                if (topSlowRoute && topSlowRoute.p95Ms >= 1000) {
                  const isExternal = /orders|webhook|shipping|payment/i.test(topSlowRoute.route);
                  recommendations.push({
                    level: "warn",
                    title: `Slow API: ${topSlowRoute.route} (${topSlowRoute.p95Ms} ms)`,
                    action: isExternal
                      ? "Waiting on external Payment/Courier API — check gateway/courier response time."
                      : "Optimize DB query or caching for this endpoint.",
                  });
                }
                if (report.traffic.error5xxLast15m > 0 || report.recentSystemErrors24h > 0) {
                  recommendations.push({
                    level: "crit",
                    title: `Server 5xx crashes detected (${report.traffic.error5xxLast15m} in 15m, ${report.recentSystemErrors24h} in 24h)`,
                    action: "Open Audit Logs → System Errors to inspect the exact failing endpoint and error message.",
                  });
                }

                if (recommendations.length === 0) {
                  return (
                    <div className="text-[11px] rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-emerald-900">
                      <span className="font-semibold">Status &amp; Suggestion: </span>
                      Speed and error rates are healthy — no action needed right now.
                    </div>
                  );
                }

                return (
                  <div className="space-y-1.5">
                    {recommendations.map((rec) => (
                      <div
                        key={rec.title}
                        className={`text-[11px] rounded-lg border px-3 py-2 ${
                          rec.level === "crit"
                            ? "border-red-200 bg-red-50/70 text-red-900"
                            : "border-amber-200 bg-amber-50/70 text-amber-900"
                        }`}
                      >
                        <div className="font-semibold">{rec.title}</div>
                        <div className="opacity-90 mt-0.5">
                          <span className="font-semibold">What to do:</span> {rec.action}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {report.traffic.topHitRoutes && report.traffic.topHitRoutes.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[10px] uppercase text-slate-400 font-semibold">
                        <th className="py-1.5 pr-3">Most-Hit APIs (Spike / Attack Watch, Last 1h)</th>
                        <th className="py-1.5 px-2">1h Hits (Rate)</th>
                        <th className="py-1.5 px-2">Speed (p95)</th>
                        <th className="py-1.5 pl-2">Errors (4xx / 5xx)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                      {report.traffic.topHitRoutes.map((r) => {
                        const perMin = Math.round((r.hits / 60) * 10) / 10;
                        return (
                          <tr key={`hit-${r.route}`}>
                            <td className="py-1.5 pr-3 text-slate-700 truncate max-w-[260px]">{r.route}</td>
                            <td className="py-1.5 px-2 font-semibold text-slate-900 whitespace-nowrap">
                              {r.hits}{" "}
                              <span className="font-normal text-[10px] text-slate-500">({perMin}/min)</span>
                            </td>
                            <td className="py-1.5 px-2 text-slate-600">{r.p95Ms} ms</td>
                            <td className="py-1.5 pl-2 text-slate-600">
                              {r.errors4xx} /{" "}
                              <span className={r.errors5xx > 0 ? "text-red-600 font-semibold" : ""}>
                                {r.errors5xx}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {report.traffic.slowestRoutes.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[10px] uppercase text-slate-400 font-semibold">
                        <th className="py-1.5 pr-3">Slowest Pages / APIs (1h)</th>
                        <th className="py-1.5 px-2">Visits</th>
                        <th className="py-1.5 px-2">Speed (p95)</th>
                        <th className="py-1.5 pl-2">Errors (4xx / 5xx)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                      {report.traffic.slowestRoutes.map((r) => (
                        <tr key={r.route}>
                          <td className="py-1.5 pr-3 text-slate-700 truncate max-w-[260px]">{r.route}</td>
                          <td className="py-1.5 px-2 text-slate-600">{r.hits}</td>
                          <td className="py-1.5 px-2 font-semibold text-slate-900">{r.p95Ms} ms</td>
                          <td className="py-1.5 pl-2 text-slate-600">
                            {r.errors4xx} /{" "}
                            <span className={r.errors5xx > 0 ? "text-red-600 font-semibold" : ""}>
                              {r.errors5xx}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Payment Gateways Health */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Payment Gateways Status &amp; 24h Activity
            </h2>
            <p className="text-xs text-slate-500">
              Checks enabled status, server credentials, and live 24-hour payment success vs failure counts.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Checked {format(new Date(report.checkedAt), "hh:mm:ss a")}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                <th className="py-3 px-4">Gateway</th>
                <th className="py-3 px-4">Enabled</th>
                <th className="py-3 px-4">Credentials</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4">24h Captured / Failed / Pending</th>
                <th className="py-3 px-4">Health</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {report.paymentGateways.map((gw) => (
                <tr key={gw.gateway} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-semibold text-slate-900">{gw.label}</td>
                  <td className="py-3 px-4">
                    {gw.enabled ? (
                      <span className="text-emerald-700 font-medium">Enabled</span>
                    ) : (
                      <span className="text-slate-400">Disabled</span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    {gw.configured ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Configured
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                        <XCircle className="w-3.5 h-3.5" />
                        Missing Keys
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono uppercase text-slate-700">
                    {gw.mode || "—"}
                  </td>
                  <td className="py-3 px-4 font-mono">
                    <span className="text-emerald-700 font-semibold">{gw.last24h.captured}</span>
                    {" / "}
                    <span className={gw.last24h.failed > 0 ? "text-red-700 font-semibold" : "text-slate-500"}>
                      {gw.last24h.failed}
                    </span>
                    {" / "}
                    <span className="text-slate-500">{gw.last24h.pending}</span>
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`px-2 py-0.5 text-[10px] font-semibold uppercase rounded border ${getServiceBadge(
                        gw.health
                      )}`}
                    >
                      {gw.health}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Courier Providers Readiness & System Errors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3 flex items-center gap-1.5">
            <Truck className="w-4 h-4 text-slate-500" />
            Courier Providers Configuration
          </h3>
          <div className="divide-y divide-slate-100 text-xs">
            {report.shippingProviders.map((sp) => (
              <div key={sp.provider} className="py-2.5 flex items-center justify-between">
                <span className="font-medium text-slate-800">{sp.label}</span>
                {sp.configured ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Configured
                  </span>
                ) : (
                  <span className="text-slate-400">Not configured</span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-slate-500" />
              Unhandled Backend Breakages (24h)
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Unexpected HTTP 500 crashes across API endpoints are automatically captured under the{" "}
              <span className="font-semibold text-slate-700">System Errors</span> filter in Audit Logs.
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-baseline justify-between">
            <span className="text-xs text-slate-500">Errors recorded in last 24h</span>
            <span
              className={`text-2xl font-bold tabular-nums ${
                report.recentSystemErrors24h > 0 ? "text-red-600" : "text-emerald-700"
              }`}
            >
              {report.recentSystemErrors24h}
            </span>
          </div>
        </div>
      </div>

      {/* Background Queues & Scheduled Cron Jobs */}
      {report.queues && (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-slate-500" />
            Background Queues &amp; Payment Reconciliation Crons
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">Email Queue (BullMQ)</span>
                <span className="text-[10px] font-semibold uppercase text-slate-600">
                  {report.queues.email.status}
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-600">
                Waiting: {report.queues.email.waiting} · Active: {report.queues.email.active} · Failed:{" "}
                <span className={report.queues.email.failed > 0 ? "text-red-600 font-bold" : ""}>
                  {report.queues.email.failed}
                </span>
              </p>
            </div>

            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">Snapmint Retry Queue</span>
                <span className="text-[10px] font-semibold uppercase text-slate-600">
                  {report.queues.snapmintWebhook.status}
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-600">
                Waiting: {report.queues.snapmintWebhook.waiting} · Failed:{" "}
                <span className={report.queues.snapmintWebhook.failed > 0 ? "text-red-600 font-bold" : ""}>
                  {report.queues.snapmintWebhook.failed}
                </span>
              </p>
            </div>

            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  30m Stale Order Cron
                </span>
                <span className="text-[10px] font-semibold uppercase text-slate-600">
                  {report.queues.crons.reconcile30m.ok === null
                    ? "Pending"
                    : report.queues.crons.reconcile30m.ok
                    ? "Healthy"
                    : "Failed"}
                </span>
              </div>
              <p className="text-[11px] text-slate-600">
                {report.queues.crons.reconcile30m.lastRunAt
                  ? `${format(new Date(report.queues.crons.reconcile30m.lastRunAt), "hh:mm a")} — ${report.queues.crons.reconcile30m.summary || ""}`
                  : "Waiting for next 30m cycle"}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Database Table Activity & Slow Queries (Zero DB Bloat) */}
      {report.dbQueries && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Database className="w-4 h-4 text-slate-500" />
              Database Tables Speed &amp; Load
            </h3>
            <span className="text-[11px] font-mono text-slate-500">
              Slow (&ge; 200ms, 1h): {report.dbQueries.slowQueriesLast1h}
            </span>
          </div>
          {report.dbQueries.slowestQueries.length === 0 ? (
            <p className="text-xs text-emerald-700 bg-emerald-50/70 border border-emerald-200 rounded-lg px-3 py-2">
              All database queries are fast (&lt; 200ms) — no slow table bottlenecks in the last hour.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] uppercase text-slate-400 font-semibold">
                    <th className="py-1.5 pr-3">Slow Table.Query (&ge; 200ms)</th>
                    <th className="py-1.5 px-2">Slow Hits</th>
                    <th className="py-1.5 px-2">Avg</th>
                    <th className="py-1.5 pl-2">Max</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                  {report.dbQueries.slowestQueries.map((q) => (
                    <tr key={q.target}>
                      <td className="py-1.5 pr-3 text-slate-700">{q.target}</td>
                      <td className="py-1.5 px-2 text-slate-600">{q.hits}</td>
                      <td className="py-1.5 px-2 text-slate-600">{q.avgMs} ms</td>
                      <td className="py-1.5 pl-2 font-semibold text-amber-700">{q.maxMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {report.dbQueries.activeTables && report.dbQueries.activeTables.length > 0 && (
            <div className="overflow-x-auto pt-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] uppercase text-slate-400 font-semibold">
                    <th className="py-1.5 pr-3">Most Active Tables (Since Boot)</th>
                    <th className="py-1.5 px-2">Queries</th>
                    <th className="py-1.5 px-2">Avg Speed</th>
                    <th className="py-1.5 pl-2">Max</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                  {report.dbQueries.activeTables.map((q) => (
                    <tr key={`active-${q.target}`}>
                      <td className="py-1.5 pr-3 text-slate-700">{q.target}</td>
                      <td className="py-1.5 px-2 font-semibold text-slate-900">{q.hits}</td>
                      <td className="py-1.5 px-2 text-emerald-700">{q.avgMs} ms</td>
                      <td className="py-1.5 pl-2 text-slate-600">{q.maxMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
