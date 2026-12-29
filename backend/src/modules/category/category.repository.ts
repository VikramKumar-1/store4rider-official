/**
 * @class CategoryRepository
 * @description Direct database access layer for Categories.
 * Keeps Mongoose specifics completely hidden from the Service layer.
 */
import { CategoryModel } from "./category.model";
import { ICategory } from "@store4riders/shared-types";
import { CATEGORY_ALIAS_MAP } from "../product/product.category-constants";

export class CategoryRepository {
  /**
   * Helper to resolve all direct and reverse aliases for a category slug.
   */
  private static getCategoryAliases(slug: string): string[] {
    const cleanSlug = slug.toLowerCase().trim();
    const aliasSet = new Set<string>();

    // 1. Direct aliases
    const direct = CATEGORY_ALIAS_MAP[cleanSlug] || [];
    for (const a of direct) aliasSet.add(a);

    // 2. Reverse aliases (where cleanSlug appears in another category's alias list)
    for (const [key, list] of Object.entries(CATEGORY_ALIAS_MAP)) {
      if (list.includes(cleanSlug)) {
        aliasSet.add(key);
        for (const a of list) aliasSet.add(a);
      }
    }

    aliasSet.delete(cleanSlug);
    return Array.from(aliasSet);
  }

  static async findAll(): Promise<ICategory[]> {
    return (await CategoryModel.find().lean().exec()) as unknown as ICategory[];
  }

  /**
   * Lightweight category fetch for storefront navigation menus.
   * Excludes heavy HTML description, FAQ, SEO, spec, and size-chart payloads
   * while preserving every menu/visibility field (includeInMenu, menuGroup, etc.).
   */
  static async findAllForNav(): Promise<ICategory[]> {
    return (await CategoryModel.find()
      .select(
        "-description -faqs -sizeChart -size_chart -metaDescription -metaKeywords -metaTitle -specDefinitions -filterConfig"
      )
      .lean()
      .exec()) as unknown as ICategory[];
  }

  static async findExactBySlug(slug: string): Promise<ICategory | null> {
    if (!slug) return null;
    const cleanSlug = slug.replace(/\.html$/i, "").toLowerCase().trim();
    const doc = await CategoryModel.findOne({ slug: cleanSlug }).lean().exec();
    return (doc as unknown as ICategory) || null;
  }

  static async findBySlug(slug: string): Promise<ICategory | null> {
    if (!slug) return null;
    const cleanSlug = slug.replace(/\.html$/i, "").toLowerCase().trim();
    const direct = await CategoryModel.findOne({ slug: cleanSlug }).lean().exec();
    if (direct) {
      return direct as unknown as ICategory;
    }

    // Try singular / plural
    const singular = cleanSlug.endsWith("s") ? cleanSlug.slice(0, -1) : `${cleanSlug}s`;
    const bySingular = await CategoryModel.findOne({ slug: singular }).lean().exec();
    if (bySingular) return bySingular as unknown as ICategory;

    // Try aliases from CATEGORY_ALIAS_MAP (bidirectional)
    const aliases = this.getCategoryAliases(cleanSlug);
    if (aliases.length > 0) {
      const byAlias = await CategoryModel.findOne({ slug: { $in: aliases } }).lean().exec();
      if (byAlias) return byAlias as unknown as ICategory;
    }

    return null;
  }

  static async create(data: Partial<ICategory>): Promise<ICategory> {
    const category = new CategoryModel(data);
    return (await category.save()).toObject() as ICategory;
  }

  /**
   * Robust category lookup by MongoDB ObjectId, slug, singular/plural, or alias.
   */
  static async findById(id: string): Promise<ICategory | null> {
    if (!id) return null;
    const cleanId = String(id).trim();

    // 1. Strict 24-hex MongoDB ObjectId check (avoids treating 12-char slugs like "riding-boots" as ObjectIds)
    if (/^[0-9a-fA-F]{24}$/.test(cleanId)) {
      const byId = await CategoryModel.findById(cleanId).lean().exec();
      if (byId) {
        return byId as unknown as ICategory;
      }
    }

    const cleanSlug = cleanId.toLowerCase().replace(/\.html$/i, "");

    // 2. Direct slug match
    const bySlug = await CategoryModel.findOne({
      $or: [{ slug: cleanSlug }, { id: cleanSlug }]
    }).lean().exec();
    if (bySlug) return bySlug as unknown as ICategory;

    // 3. Singular / plural variant
    const singular = cleanSlug.endsWith("s") ? cleanSlug.slice(0, -1) : `${cleanSlug}s`;
    const bySingular = await CategoryModel.findOne({ slug: singular }).lean().exec();
    if (bySingular) return bySingular as unknown as ICategory;

    // 4. Known aliases from CATEGORY_ALIAS_MAP (bidirectional)
    const aliases = this.getCategoryAliases(cleanSlug);
    if (aliases.length > 0) {
      const byAlias = await CategoryModel.findOne({ slug: { $in: aliases } }).lean().exec();
      if (byAlias) return byAlias as unknown as ICategory;
    }

    // 5. Name match (case-insensitive) fallback
    const namePattern = cleanSlug.replace(/-/g, " ");
    const byName = await CategoryModel.findOne({
      name: { $regex: new RegExp(`^${namePattern}$`, "i") }
    }).lean().exec();
    if (byName) return byName as unknown as ICategory;

    return null;
  }

  /**
   * Robust category update by _id or exact template slug.
   * Returns null for missing 24-hex ObjectIds (never auto-creates ghost docs for invalid/deleted IDs).
   * Allows first-time save/tombstone upsert only for explicit non-ObjectId template slugs.
   */
  static async update(id: string, data: Partial<ICategory>): Promise<ICategory | null> {
    if (!id) return null;

    // 1. Find existing document; when updating by a non-ObjectId template slug,
    //    match exact slug only so we never hijack an unrelated legacy alias document.
    const cleanId = String(id).trim();
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(cleanId);
    const existing = !isObjectId
      ? await this.findExactBySlug(cleanId)
      : await this.findById(id);

    if (existing) {
      const updateData: Record<string, any> = { ...data };
      const unsetData: Record<string, 1> = {};
      if (updateData.parentId === "" || updateData.parentId === "null" || updateData.parentId === null) {
        delete updateData.parentId;
        unsetData.parentId = 1;
      }
      const updateOps: Record<string, any> = { $set: updateData };
      if (Object.keys(unsetData).length > 0) {
        updateOps.$unset = unsetData;
      }
      const updated = await CategoryModel.findByIdAndUpdate(
        existing._id,
        updateOps,
        { new: true }
      ).lean().exec();
      return updated as unknown as ICategory;
    }

    // Never auto-upsert when an explicit ObjectId does not exist (deleted or invalid _id -> 404)
    if (isObjectId) {
      return null;
    }

    // 2. For explicit non-ObjectId template slugs not yet in DB: create it cleanly
    const cleanSlug = (data.slug || id)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const cleanName = data.name || cleanSlug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase());

    const newDoc = new CategoryModel({
      ...data,
      name: cleanName,
      slug: cleanSlug,
      includeInMenu: data.includeInMenu === true,
      parentId: data.parentId === "" || data.parentId === "null" ? undefined : data.parentId,
    });

    const saved = await newDoc.save();
    return saved.toObject() as ICategory;
  }

  static async updateMany(filter: Record<string, any>, data: Record<string, any>): Promise<void> {
    await CategoryModel.updateMany(filter, data).exec();
  }

  /**
   * Robust delete: finds by id/slug/alias and deletes the document.
   */
  static async delete(id: string): Promise<void> {
    if (!id) return;
    const existing = await this.findById(id);
    if (existing) {
      await CategoryModel.findByIdAndDelete(existing._id).exec();
    }
  }
}
