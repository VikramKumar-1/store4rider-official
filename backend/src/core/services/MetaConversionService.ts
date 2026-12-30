import crypto from "crypto";
import { logger } from "@/core/utils/logger";

export interface MetaUserData {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  clientIp?: string;
  clientUserAgent?: string;
  fbp?: string;
  fbc?: string;
}

export interface MetaCustomData {
  value?: number;
  currency?: string;
  content_type?: string;
  content_ids?: string[];
  contents?: Array<{
    id: string;
    quantity: number;
    item_price?: number;
  }>;
  order_id?: string;
}

export interface MetaEventPayload {
  eventName: "Purchase" | "AddToCart" | "InitiateCheckout" | "ViewContent";
  eventId: string;
  eventSourceUrl?: string;
  userData: MetaUserData;
  customData?: MetaCustomData;
}

export interface MetaScrapeResult {
  ok: boolean;
  url?: string;
  status?: number;
  skipped?: boolean;
  reason?: string;
  errorCode?: number;
  errorMessage?: string;
  rateLimited?: boolean;
  authError?: boolean;
}

const META_SCRAPE_COOLDOWN_MS = 5 * 60 * 1000;
const META_SCRAPE_CACHE_MAX_SIZE = 2000;
const META_APP_USAGE_STOP_THRESHOLD = 75;
const META_RATE_LIMIT_ERROR_CODES = new Set([4, 17, 32, 613, 80004]);
const META_AUTH_ERROR_CODES = new Set([10, 190, 200]);

function isPublicStorefrontHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    host === "::1" ||
    host.endsWith(".local") ||
    /^(admin|staging|dev|preview)\./i.test(host) ||
    /\.vercel\.app$/i.test(host)
  ) {
    return false;
  }
  return host.includes(".");
}

function hashSha256(value?: string): string | undefined {
  if (!value) return undefined;
  const clean = value.trim().toLowerCase();
  if (!clean) return undefined;
  return crypto.createHash("sha256").update(clean).digest("hex");
}

function hashPhone(phone?: string): string | undefined {
  if (!phone) return undefined;
  // Clean all non-digits
  const digitsOnly = phone.replace(/\D/g, "");
  if (!digitsOnly) return undefined;
  return crypto.createHash("sha256").update(digitsOnly).digest("hex");
}

function hashCountry(country?: string): string | undefined {
  if (!country) return undefined;
  const clean = country.trim().toLowerCase();
  if (!clean) return undefined;
  if (clean === "india" || clean === "in") {
    return hashSha256("in");
  }
  return hashSha256(clean);
}

function splitFullName(fullName?: string): { firstName?: string; lastName?: string } {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { firstName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

export class MetaConversionService {
  private static apiVersion = "v19.0";
  private static lastScrapeAttemptAt = new Map<string, number>();

  private static resolveScrapeAccessToken(): { token?: string; source?: string } {
    const scrapeToken = (process.env.FB_SCRAPE_ACCESS_TOKEN || "").trim();
    if (scrapeToken) {
      return { token: scrapeToken, source: "FB_SCRAPE_ACCESS_TOKEN" };
    }
    const appId = (process.env.FB_APP_ID || "").trim();
    const appSecret = (process.env.FB_APP_SECRET || "").trim();
    if (appId && appSecret) {
      return { token: `${appId}|${appSecret}`, source: "FB_APP_ID|FB_APP_SECRET" };
    }
    const capiToken = (process.env.FB_ACCESS_TOKEN || "").trim();
    if (capiToken) {
      return { token: capiToken, source: "FB_ACCESS_TOKEN" };
    }
    return {};
  }

  private static resolvePublicStorefrontOrigin(): string | undefined {
    const candidates = [
      process.env.NEXT_PUBLIC_SITE_URL,
      process.env.NEXT_PUBLIC_APP_URL,
      process.env.STOREFRONT_URL,
      process.env.FRONTEND_URL,
    ]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .join(",")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const candidate of candidates) {
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== "https:") continue;
        if (!isPublicStorefrontHostname(parsed.hostname)) continue;
        return parsed.origin.replace(/\/+$/, "");
      } catch {
        continue;
      }
    }
    return undefined;
  }

  private static normalizeScrapeTargetUrl(
    urlOrSlug: string
  ): { url?: string; reason?: "missing_origin" | "invalid_or_non_public_url" } {
    const raw = String(urlOrSlug || "").trim();
    if (!raw || /\s/.test(raw) || raw.includes("..")) {
      return { reason: "invalid_or_non_public_url" };
    }

    if (/^https?:\/\//i.test(raw)) {
      try {
        const parsed = new URL(raw);
        if (parsed.protocol !== "https:" || !isPublicStorefrontHostname(parsed.hostname)) {
          return { reason: "invalid_or_non_public_url" };
        }
        parsed.hash = "";
        return { url: parsed.toString() };
      } catch {
        return { reason: "invalid_or_non_public_url" };
      }
    }

    const origin = this.resolvePublicStorefrontOrigin();
    if (!origin) {
      return { reason: "missing_origin" };
    }

    const cleanSlug = raw.replace(/^\/+|\/+$/g, "");
    if (!cleanSlug || cleanSlug.startsWith("http")) {
      return { reason: "invalid_or_non_public_url" };
    }

    return { url: `${origin}/${cleanSlug}` };
  }

  private static isAppUsageNearLimit(headerValue: string | null): boolean {
    if (!headerValue) return false;
    try {
      const usage = JSON.parse(headerValue) as Record<string, unknown>;
      const callCount = Number(usage?.call_count ?? 0);
      const totalCpuTime = Number(usage?.total_cputime ?? 0);
      const totalTime = Number(usage?.total_time ?? 0);
      return (
        callCount >= META_APP_USAGE_STOP_THRESHOLD ||
        totalCpuTime >= META_APP_USAGE_STOP_THRESHOLD ||
        totalTime >= META_APP_USAGE_STOP_THRESHOLD
      );
    } catch {
      return false;
    }
  }

  private static recordScrapeAttempt(url: string, now: number): void {
    if (this.lastScrapeAttemptAt.size >= META_SCRAPE_CACHE_MAX_SIZE) {
      const oldestKey = this.lastScrapeAttemptAt.keys().next().value;
      if (oldestKey) {
        this.lastScrapeAttemptAt.delete(oldestKey);
      }
    }
    this.lastScrapeAttemptAt.set(url, now);
  }

  private static async resolvePixelId(): Promise<string | undefined> {
    const envPixel = (process.env.FB_PIXEL_ID || process.env.NEXT_PUBLIC_FB_PIXEL_ID || "").trim();
    if (envPixel) return envPixel;
    try {
      const { SettingRepository } = await import("../../modules/settings/setting.repository");
      const settings = await SettingRepository.getSettings();
      const dbPixel = (settings?.fbPixelId || "").trim();
      return dbPixel || undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Dispatches a server-side event to Meta Conversions API (CAPI).
   * Safe to call fire-and-forget: never throws or disrupts critical checkout flows.
   */
  static async sendEvent(payload: MetaEventPayload): Promise<boolean> {
    const pixelId = await this.resolvePixelId();
    const accessToken = (process.env.FB_ACCESS_TOKEN || "").trim();

    if (!pixelId || !accessToken) {
      logger.info(
        `[MetaCAPI] Skipped ${payload.eventName} (${payload.eventId}): FB_PIXEL_ID or FB_ACCESS_TOKEN not configured.`
      );
      return false;
    }

    try {
      const hashedEmail = hashSha256(payload.userData.email);
      const hashedPhone = hashPhone(payload.userData.phone);
      const hashedFirstName = hashSha256(payload.userData.firstName);
      const hashedLastName = hashSha256(payload.userData.lastName);
      const hashedCity = hashSha256(payload.userData.city?.replace(/\s+/g, ""));
      const hashedState = hashSha256(payload.userData.state?.replace(/\s+/g, ""));
      const hashedZip = hashSha256(payload.userData.pincode?.replace(/\s+/g, ""));
      const hashedCountry = hashCountry(payload.userData.country);

      const siteUrl = (
        process.env.NEXT_PUBLIC_SITE_URL ||
        process.env.NEXT_PUBLIC_APP_URL ||
        "https://www.store4riders.com"
      ).replace(/\/+$/, "");

      const eventData = {
        event_name: payload.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: payload.eventId,
        action_source: "website",
        event_source_url: payload.eventSourceUrl || siteUrl,
        user_data: {
          ...(hashedEmail && { em: [hashedEmail] }),
          ...(hashedPhone && { ph: [hashedPhone] }),
          ...(hashedFirstName && { fn: [hashedFirstName] }),
          ...(hashedLastName && { ln: [hashedLastName] }),
          ...(hashedCity && { ct: [hashedCity] }),
          ...(hashedState && { st: [hashedState] }),
          ...(hashedZip && { zp: [hashedZip] }),
          ...(hashedCountry && { country: [hashedCountry] }),
          ...(payload.userData.clientIp && { client_ip_address: payload.userData.clientIp }),
          ...(payload.userData.clientUserAgent && {
            client_user_agent: payload.userData.clientUserAgent,
          }),
          ...(payload.userData.fbp && { fbp: payload.userData.fbp }),
          ...(payload.userData.fbc && { fbc: payload.userData.fbc }),
        },
        custom_data: {
          currency: payload.customData?.currency || "INR",
          ...(payload.customData?.value !== undefined ? { value: payload.customData.value } : {}),
          content_type: payload.customData?.content_type || "product",
          ...(payload.customData?.content_ids?.length
            ? { content_ids: payload.customData.content_ids }
            : {}),
          ...(payload.customData?.contents?.length
            ? { contents: payload.customData.contents }
            : {}),
          ...(payload.customData?.order_id ? { order_id: payload.customData.order_id } : {}),
        },
      };

      const url = `https://graph.facebook.com/${this.apiVersion}/${pixelId}/events?access_token=${accessToken}`;

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          data: [eventData],
        }),
        signal: AbortSignal.timeout(10000),
      });

      const result = await response.json();

      if (!response.ok) {
        logger.error(
          `[MetaCAPI] Failed to dispatch ${payload.eventName} (${payload.eventId}): ${JSON.stringify(
            result
          )}`
        );
        return false;
      }

      logger.info(
        `[MetaCAPI] Successfully dispatched ${payload.eventName} (${payload.eventId}) with status ${response.status}.`
      );
      return true;
    } catch (err: any) {
      logger.error(
        `[MetaCAPI] Unexpected error dispatching ${payload.eventName} (${payload.eventId}): ${err.message}`
      );
      return false;
    }
  }

  /**
   * Helper to dispatch Purchase event on order confirmation.
   */
  static async trackPurchase(
    order: any,
    clientIp?: string,
    clientUserAgent?: string,
    user?: any
  ): Promise<void> {
    if (!order) return;

    const eventId = String(order.orderNumber || order._id || order.id || "");
    if (!eventId) return;

    const email =
      order.shippingAddress?.email ||
      order.guestEmail ||
      order.customerEmail ||
      order.customer?.email ||
      user?.email;
    const phone = order.shippingAddress?.phone || order.customer?.phone || user?.phone;
    const parsedFromFullName = splitFullName(order.shippingAddress?.fullName || user?.name);
    const firstName =
      order.shippingAddress?.firstName ||
      order.customer?.firstName ||
      user?.firstName ||
      parsedFromFullName.firstName;
    const lastName =
      order.shippingAddress?.lastName ||
      order.customer?.lastName ||
      user?.lastName ||
      parsedFromFullName.lastName;

    const items = (order.items || [])
      .map((i: any) => ({
        id: String(i?.sku || i?.productId || "").trim(),
        quantity: Math.max(1, Number(i?.quantity) || 1),
        item_price: Number(i?.unitPrice ?? i?.price ?? 0),
      }))
      .filter((i: any) => Boolean(i.id));

    await this.sendEvent({
      eventName: "Purchase",
      eventId,
      userData: {
        email,
        phone,
        firstName,
        lastName,
        city: order.shippingAddress?.city,
        state: order.shippingAddress?.state,
        pincode: order.shippingAddress?.pincode,
        country: order.shippingAddress?.country || "India",
        clientIp,
        clientUserAgent,
      },
      customData: {
        currency: order.pricing?.currency || "INR",
        value: Number(order.pricing?.total ?? order.totalAmount ?? 0),
        content_type: "product",
        content_ids: items.map((i: any) => i.id),
        contents: items,
        order_id: eventId,
      },
    });
  }

  /**
   * Requests Meta's Open Graph scraper to fetch and cache metadata for a public product URL.
   * Safe to call fire-and-forget: never throws and never logs credentials.
   */
  static async requestUrlScrape(
    urlOrSlug: string,
    options?: { force?: boolean }
  ): Promise<MetaScrapeResult> {
    const { token, source: tokenSource } = this.resolveScrapeAccessToken();
    if (!token) {
      logger.info(
        "[MetaScrape] Skipped URL scrape: configure FB_SCRAPE_ACCESS_TOKEN, FB_APP_ID+FB_APP_SECRET, or FB_ACCESS_TOKEN."
      );
      return { ok: false, skipped: true, reason: "missing_token" };
    }

    const normalized = this.normalizeScrapeTargetUrl(urlOrSlug);
    if (!normalized.url) {
      return {
        ok: false,
        skipped: true,
        reason: normalized.reason || "invalid_or_non_public_url",
      };
    }

    const targetUrl = normalized.url;
    const now = Date.now();
    if (!options?.force) {
      const previousAttempt = this.lastScrapeAttemptAt.get(targetUrl);
      if (previousAttempt !== undefined && now - previousAttempt < META_SCRAPE_COOLDOWN_MS) {
        return { ok: false, skipped: true, url: targetUrl, reason: "cooldown" };
      }
    }
    this.recordScrapeAttempt(targetUrl, now);

    try {
      const endpoint = `https://graph.facebook.com/${this.apiVersion}/`;
      const body = new URLSearchParams({
        id: targetUrl,
        scrape: "true",
        access_token: token,
      }).toString();

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
        signal: AbortSignal.timeout(8000),
      });

      const appUsageHeader = response.headers?.get?.("x-app-usage") ?? null;
      const nearRateLimit = this.isAppUsageNearLimit(appUsageHeader);
      const result = await response.json().catch(() => null);

      if (!response.ok || result?.error) {
        const errorCode =
          result?.error?.code !== undefined ? Number(result.error.code) : undefined;
        const errorType = String(result?.error?.type || "");
        const errorMessage = String(result?.error?.message || `HTTP ${response.status}`);
        const rateLimited =
          nearRateLimit ||
          response.status === 429 ||
          (errorCode !== undefined && META_RATE_LIMIT_ERROR_CODES.has(errorCode));
        const authError =
          !rateLimited &&
          (response.status === 401 ||
            (errorCode !== undefined && META_AUTH_ERROR_CODES.has(errorCode)) ||
            (errorCode === 100 && /access.?token|oauth|permission/i.test(errorMessage)) ||
            errorType === "OAuthException");

        if (authError) {
          logger.warn(
            { url: targetUrl, status: response.status, errorCode, tokenSource, errorMessage },
            "[MetaScrape] Authentication/permission error. Set FB_APP_ID+FB_APP_SECRET or FB_SCRAPE_ACCESS_TOKEN for URL scraping."
          );
        } else {
          logger.warn(
            {
              url: targetUrl,
              status: response.status,
              errorCode,
              tokenSource,
              rateLimited,
              errorMessage,
            },
            "[MetaScrape] Meta URL scrape request failed."
          );
        }

        return {
          ok: false,
          url: targetUrl,
          status: response.status,
          errorCode,
          errorMessage,
          rateLimited,
          authError,
        };
      }

      logger.info(
        { url: targetUrl, status: response.status, tokenSource, nearRateLimit },
        "[MetaScrape] Successfully scraped product URL into Meta Open Graph cache."
      );
      return {
        ok: true,
        url: targetUrl,
        status: response.status,
        ...(nearRateLimit ? { rateLimited: true } : {}),
      };
    } catch (err: any) {
      const errorMessage = err?.message || "Unknown scrape error";
      logger.warn(
        { url: targetUrl, tokenSource, errorMessage },
        "[MetaScrape] Network or timeout error while requesting Meta URL scrape."
      );
      return {
        ok: false,
        url: targetUrl,
        errorMessage,
      };
    }
  }
}
