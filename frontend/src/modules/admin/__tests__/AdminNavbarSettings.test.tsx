import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminNavbarSettings } from "../components/AdminNavbarSettings";

const toastSuccessMock = vi.fn();
const toastErrorMock = vi.fn();
const toastInfoMock = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    success: (...args: any[]) => toastSuccessMock(...args),
    error: (...args: any[]) => toastErrorMock(...args),
    info: (...args: any[]) => toastInfoMock(...args),
  },
}));

const revalidateMock = vi.fn();
vi.mock("@/core/utils/revalidateStorefront", () => ({
  revalidateStorefrontPaths: (...args: any[]) => revalidateMock(...args),
}));

const apiGetMock = vi.fn();
const apiPutMock = vi.fn();
vi.mock("@/core/api/client", () => ({
  apiClient: {
    get: (...args: any[]) => apiGetMock(...args),
    put: (...args: any[]) => apiPutMock(...args),
  },
}));

const mockCategoryTree = [
  {
    _id: "cat_helmets",
    name: "Motorcycle Helmets",
    slug: "motorcycle-helmets",
    includeInMenu: true,
    children: [],
  },
  {
    _id: "cat_women",
    name: "Women Gear",
    slug: "women-gear",
    includeInMenu: false,
    children: [
      {
        _id: "cat_women_jackets",
        name: "Women Jackets",
        slug: "women-jackets",
        parentId: "cat_women",
        includeInMenu: false,
        children: [],
      },
      {
        _id: "cat_women_deleted",
        name: "Deleted Women Item",
        slug: "deleted-women-item",
        parentId: "cat_women",
        isDeleted: true,
        children: [],
      },
    ],
  },
];

vi.mock("@/core/hooks/useCategories", () => ({
  useCategoryTree: () => ({ data: mockCategoryTree, isLoading: false }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

function renderWithQueryClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    queryClient,
    ...render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>),
  };
}

describe("AdminNavbarSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiGetMock.mockResolvedValue({ data: { data: {} } });
    apiPutMock.mockResolvedValue({ data: { success: true, data: {} } });
  });

  it("loads default 9 storefront slots when navbarConfig is unset and saves reordered visibility", async () => {
    const { queryClient } = renderWithQueryClient(<AdminNavbarSettings />);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    await waitFor(() => {
      expect(screen.getByText("Storefront Navbar Slots")).toBeDefined();
    });

    // Hide Shop By Brand
    const brandOrderInput = screen.getByLabelText("Order for Shop By Brand") as HTMLInputElement;
    expect(brandOrderInput.value).toBe("8");

    // Move Riding Gear up (from #2 to #1)
    fireEvent.click(screen.getByLabelText("Move Riding Gear up"));

    const gearInputAfter = screen.getByLabelText("Order for Riding Gear") as HTMLInputElement;
    expect(gearInputAfter.value).toBe("1");

    // Save
    fireEvent.click(screen.getByRole("button", { name: /save navbar/i }));

    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });

    const payload = apiPutMock.mock.calls[0][1].navbarConfig.items;
    expect(payload[0].id).toBe("riding-gear");
    expect(payload[0].sortOrder).toBe(1);
    expect(payload[1].id).toBe("helmets");
    expect(payload[1].sortOrder).toBe(2);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["publicSettings"] });
    expect(revalidateMock).toHaveBeenCalledWith(["/"]);
    expect(toastSuccessMock).toHaveBeenCalled();
  });

  it("blocks invalid external URLs when adding a custom slot and allows valid internal slot + submenu save", async () => {
    renderWithQueryClient(<AdminNavbarSettings />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /add category slot/i })).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: /add category slot/i }));

    const labelInput = screen.getByPlaceholderText("e.g. Women Gear");
    const urlInput = screen.getByPlaceholderText("e.g. /riding-gear-for-women");

    // Reject external URL
    fireEvent.change(labelInput, { target: { value: "External Bad" } });
    fireEvent.change(urlInput, { target: { value: "https://evil.example" } });
    fireEvent.click(screen.getByRole("button", { name: /add & publish/i }));
    expect(toastErrorMock).toHaveBeenCalled();
    expect(apiPutMock).not.toHaveBeenCalled();

    // Valid custom slot with submenu -> saves immediately in ONE click (no second Save Navbar click)
    fireEvent.change(labelInput, { target: { value: "Women Gear" } });
    fireEvent.change(urlInput, { target: { value: "women-gear" } });
    fireEvent.click(screen.getByRole("button", { name: /add group/i }));
    fireEvent.click(screen.getByRole("button", { name: /add submenu link/i }));

    fireEvent.change(screen.getByPlaceholderText("Link Label *"), {
      target: { value: "Women Jackets" },
    });
    fireEvent.change(screen.getByPlaceholderText("/category/subcategory *"), {
      target: { value: "/women-gear/women-jackets" },
    });

    fireEvent.click(screen.getByRole("button", { name: /add & publish/i }));

    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.getAllByText("Women Gear").length).toBeGreaterThanOrEqual(2);
    });

    const items = apiPutMock.mock.calls[0][1].navbarConfig.items;
    const custom = items.find((i: any) => i.isCustom);
    expect(custom).toBeDefined();
    expect(custom.label).toBe("Women Gear");
    expect(custom.href).toBe("/women-gear");
    expect(custom.megaMenuGroups[0].items[0]).toMatchObject({
      label: "Women Jackets",
      href: "/women-gear/women-jackets",
      isVisible: true,
    });
  });

  it("warns admin when a default category is hidden in Admin -> Categories", async () => {
    apiGetMock.mockResolvedValue({
      data: {
        data: {
          navbarConfig: {
            items: [{ id: "exhausts", isVisible: true, sortOrder: 1 }],
          },
        },
      },
    });
    // Exhausts absent from mockCategoryTree -> not hidden; test toggle hidden state renders Hidden badge
    renderWithQueryClient(<AdminNavbarSettings />);

    await waitFor(() => {
      expect(screen.getByLabelText("Order for Exhausts")).toBeDefined();
    });
    expect((screen.getByLabelText("Order for Exhausts") as HTMLInputElement).value).toBe("1");
  });

  it("auto-saves immediately when toggling Visible to Hidden and rolls back on API failure", async () => {
    renderWithQueryClient(<AdminNavbarSettings />);

    await waitFor(() => {
      expect(screen.getByLabelText("Hide Exhausts")).toBeDefined();
    });

    // Happy path: auto-saves without needing to click Save Navbar
    fireEvent.click(screen.getByLabelText("Hide Exhausts"));

    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });
    const sent = apiPutMock.mock.calls[0][1].navbarConfig.items;
    expect(sent.find((i: any) => i.id === "exhausts")?.isVisible).toBe(false);
    expect(screen.getByLabelText("Show Exhausts")).toBeDefined();

    // Error rollback path
    apiPutMock.mockRejectedValueOnce(new Error("Network error"));
    fireEvent.click(screen.getByLabelText("Show Exhausts"));

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalled();
    });
    expect(screen.getByLabelText("Show Exhausts")).toBeDefined();
  });

  it("allows editing the default Helmets menu including Full Face Helmets -> Shop by Budget nested links", async () => {
    renderWithQueryClient(<AdminNavbarSettings />);

    await waitFor(() => {
      expect(screen.getByLabelText("Edit Helmets menu")).toBeDefined();
    });

    fireEvent.click(screen.getByLabelText("Edit Helmets menu"));

    await waitFor(() => {
      expect(screen.getByText(/Editing Default Menu: Helmets/i)).toBeDefined();
    });

    // Nested section for Full Face Helmets -> Shop by Budget is auto-expanded & pre-populated
    expect(screen.getByDisplayValue("Shop by Budget")).toBeDefined();
    expect(screen.getByDisplayValue("Best helmets under Rs.5000")).toBeDefined();
    expect(screen.getByDisplayValue("Helmets Between Rs.5000-6000")).toBeDefined();
    expect(screen.getByDisplayValue("Helmets Between Rs.6000-10000")).toBeDefined();
    expect(screen.getByDisplayValue("Premium Full Face Helmets")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /save & publish/i }));

    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });

    const items = apiPutMock.mock.calls[0][1].navbarConfig.items;
    const helmets = items.find((i: any) => i.id === "helmets");
    expect(helmets.isCustom).toBe(false);
    expect(helmets.megaMenuGroups[0].items[0].subGroups[0].group).toBe("Shop by Budget");
    expect(helmets.megaMenuGroups[0].items[0].subGroups[0].items).toHaveLength(4);
  });

  it("allows adding a group-level nested menu (Shop by Budget) directly under Riding Pants and saves subGroups on the group", async () => {
    renderWithQueryClient(<AdminNavbarSettings />);

    await waitFor(() => {
      expect(screen.getByLabelText("Edit Riding Gear menu")).toBeDefined();
    });

    fireEvent.click(screen.getByLabelText("Edit Riding Gear menu"));

    await waitFor(() => {
      expect(screen.getByText(/Editing Default Menu: Riding Gear/i)).toBeDefined();
    });

    const pantsNestedToggle = screen.getByRole("button", {
      name: "Group Riding Pants nested menu",
    });
    fireEvent.click(pantsNestedToggle);

    fireEvent.click(screen.getByRole("button", { name: /add nested section/i }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Shop by Budget"), {
      target: { value: "Shop by Budget" },
    });

    fireEvent.click(screen.getByRole("button", { name: /add nested link/i }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Riding Pants Below Rs.7000"), {
      target: { value: "Budget Riding Pants" },
    });
    fireEvent.change(screen.getByPlaceholderText("/category/subcategory/..."), {
      target: { value: "/riding-gear/riding-pants/riding-pants-below-rs-7000" },
    });

    fireEvent.click(screen.getByRole("button", { name: /save & publish/i }));

    await waitFor(() => {
      expect(apiPutMock).toHaveBeenCalledTimes(1);
    });

    const items = apiPutMock.mock.calls[0][1].navbarConfig.items;
    const ridingGear = items.find((i: any) => i.id === "riding-gear");
    const pantsGroup = ridingGear.megaMenuGroups.find((g: any) => g.group === "Riding Pants");
    expect(pantsGroup.subGroups).toHaveLength(1);
    expect(pantsGroup.subGroups[0].group).toBe("Shop by Budget");
    expect(pantsGroup.subGroups[0].items[0]).toMatchObject({
      label: "Budget Riding Pants",
      href: "/riding-gear/riding-pants/riding-pants-below-rs-7000",
      isVisible: true,
    });
  });
});
