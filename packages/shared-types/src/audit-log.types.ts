export type AuditLogCategory = "AUTH" | "ADMIN" | "PAYMENT" | "SHIPPING" | "SYSTEM";

export type AuditLogSeverity = "info" | "warning" | "critical";

export type AuditLogStatus = "success" | "failure";

export interface IAuditLogActor {
  userId?: string;
  email?: string;
  name?: string;
  role?: string;
}

export interface IAuditLogResource {
  type: string;
  id?: string;
  label?: string;
}

export interface IAuditLogChanges {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

export interface IAuditLogContext {
  ip?: string;
  userAgent?: string;
  method?: string;
  path?: string;
  requestId?: string;
}

export interface IAuditLog {
  _id?: string;
  id?: string;
  category: AuditLogCategory;
  action: string;
  severity: AuditLogSeverity;
  status: AuditLogStatus;
  actor: IAuditLogActor;
  resource: IAuditLogResource;
  changes?: IAuditLogChanges;
  context: IAuditLogContext;
  message: string;
  metadata?: Record<string, unknown>;
  createdAt: string | Date;
}

export interface IAuditLogStats {
  totalLast24h: number;
  failedLoginsLast24h: number;
  criticalChangesLast24h: number;
  paymentAndShippingFailuresLast24h: number;
}

export type ServiceHealthStatus = "healthy" | "degraded" | "down" | "not_configured";

export type GatewayHealthStatus = "operational" | "degraded" | "misconfigured" | "disabled";

export interface IGatewayHealthItem {
  gateway: "payu" | "ccavenue" | "snapmint" | "upi";
  label: string;
  enabled: boolean;
  configured: boolean;
  mode: string | null;
  health: GatewayHealthStatus;
  last24h: {
    total: number;
    captured: number;
    failed: number;
    pending: number;
  };
  lastEventAt: string | null;
}

export interface ISystemHealthReport {
  checkedAt: string;
  overallStatus: "healthy" | "degraded" | "critical";
  api: {
    status: "healthy";
    uptimeSeconds: number;
    memoryUsedMb: number;
    nodeVersion: string;
    environment: string;
  };
  database: {
    status: ServiceHealthStatus;
    readyState: number;
    latencyMs: number | null;
  };
  redis: {
    status: "healthy" | "fallback_memory" | "down";
    configured: boolean;
    latencyMs: number | null;
  };
  meilisearch: {
    status: ServiceHealthStatus;
    latencyMs: number | null;
  };
  paymentGateways: IGatewayHealthItem[];
  shippingProviders: Array<{
    provider: "shiprocket" | "delhivery" | "xpressbees";
    label: string;
    configured: boolean;
  }>;
  recentSystemErrors24h: number;
  host?: {
    heapUsedMb: number;
    heapTotalMb: number;
    eventLoopLagMs: number | null;
    diskTotalGb: number | null;
    diskUsedGb: number | null;
    diskFreeGb: number | null;
    diskUsedPct: number | null;
  };
  traffic?: {
    inFlightRequests: number;
    requestsLast15m: number;
    rpm15m: number;
    error4xxLast15m: number;
    error5xxLast15m: number;
    rateLimited429Last15m?: number;
    error5xxRatePct: number;
    p50Ms: number;
    p95Ms: number;
    slowRequestsLast1h: number;
    slowestRoutes: Array<{
      route: string;
      hits: number;
      p95Ms: number;
      errors4xx: number;
      errors5xx: number;
    }>;
    topHitRoutes?: Array<{
      route: string;
      hits: number;
      p95Ms: number;
      errors4xx: number;
      errors5xx: number;
    }>;
  };
  queues?: {
    email: { waiting: number; active: number; failed: number; status: "operational" | "degraded" | "unavailable" };
    snapmintWebhook: { waiting: number; active: number; failed: number; status: "operational" | "degraded" | "unavailable" };
    crons: {
      reconcile30m: { lastRunAt: string | null; ok: boolean | null; summary: string | null };
      reconcile2m: { lastRunAt: string | null; ok: boolean | null; summary: string | null };
      reconcileEod: { lastRunAt: string | null; ok: boolean | null; summary: string | null };
    };
  };
  dbQueries?: {
    slowQueriesLast1h: number;
    slowestQueries: Array<{
      target: string;
      hits: number;
      maxMs: number;
      avgMs: number;
    }>;
    activeTables?: Array<{
      target: string;
      hits: number;
      maxMs: number;
      avgMs: number;
    }>;
  };
}

export type LiveFlowStepStatus = "healthy" | "warning" | "broken" | "idle";

export interface ILiveFlowStep {
  id: string;
  label: string;
  endpoint: string;
  status: LiveFlowStepStatus;
  successCount: number;
  clientErrorCount: number;
  serverErrorCount: number;
  avgDurationMs: number | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  summary: string;
  issueDetail?: string;
}

export interface ILiveFlowPipeline {
  id: "commerce" | "guest" | "auth";
  title: string;
  subtitle: string;
  overallStatus: LiveFlowStepStatus;
  steps: ILiveFlowStep[];
}

export interface ILiveFlowsReport {
  checkedAt: string;
  uptimeSeconds: number;
  overallVerdict: string;
  pipelines: ILiveFlowPipeline[];
  recentIssues: Array<{
    action: string;
    message: string;
    severity: string;
    createdAt: string;
  }>;
}
