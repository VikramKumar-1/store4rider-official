import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/core/config/env", () => ({
  ENV: {
    FRONTEND_URL: "https://www.store4riders.com,https://admin.store4riders.com",
    REVALIDATION_SECRET: "test-secret-123",
  },
}));

vi.mock("@/core/utils/logger", () => ({
  logger: {
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}));

import {
  collectProductRevalidatePaths,
  triggerStorefrontRevalidation,
} from "../storefrontRevalidate";

describe("storefrontRevalidate", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("collects PDP, listing, category, and brand paths for a product", () => {
    const paths = collectProductRevalidatePaths({
      slug: "ls2-ff800-storm-ii",
      categorySlugs: ["motorcycle-helmets", "full-face-helmets"],
      hiddenCategorySlugs: ["ls2-ff800-storm-ii-helmets-touring-range"],
      brand: "LS2 Helmets",
    });

    expect(paths).toContain("/");
    expect(paths).toContain("/products");
    expect(paths).toContain("/sale");
    expect(paths).toContain("/ls2-ff800-storm-ii");
    expect(paths).toContain("/motorcycle-helmets");
    expect(paths).toContain("/ls2-ff800-storm-ii-helmets-touring-range");
    expect(paths).toContain("/brands/ls2-helmets");
  });

  it("posts sanitized paths only to non-admin storefront origins with x-revalidate-secret", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 } as Response);
    globalThis.fetch = fetchMock as any;

    triggerStorefrontRevalidation(["/", "/ls2-ff800-storm-ii", "//bad-path", "/../etc/passwd"]);

    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://www.store4riders.com/revalidate-storefront",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-revalidate-secret": "test-secret-123",
        },
        body: JSON.stringify({ paths: ["/", "/ls2-ff800-storm-ii"] }),
      })
    );
  });
});
