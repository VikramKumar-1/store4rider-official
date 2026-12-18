import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const setTokenMock = vi.fn();

vi.mock("@/stores/useAuthStore", () => ({
  useAuthStore: {
    getState: () => ({
      token: "expired_admin_token",
      setToken: setTokenMock,
    }),
  },
}));

import { revalidateStorefrontPaths } from "../revalidateStorefront";

describe("revalidateStorefrontPaths", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("refreshes the admin session on 401 and retries /api/revalidate once", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 401 } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { accessToken: "fresh_admin_token" } }),
      } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200 } as Response);

    globalThis.fetch = fetchMock as any;

    revalidateStorefrontPaths(["/", "/products"]);

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    expect(fetchMock.mock.calls[0][0]).toBe("/revalidate-storefront");
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/\/auth\/refresh$/);
    expect(setTokenMock).toHaveBeenCalledWith("fresh_admin_token");
    expect(fetchMock.mock.calls[2][0]).toBe("/revalidate-storefront");
    expect(fetchMock.mock.calls[2][1]).toEqual(
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer fresh_admin_token",
        }),
      })
    );
  });
});
