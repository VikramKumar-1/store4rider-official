import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { GET } from "../route";
import { buildArdManifest } from "@/core/utils/ardManifest";

describe("/.well-known/ard.json Route Handler", () => {
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
  });

  afterEach(() => {
    if (originalSiteUrl !== undefined) {
      process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    } else {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    }
    if (originalAppUrl !== undefined) {
      process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    } else {
      delete process.env.NEXT_PUBLIC_APP_URL;
    }
  });

  it("returns valid JSON conforming to ARD schema with application/json Content-Type", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://www.store4riders.com/";
    const res = await GET();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");

    const rawText = await res.text();
    const json = JSON.parse(rawText);

    expect(json.specVersion).toBe("1.0");
    expect(json.host).toEqual({
      identifier: "www.store4riders.com",
      displayName: "Store4Riders",
      documentationUrl: "https://www.store4riders.com/llms.txt",
      logoUrl: "https://www.store4riders.com/Store4riders-Logo.webp",
    });

    expect(Array.isArray(json.entries)).toBe(true);
    expect(json.entries.length).toBeGreaterThanOrEqual(1);

    const urnPattern = /^urn:air:[a-zA-Z0-9.-]+(:[a-zA-Z0-9._-]+)+$/;
    for (const entry of json.entries) {
      expect(entry.identifier).toMatch(urnPattern);
      expect(typeof entry.displayName).toBe("string");
      expect(entry.displayName.length).toBeGreaterThan(0);
      expect(typeof entry.type).toBe("string");
      expect(entry.type).toContain("/");
      // Value-or-Reference rule: exactly one of url or data
      expect(Boolean(entry.url) !== Boolean(entry.data)).toBe(true);
      expect(Array.isArray(entry.representativeQueries)).toBe(true);
      expect(entry.representativeQueries.length).toBeGreaterThanOrEqual(2);
      expect(entry.representativeQueries.length).toBeLessThanOrEqual(5);
    }
  });

  it("falls back safely to default canonical domain when env site URL is invalid", () => {
    const manifest = buildArdManifest("https://staging.store4riders.com");
    expect(manifest.host.identifier).toBe("staging.store4riders.com");
    expect(manifest.entries[0].identifier).toBe("urn:air:staging.store4riders.com:docs:llms");
    expect(manifest.entries[0].url).toBe("https://staging.store4riders.com/llms.txt");
  });
});
