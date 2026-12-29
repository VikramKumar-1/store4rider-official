import { describe, it, expect, vi, beforeEach } from "vitest";
import { CategoryRepository } from "../category.repository";
import { CategoryModel } from "../category.model";

describe("CategoryRepository — Exact Slug & Alias Safety Regression Suite", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("matches exact slug without hijacking unrelated alias documents when updating by template slug", async () => {
    const findExactSpy = vi.spyOn(CategoryRepository, "findExactBySlug").mockResolvedValueOnce(null);
    const findByIdSpy = vi.spyOn(CategoryRepository, "findById");
    const saveSpy = vi.spyOn(CategoryModel.prototype, "save").mockImplementation(function (this: any) {
      return Promise.resolve({
        toObject: () => ({
          _id: "new_cleaners_tombstone",
          name: "Helmet Cleaners",
          slug: "helmet-cleaners",
          includeInMenu: false,
          isDeleted: true,
        }),
      });
    });

    const result = await CategoryRepository.update("helmet-cleaners", {
      name: "Helmet Cleaners",
      slug: "helmet-cleaners",
      includeInMenu: false,
      isDeleted: true,
    });

    expect(findExactSpy).toHaveBeenCalledWith("helmet-cleaners");
    // Crucial: must NOT fall back to alias lookup that could overwrite 'motorcycle-care'
    expect(findByIdSpy).not.toHaveBeenCalled();
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(result?.slug).toBe("helmet-cleaners");
    expect((result as any)?.isDeleted).toBe(true);
  });

  it("excludes only heavy HTML/SEO/spec fields in findAllForNav so includeInMenu and menu metadata remain intact", async () => {
    const selectMock = vi.fn().mockReturnValue({
      lean: () => ({
        exec: vi.fn().mockResolvedValue([
          { _id: "c1", name: "Hidden Cat", slug: "hidden-cat", includeInMenu: false, isDeleted: false },
        ]),
      }),
    });
    vi.spyOn(CategoryModel, "find").mockReturnValue({ select: selectMock } as any);

    const res = await CategoryRepository.findAllForNav();
    expect(selectMock).toHaveBeenCalledTimes(1);
    const selectArg = String(selectMock.mock.calls[0][0]);
    expect(selectArg).toContain("-description");
    expect(selectArg).toContain("-faqs");
    expect(selectArg).toContain("-sizeChart");
    expect(selectArg).not.toContain("-includeInMenu");
    expect(selectArg).not.toContain("-menuGroup");
    expect(selectArg).not.toContain("-isDeleted");
    expect(res[0].includeInMenu).toBe(false);
  });

  it("uses findExactBySlug for non-ObjectId updates even when slug changes so alias docs are never hijacked", async () => {
    const findExactSpy = vi.spyOn(CategoryRepository, "findExactBySlug").mockResolvedValueOnce(null);
    const findByIdSpy = vi.spyOn(CategoryRepository, "findById");
    const saveSpy = vi.spyOn(CategoryModel.prototype, "save").mockImplementation(function (this: any) {
      return Promise.resolve({
        toObject: () => ({
          _id: "new_custom_doc",
          name: "Sports Riding Shoes",
          slug: "sports-boots",
          description: "<p>Custom desc</p>",
        }),
      });
    });

    const result = await CategoryRepository.update("sports-riding-shoes", {
      name: "Sports Riding Shoes",
      slug: "sports-boots",
      description: "<p>Custom desc</p>",
    });

    expect(findExactSpy).toHaveBeenCalledWith("sports-riding-shoes");
    expect(findByIdSpy).not.toHaveBeenCalled();
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(result?.slug).toBe("sports-boots");
  });

  it("returns null instead of auto-creating a ghost document when a 24-hex ObjectId does not exist", async () => {
    const missingId = "507f1f77bcf86cd799439099";
    const findByIdSpy = vi.spyOn(CategoryRepository, "findById").mockResolvedValueOnce(null);
    const saveSpy = vi.spyOn(CategoryModel.prototype, "save");

    const result = await CategoryRepository.update(missingId, {
      name: "Deleted Category",
      slug: "deleted-category",
    });

    expect(findByIdSpy).toHaveBeenCalledWith(missingId);
    expect(saveSpy).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it("does not treat 12-character slugs like 'riding-boots' as MongoDB ObjectIds", async () => {
    const findByIdModelSpy = vi.spyOn(CategoryModel, "findById");
    vi.spyOn(CategoryModel, "findOne").mockReturnValue({
      lean: () => ({
        exec: vi.fn().mockResolvedValue({ _id: "cat_boots", name: "Riding Boots", slug: "riding-boots" }),
      }),
    } as any);

    const res = await CategoryRepository.findById("riding-boots");
    expect(findByIdModelSpy).not.toHaveBeenCalled();
    expect(res?.slug).toBe("riding-boots");
  });

  it("performs zero updateOne write mutations during findAll and findBySlug reads", async () => {
    const updateOneSpy = vi.spyOn(CategoryModel, "updateOne");
    vi.spyOn(CategoryModel, "find").mockReturnValue({
      lean: () => ({
        exec: vi.fn().mockResolvedValue([
          { _id: "c1", slug: "motorcycle-riding-boots", name: "Riding Boots" },
          { _id: "c2", slug: "motorcycle-bags-bike-luggage", name: "Luggage & Bags" },
        ]),
      }),
    } as any);
    vi.spyOn(CategoryModel, "findOne").mockReturnValue({
      lean: () => ({
        exec: vi.fn().mockResolvedValue({ _id: "c1", slug: "motorcycle-riding-boots", name: "Riding Boots" }),
      }),
    } as any);

    await CategoryRepository.findAll();
    await CategoryRepository.findBySlug("motorcycle-riding-boots");
    expect(updateOneSpy).not.toHaveBeenCalled();
  });
});
