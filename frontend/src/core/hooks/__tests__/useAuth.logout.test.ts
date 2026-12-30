import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const {
  replaceMock,
  logoutStoreMock,
  setLoggingOutMock,
  switchUserCartMock,
  apiPostMock,
} = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  logoutStoreMock: vi.fn(),
  setLoggingOutMock: vi.fn(),
  switchUserCartMock: vi.fn(),
  apiPostMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/stores/useAuthStore", () => {
  const state = {
    logout: logoutStoreMock,
    setLoggingOut: setLoggingOutMock,
    refreshToken: "test-refresh",
    setAuth: vi.fn(),
  };
  const hook = (selector?: (s: typeof state) => unknown) => (selector ? selector(state) : state);
  hook.getState = () => state;
  return { useAuthStore: hook };
});

vi.mock("@/stores/useCartStore", () => ({
  useCartStore: {
    getState: () => ({
      switchUserCart: switchUserCartMock,
    }),
  },
}));

vi.mock("@/core/api/client", async () => {
  const actual = await vi.importActual<typeof import("@/core/api/client")>("@/core/api/client");
  return {
    ...actual,
    apiClient: {
      post: (...args: any[]) => apiPostMock(...args),
    },
  };
});

import { useLogout } from "../useAuth";

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
}

describe("useLogout portal-aware redirect", () => {
  const originalLocation = window.location;

  const setLocation = (pathname: string, hostname = "www.store4riders.com") => {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        pathname,
        hostname,
      },
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    apiPostMock.mockResolvedValue({ data: { success: true } });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("redirects admin/staff logout on /admin/* to the admin login gate without ?expired=true", async () => {
    setLocation("/admin/orders", "www.store4riders.com");
    const { result } = renderHook(() => useLogout(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate();
    });

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/admin/rider-staff-gate");
    });
    expect(logoutStoreMock).toHaveBeenCalledWith("admin");
    expect(switchUserCartMock).not.toHaveBeenCalled();
  });

  it("redirects admin/staff logout on admin.* subdomain to /<secretPath>", async () => {
    setLocation("/shipping", "admin.store4riders.com");
    const { result } = renderHook(() => useLogout(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate();
    });

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/rider-staff-gate");
    });
    expect(logoutStoreMock).toHaveBeenCalledWith("admin");
  });

  it("keeps customer storefront logout redirecting to / and clearing user cart binding", async () => {
    setLocation("/account/orders", "www.store4riders.com");
    const { result } = renderHook(() => useLogout(), { wrapper: createWrapper() });

    await act(async () => {
      result.current.mutate();
    });

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/");
    });
    expect(logoutStoreMock).toHaveBeenCalledWith("customer");
    expect(switchUserCartMock).toHaveBeenCalledWith(null);
  });
});
