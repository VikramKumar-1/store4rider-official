import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/core/utils/urlRedirects", async () => {
  const actual = await vi.importActual<typeof import("@/core/utils/urlRedirects")>(
    "@/core/utils/urlRedirects"
  );
  return {
    ...actual,
    getCachedUrlRedirectMap: vi.fn().mockResolvedValue(new Map()),
  };
});

import { middleware } from "../proxy";

function createRequest(path: string, userAgent: string, host = "store4riders.com"): NextRequest {
  return new NextRequest(`https://${host}${path}`, {
    headers: {
      host,
      "user-agent": userAgent,
    },
  });
}

describe("Storefront Edge middleware bot shield and redirects", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks bandwidth-hogging scraper bots with 403", async () => {
    const blockedAgents = [
      "Mozilla/5.0 (compatible; Bytespider)",
      "CCBot/2.0 (https://commoncrawl.org/faq/)",
      "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
      "Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)",
      "Mozilla/5.0 (compatible; DotBot/1.2; +https://opensiteexplorer.org/dotbot)",
      "Mozilla/5.0 (compatible; MJ12bot/v1.4.8; http://mj12bot.com/)",
    ];

    for (const ua of blockedAgents) {
      const res = await middleware(createRequest("/motorcycle-helmets", ua));
      expect(res.status).toBe(403);
    }
  });

  it("allows Googlebot, Bingbot, AI search crawlers, and normal browsers", async () => {
    const allowedAgents = [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot",
      "Mozilla/5.0 (compatible; Claude-Web/1.0)",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
    ];

    for (const ua of allowedAgents) {
      const res = await middleware(createRequest("/motorcycle-helmets", ua));
      expect(res.status).toBe(200);
    }
  });

  it("preserves query params when redirecting legacy .html URLs", async () => {
    const res = await middleware(
      createRequest(
        "/agv-k1-s-helmet.html?color=Black",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0"
      )
    );
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://store4riders.com/agv-k1-s-helmet?color=Black");
  });

  it("strips trailing slashes after .html when redirecting legacy URLs", async () => {
    const res = await middleware(
      createRequest(
        "/agv-k1-s-helmet.html/",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0"
      )
    );
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://store4riders.com/agv-k1-s-helmet");
  });

  it("blocks Chrome DevTools /.well-known/appspecific/ probes with 404 before routing", async () => {
    const res = await middleware(
      createRequest(
        "/.well-known/appspecific/com.chrome.devtools.json",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/136.0.0.0",
        "localhost:3000"
      )
    );
    expect(res.status).toBe(404);
  });

  it("allows /.well-known/ard.json through edge proxy without redirecting or blocking", async () => {
    const res = await middleware(
      createRequest(
        "/.well-known/ard.json",
        "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 Chrome-Lighthouse",
        "www.store4riders.com"
      )
    );
    expect(res.status).toBe(200);
  });

  it("301 redirects mail subdomain requests to canonical www.store4riders.com", async () => {
    const res = await middleware(
      createRequest(
        "/brands/store4riders?page=2",
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        "mail.store4riders.com"
      )
    );
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://www.store4riders.com/brands/store4riders?page=2");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("301 redirects legacy /index.php Magento URLs to clean storefront routes", async () => {
    const loginRes = await middleware(
      createRequest(
        "/index.php/customer/account/login",
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        "www.store4riders.com"
      )
    );
    expect(loginRes.status).toBe(301);
    expect(loginRes.headers.get("location")).toBe("https://www.store4riders.com/login");

    const catalogRes = await middleware(
      createRequest(
        "/index.php/motorcycle-helmets",
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        "www.store4riders.com"
      )
    );
    expect(catalogRes.status).toBe(301);
    expect(catalogRes.headers.get("location")).toBe("https://www.store4riders.com/motorcycle-helmets");
  });

  it("uses x-forwarded-host and x-forwarded-proto instead of internal localhost request.url for redirects", async () => {
    const req = new NextRequest("http://localhost:3000/index.php/customer/account/login", {
      headers: {
        host: "localhost:3000",
        "x-forwarded-host": "www.store4riders.com",
        "x-forwarded-proto": "https",
        "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      },
    });
    const res = await middleware(req);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://www.store4riders.com/login");
  });
});
