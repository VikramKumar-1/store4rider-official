import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const { updateMutateMock } = vi.hoisted(() => ({
  updateMutateMock: vi.fn(),
}));

vi.mock("@/core/hooks/useCoupons", () => ({
  useCoupons: () => ({
    data: {
      items: [
        {
          _id: "coupon-active-1",
          code: "RIDE10",
          description: "10% off riding gear",
          discountType: "percentage",
          discountValue: 10,
          scope: "global",
          minOrderValue: 1000,
          usedCount: 2,
          expiryDate: "2027-01-31T00:00:00.000Z",
          isActive: true,
        },
        {
          _id: "coupon-inactive-2",
          code: "SAVE20",
          description: "20% off helmets",
          discountType: "percentage",
          discountValue: 20,
          scope: "global",
          minOrderValue: 2000,
          usedCount: 0,
          expiryDate: "2027-02-28T00:00:00.000Z",
          isActive: false,
        },
      ],
      totalCount: 2,
      page: 1,
      limit: 15,
      totalPages: 1,
    },
    isLoading: false,
  }),
  useCreateCoupon: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateCoupon: () => ({ mutate: updateMutateMock, isPending: false }),
  useDeleteCoupon: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/core/hooks/useBrands", () => ({
  useBrands: () => ({ data: [] }),
}));

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: [] }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { AdminCoupons } from "../AdminCoupons";

describe("AdminCoupons status toggle accessibility (RO3-003 / BUG-ADMIN-003)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("exposes role=switch, aria-checked, and descriptive aria-label for each coupon row and preserves toggle behavior", () => {
    render(<AdminCoupons />);

    const activeSwitch = screen.getByRole("switch", { name: "Toggle status for coupon RIDE10" });
    const inactiveSwitch = screen.getByRole("switch", { name: "Toggle status for coupon SAVE20" });

    expect(activeSwitch.getAttribute("aria-checked")).toBe("true");
    expect(inactiveSwitch.getAttribute("aria-checked")).toBe("false");
    expect(activeSwitch.className).toContain("focus-visible:ring-2");

    fireEvent.click(activeSwitch);
    expect(updateMutateMock).toHaveBeenCalledWith({
      id: "coupon-active-1",
      data: { isActive: false },
    });

    fireEvent.click(inactiveSwitch);
    expect(updateMutateMock).toHaveBeenCalledWith({
      id: "coupon-inactive-2",
      data: { isActive: true },
    });
  });
});
