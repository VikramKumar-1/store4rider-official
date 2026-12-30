import crypto from "crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { MetaConversionService } from "../MetaConversionService";

const sha256 = (v: string) => crypto.createHash("sha256").update(v.trim().toLowerCase()).digest("hex");

describe("MetaConversionService", () => {
  const originalEnv = process.env;
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      FB_PIXEL_ID: "709784930980372",
      FB_ACCESS_TOKEN: "test_token_123",
      NEXT_PUBLIC_SITE_URL: "https://www.store4riders.com",
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("sends SKU content_ids, pricing.total, unitPrice, event_id, and hashed address fields on trackPurchase", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ events_received: 1 }),
    });
    global.fetch = fetchMock as any;

    await MetaConversionService.trackPurchase(
      {
        _id: "67a1b2c3d4e5f67890123456",
        orderNumber: "S4R-2026-1001",
        items: [
          {
            productId: "67a1b2c3d4e5f67890123456",
            sku: "HGBAH-S-Black/Red",
            quantity: 2,
            unitPrice: 5498,
          },
        ],
        pricing: {
          currency: "INR",
          total: 10996,
        },
        shippingAddress: {
          fullName: "Vikram Kumar",
          email: "Vikram@Example.com",
          phone: "+91 98765-43210",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411001",
          country: "India",
        },
      },
      "203.0.113.10",
      "Mozilla/5.0"
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/709784930980372/events?access_token=test_token_123");

    const body = JSON.parse(init.body);
    const event = body.data[0];
    expect(event.event_name).toBe("Purchase");
    expect(event.event_id).toBe("S4R-2026-1001");
    expect(event.event_source_url).toBe("https://www.store4riders.com");
    expect(event.custom_data).toEqual({
      currency: "INR",
      value: 10996,
      content_type: "product",
      content_ids: ["HGBAH-S-Black/Red"],
      contents: [{ id: "HGBAH-S-Black/Red", quantity: 2, item_price: 5498 }],
      order_id: "S4R-2026-1001",
    });
    expect(event.user_data).toMatchObject({
      em: [sha256("vikram@example.com")],
      ph: [sha256("919876543210")],
      fn: [sha256("vikram")],
      ln: [sha256("kumar")],
      ct: [sha256("pune")],
      st: [sha256("maharashtra")],
      zp: [sha256("411001")],
      country: [sha256("in")],
      client_ip_address: "203.0.113.10",
      client_user_agent: "Mozilla/5.0",
    });
  });

  it("includes fbp and fbc unhashed when passed via sendEvent", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ events_received: 1 }),
    });
    global.fetch = fetchMock as any;

    const ok = await MetaConversionService.sendEvent({
      eventName: "Purchase",
      eventId: "S4R-2026-1002",
      userData: {
        email: "a@b.com",
        fbp: "fb.1.1700000000.123456789",
        fbc: "fb.1.1700000000.AbCdEf",
      },
      customData: {
        currency: "INR",
        value: 1200,
        content_ids: ["SKU-1"],
      },
    });

    expect(ok).toBe(true);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.data[0].user_data.fbp).toBe("fb.1.1700000000.123456789");
    expect(body.data[0].user_data.fbc).toBe("fb.1.1700000000.AbCdEf");
  });

  it("falls back to totalAmount/productId/price gracefully and never throws on network errors", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("timeout")) as any;

    await expect(
      MetaConversionService.trackPurchase({
        _id: "67a1b2c3d4e5f67890123999",
        totalAmount: 999,
        items: [{ productId: "67a1b2c3d4e5f67890123999", quantity: 1, price: 999 }],
      })
    ).resolves.toBeUndefined();
  });

  it("skips dispatch safely when FB_ACCESS_TOKEN is not configured", async () => {
    delete process.env.FB_ACCESS_TOKEN;
    const fetchMock = vi.fn();
    global.fetch = fetchMock as any;

    const ok = await MetaConversionService.sendEvent({
      eventName: "Purchase",
      eventId: "S4R-SKIP",
      userData: {},
    });

    expect(ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe("requestUrlScrape", () => {
    const makeResponse = (options: {
      ok: boolean;
      status: number;
      body: unknown;
      headers?: Record<string, string>;
    }) => ({
      ok: options.ok,
      status: options.status,
      headers: new Headers(options.headers || {}),
      json: async () => options.body,
    });

    it("prefers FB_SCRAPE_ACCESS_TOKEN over app token and FB_ACCESS_TOKEN and posts form body without token in URL", async () => {
      process.env.FB_SCRAPE_ACCESS_TOKEN = "scrape_token_1";
      process.env.FB_APP_ID = "12345";
      process.env.FB_APP_SECRET = "secret_abc";
      process.env.FB_ACCESS_TOKEN = "capi_token";

      const fetchMock = vi.fn().mockResolvedValue(
        makeResponse({ ok: true, status: 200, body: { id: "https://www.store4riders.com/p-priority" } })
      );
      global.fetch = fetchMock as any;

      const res = await MetaConversionService.requestUrlScrape("p-priority", { force: true });
      expect(res).toEqual({
        ok: true,
        url: "https://www.store4riders.com/p-priority",
        status: 200,
      });

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://graph.facebook.com/v19.0/");
      expect(url).not.toContain("scrape_token_1");
      expect(init.method).toBe("POST");
      expect(init.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
      const params = new URLSearchParams(init.body);
      expect(params.get("id")).toBe("https://www.store4riders.com/p-priority");
      expect(params.get("scrape")).toBe("true");
      expect(params.get("access_token")).toBe("scrape_token_1");
    });

    it("falls back to FB_APP_ID|FB_APP_SECRET before FB_ACCESS_TOKEN", async () => {
      delete process.env.FB_SCRAPE_ACCESS_TOKEN;
      process.env.FB_APP_ID = "12345";
      process.env.FB_APP_SECRET = "secret_abc";
      process.env.FB_ACCESS_TOKEN = "capi_token";

      const fetchMock = vi.fn().mockResolvedValue(
        makeResponse({ ok: true, status: 200, body: {} })
      );
      global.fetch = fetchMock as any;

      const res = await MetaConversionService.requestUrlScrape("/p-app-token/", { force: true });
      expect(res.ok).toBe(true);
      const params = new URLSearchParams(fetchMock.mock.calls[0][1].body);
      expect(params.get("id")).toBe("https://www.store4riders.com/p-app-token");
      expect(params.get("access_token")).toBe("12345|secret_abc");
    });

    it("falls back to FB_ACCESS_TOKEN when dedicated scrape/app credentials are absent", async () => {
      delete process.env.FB_SCRAPE_ACCESS_TOKEN;
      delete process.env.FB_APP_ID;
      delete process.env.FB_APP_SECRET;
      process.env.FB_ACCESS_TOKEN = "capi_only_token";

      const fetchMock = vi.fn().mockResolvedValue(
        makeResponse({ ok: true, status: 200, body: {} })
      );
      global.fetch = fetchMock as any;

      const res = await MetaConversionService.requestUrlScrape("p-capi-fallback", { force: true });
      expect(res.ok).toBe(true);
      const params = new URLSearchParams(fetchMock.mock.calls[0][1].body);
      expect(params.get("access_token")).toBe("capi_only_token");
    });

    it("skips safely when no Meta token is configured", async () => {
      delete process.env.FB_SCRAPE_ACCESS_TOKEN;
      delete process.env.FB_APP_ID;
      delete process.env.FB_APP_SECRET;
      delete process.env.FB_ACCESS_TOKEN;

      const fetchMock = vi.fn();
      global.fetch = fetchMock as any;

      const res = await MetaConversionService.requestUrlScrape("p-no-token", { force: true });
      expect(res).toEqual({ ok: false, skipped: true, reason: "missing_token" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("filters FRONTEND_URL to pick a valid public HTTPS origin and skips dev/admin origins", async () => {
      delete process.env.NEXT_PUBLIC_SITE_URL;
      delete process.env.NEXT_PUBLIC_APP_URL;
      delete process.env.STOREFRONT_URL;
      process.env.FRONTEND_URL =
        "http://localhost:3000, https://admin.store4riders.com, https://www.store4riders.com";

      const fetchMock = vi.fn().mockResolvedValue(
        makeResponse({ ok: true, status: 200, body: {} })
      );
      global.fetch = fetchMock as any;

      const res = await MetaConversionService.requestUrlScrape("p-origin-filter", { force: true });
      expect(res.ok).toBe(true);
      expect(res.url).toBe("https://www.store4riders.com/p-origin-filter");

      process.env.FRONTEND_URL = "http://localhost:3000, https://staging.store4riders.com";
      const skipped = await MetaConversionService.requestUrlScrape("p-no-public-origin", {
        force: true,
      });
      expect(skipped).toEqual({ ok: false, skipped: true, reason: "missing_origin" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("rejects non-HTTPS, localhost, and staging full URLs", async () => {
      const fetchMock = vi.fn();
      global.fetch = fetchMock as any;

      expect(
        await MetaConversionService.requestUrlScrape("http://www.store4riders.com/item", {
          force: true,
        })
      ).toEqual({ ok: false, skipped: true, reason: "invalid_or_non_public_url" });
      expect(
        await MetaConversionService.requestUrlScrape("https://localhost:3000/item", {
          force: true,
        })
      ).toEqual({ ok: false, skipped: true, reason: "invalid_or_non_public_url" });
      expect(
        await MetaConversionService.requestUrlScrape("https://admin.store4riders.com/item", {
          force: true,
        })
      ).toEqual({ ok: false, skipped: true, reason: "invalid_or_non_public_url" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("deduplicates repeated scrapes within cooldown unless force is true", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        makeResponse({ ok: true, status: 200, body: {} })
      );
      global.fetch = fetchMock as any;

      const first = await MetaConversionService.requestUrlScrape("p-cooldown-unique-1");
      const second = await MetaConversionService.requestUrlScrape("p-cooldown-unique-1");
      const forced = await MetaConversionService.requestUrlScrape("p-cooldown-unique-1", {
        force: true,
      });

      expect(first.ok).toBe(true);
      expect(second).toEqual({
        ok: false,
        skipped: true,
        url: "https://www.store4riders.com/p-cooldown-unique-1",
        reason: "cooldown",
      });
      expect(forced.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("sets rateLimited=true when X-App-Usage reaches 75 even on HTTP 200", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        makeResponse({
          ok: true,
          status: 200,
          body: { id: "https://www.store4riders.com/p-usage" },
          headers: { "x-app-usage": JSON.stringify({ call_count: 80, total_cputime: 10, total_time: 5 }) },
        })
      );
      global.fetch = fetchMock as any;

      const res = await MetaConversionService.requestUrlScrape("p-usage", { force: true });
      expect(res).toEqual({
        ok: true,
        url: "https://www.store4riders.com/p-usage",
        status: 200,
        rateLimited: true,
      });
    });

    it("classifies Meta OAuthException rate limit codes as rateLimited rather than authError", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        makeResponse({
          ok: false,
          status: 400,
          body: { error: { code: 17, type: "OAuthException", message: "User request limit reached" } },
        })
      );
      global.fetch = fetchMock as any;

      const res = await MetaConversionService.requestUrlScrape("p-rl-code", { force: true });
      expect(res.ok).toBe(false);
      expect(res.rateLimited).toBe(true);
      expect(res.authError).toBe(false);
      expect(res.errorCode).toBe(17);
    });

    it("classifies Meta OAuthException token/permission errors as authError", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        makeResponse({
          ok: false,
          status: 400,
          body: { error: { code: 190, type: "OAuthException", message: "Invalid OAuth access token" } },
        })
      );
      global.fetch = fetchMock as any;

      const res = await MetaConversionService.requestUrlScrape("p-auth-err", { force: true });
      expect(res.ok).toBe(false);
      expect(res.authError).toBe(true);
      expect(res.rateLimited).toBe(false);
      expect(res.errorCode).toBe(190);
    });

    it("returns failure result without throwing on network errors", async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error("aborted")) as any;

      const res = await MetaConversionService.requestUrlScrape("p-net-err", { force: true });
      expect(res).toEqual({
        ok: false,
        url: "https://www.store4riders.com/p-net-err",
        errorMessage: "aborted",
      });
    });
  });
});
