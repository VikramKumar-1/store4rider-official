import { buildSelectCategoryOptions, CategoryOption } from "@/components/ui/ModernCategorySelect";
import { areCategorySlugsEquivalent, getEquivalentCategorySlugs } from "@/core/utils/navCategories";

export type CategoryVisibilitySource = "primary" | "additional" | "parent" | "price_rule";
export type CategoryVisibilityStatus = "visible" | "hidden_by_admin" | "auto_blocked";

interface ParsedPriceSeoRule {
  parentSlug: string;
  minPrice?: number;
  maxPrice?: number;
}

function parsePriceSeoSlug(slug?: string): ParsedPriceSeoRule | null {
  if (!slug) return null;
  const clean = slug.toLowerCase().trim();
  if (!clean) return null;

  let rawParent = "";
  let minPrice: number | undefined;
  let maxPrice: number | undefined;

  const betweenMatch = clean.match(/^(.+?)-between-(?:rs-?)?(\d+)-(\d+)$/);
  if (betweenMatch) {
    rawParent = betweenMatch[1];
    minPrice = Number(betweenMatch[2]);
    maxPrice = Number(betweenMatch[3]);
  } else {
    const belowMatch = clean.match(/^(.+?)-(?:below|under)-(?:rs-?)?(\d+)$/);
    if (belowMatch) {
      rawParent = belowMatch[1];
      maxPrice = Number(belowMatch[2]);
    } else {
      const aboveMatch = clean.match(/^(.+?)-above-(?:rs-?)?(\d+)$/);
      if (aboveMatch) {
        rawParent = aboveMatch[1];
        minPrice = Number(aboveMatch[2]);
      }
    }
  }

  if (!rawParent) return null;
  let parentSlug = rawParent
    .replace(/^(?:best|budget|mid-range|top|cheap|affordable|premium)-/, "")
    .trim();
  if (parentSlug === "bike-riding-jackets" || parentSlug === "bike-jackets") {
    parentSlug = "riding-jackets";
  }
  if (!parentSlug) return null;

  return {
    parentSlug,
    ...(minPrice !== undefined && Number.isFinite(minPrice) ? { minPrice } : {}),
    ...(maxPrice !== undefined && Number.isFinite(maxPrice) ? { maxPrice } : {}),
  };
}

function formatPriceSeoRangeLabel(rule: ParsedPriceSeoRule): string {
  const fmt = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  if (rule.minPrice !== undefined && rule.maxPrice !== undefined) {
    return `${fmt(rule.minPrice)}–${fmt(rule.maxPrice)}`;
  }
  if (rule.maxPrice !== undefined) return `under ${fmt(rule.maxPrice)}`;
  if (rule.minPrice !== undefined) return `above ${fmt(rule.minPrice)}`;
  return "price range";
}

export interface StorefrontCategoryVisibilityEntry {
  slug: string;
  name: string;
  linkUrl: string;
  source: CategoryVisibilitySource;
  status: CategoryVisibilityStatus;
  isForcedVisible?: boolean;
  hiddenByParentSlug?: string;
  reason: string;
}

interface ParentRule {
  parentSlug: string;
  parentName: string;
  linkUrl: string;
  childSlugs: string[];
}

export const PARENT_EXPANSION_RULES: ParentRule[] = [
  {
    parentSlug: "riding-gear",
    parentName: "Riding Gear",
    linkUrl: "/riding-gear",
    childSlugs: [
      "riding-jackets",
      "riding-jackets-bike-jackets",
      "riding-jackets-motorcycle-jackets",
      "racing-suits",
      "riding-pants",
      "touring-pants",
      "motorcycle-riding-jeans",
      "riding-jeans",
      "motorcycle-riding-boots",
      "short-biking-boots",
      "short-city-riding-biking-boots",
      "sports-riding-shoes",
      "sport-riding-shoes",
      "off-road-riding-boots",
      "off-road-boots",
      "off-road-riding-boots-motocross-boots",
      "riding-gloves",
      "motorcycle-riding-gloves",
      "riding-gloves-biker-gloves",
      "full-gauntlet-gloves",
      "premium-full-gauntlet-riding-gloves",
      "semi-gauntlet-gloves",
      "semi-gauntlet-bike-riding-gloves",
      "short-motorbike-gloves",
      "short-cuff-biker-gloves",
      "off-road-motocross",
      "off-road-motocross-riding-gear",
      "women-riding-gear",
      "riding-gear-for-women",
      "touring-gear",
      "monsoon-gear",
      "monsoon-gear-for-riders",
    ],
  },
  {
    parentSlug: "motorcycle-bags-bike-luggage",
    parentName: "Luggage",
    linkUrl: "/motorcycle-bags-bike-luggage",
    childSlugs: [
      "tank-bags-bikes",
      "tank-bags",
      "tank-bags-for-bike",
      "saddle-bags-bikes",
      "saddle-bags",
      "saddle-bags-for-bikes-panniers",
      "motorcycle-tail-bags",
      "tail-bags",
      "bike-top-box",
      "top-box",
      "crash-bar-bags",
      "crash-bar-bag",
      "frame-bags",
      "thigh-bags",
      "thigh-bag",
      "thigh-pouch",
      "helmet-bags",
      "helmet-bag",
      "hydration-bag",
      "hydration-bags",
      "motorcycle-other-luggage",
      "other-luggage",
    ],
  },
  {
    parentSlug: "motorcycle-helmets",
    parentName: "Helmets",
    linkUrl: "/motorcycle-helmets",
    childSlugs: [
      "full-face-helmets",
      "modular-helmets",
      "off-road-helmets",
      "open-face-helmets",
      "carbon-fibre-helmets",
    ],
  },
  {
    parentSlug: "riding-pants",
    parentName: "Riding Pants",
    linkUrl: "/riding-gear/riding-pants",
    childSlugs: ["motorcycle-riding-jeans", "riding-jeans", "touring-pants"],
  },
  {
    parentSlug: "motorcycle-riding-boots",
    parentName: "Riding Boots",
    linkUrl: "/riding-gear/motorcycle-riding-boots",
    childSlugs: ["short-biking-boots", "sports-riding-shoes", "off-road-riding-boots"],
  },
  {
    parentSlug: "riding-gloves",
    parentName: "Riding Gloves",
    linkUrl: "/riding-gear/riding-gloves",
    childSlugs: ["full-gauntlet-gloves", "semi-gauntlet-gloves", "short-motorbike-gloves"],
  },
  {
    parentSlug: "gadgets",
    parentName: "Gadgets",
    linkUrl: "/gadgets",
    childSlugs: ["bike-phone-holders", "communicators", "bluetooth-intercoms"],
  },
  {
    parentSlug: "bike-auxiliary-lights-filters-flashers",
    parentName: "Auxiliary Lights & Flashers",
    linkUrl: "/motorcycle-accessories-online/bike-auxiliary-lights-filters-flashers",
    childSlugs: [
      "bike-auxiliary-lights",
      "auxiliary-light-filters",
      "bike-auxiliary-light-clamps-mounts",
      "auxiliary-light-wiring-harness-switch",
    ],
  },
];

// Mirrors backend buildCategoryExclusionConditions guardrails for accurate preview labeling
const RIDING_GEAR_GUARD_NAME_RE =
  /\b(helmets?|tail\s*bags?|tank\s*bags?|saddle\s*bags?|thigh\s*bags?|crash\s*bar\s*bags?|frame\s*bags?|helmet\s*bags?|duff(?:le|el)\s*bags?|dry\s*bags?|waterproof\s*pouch(?:es)?|backpacks?|hydration|bladders?|bungees?|cargo\s*nets?|panniers?|side\s*cases?|top\s*box(?:es)?|top\s*cases?|chain\s*(?:lubes?|cleans?|cleaners?|pastes?|wax(?:es)?)|bike\s*cleaners?|mobile\s*(?:holders?|mounts?)|phone\s*(?:mounts?|holders?)|smartphone\s*(?:holders?|mounts?)|handlebar\s*mounts?|bike\s*mounts?|bluetooth|intercoms?|communicators?|smartxonnect|bike\s*cams?|action\s*cams?(?:eras?)?|gopro|insta360|auxiliary\s*lights?|fog\s*lights?|flashers?|bandanas?|buffs?|face\s*coverings?|balaclavas?|towers?|stands?|paddocks?|tyre\s*repairs?|exhausts?|bike\s*(?:rain\s*)?covers?|visor\s*inserts?|pinlocks?|2\s*in\s*1\s*seats?|gel\s*seats?|air\s*seats?|heel\s*plates?|handguards?|key\s*tags?|keychains?|t[-_\s]?shirts?|tees?|hoodies?|sweatshirts?)\b/i;

const NON_RIDING_GEAR_SLUG_SET = new Set([
  "modular-helmets-flip-up-helmets",
  "off-road-helmets-motocross-helmet",
  "full-face-helmet",
  "full-face-helmets",
  "modular-helmets",
  "off-road-helmets",
  "open-face-helmets",
  "half-face-helmets",
  "carbon-fibre-helmets",
  "balaclava",
  "bluetooth-intercoms",
  "communicators",
  "helmet-cleaners",
  "motorcycle-bags-bike-luggage",
  "luggage",
  "bike-luggage",
  "motorcycle-bags",
  "luggage-bags",
  "tank-bags-bikes",
  "tank-bags",
  "tank-bags-for-bike",
  "saddle-bags-bikes",
  "saddle-bags",
  "saddle-bags-for-bikes-panniers",
  "motorcycle-tail-bags",
  "tail-bags",
  "bike-top-box",
  "top-box",
  "crash-bar-bags",
  "crash-bar-bag",
  "frame-bags",
  "thigh-bags",
  "thigh-bag",
  "thigh-pouch",
  "helmet-bags",
  "helmet-bag",
  "hydration-bag",
  "hydration-bags",
  "gadgets",
  "bike-phone-holders",
  "bike-phone-holders-mobile-holder-for-bike",
  "mobile-holder-for-bike",
  "action-cameras",
  "camera-accessories",
  "motorcycle-smart-display",
  "bike-covers",
  "chain-care",
  "motorcycle-care",
  "spares",
  "bike-spares",
  "bike-spare-parts-online",
  "chain-sprocket-kits",
  "iridium-spark-plug",
  "performance-air-filter-bike",
  "brake-pads",
  "exhausts",
  "bike-exhausts",
]);

const HELMET_PARENT_AND_ACC_SLUGS = new Set([
  "motorcycle-helmets",
  "helmets",
  "helmet-accessories",
  "helmet-visors",
  "helmet-accessories-helmet-visors",
]);

function isAutoBlockedOnCategory(
  targetSlug: string,
  productName: string,
  assignedSlugs: Set<string>
): boolean {
  const clean = targetSlug.toLowerCase().trim();
  const isOffRoadMotocrossGear =
    clean.includes("off-road-motocross") &&
    !clean.includes("helmet") &&
    !clean.includes("bag") &&
    !clean.includes("luggage");
  if (
    clean === "riding-gear" ||
    isOffRoadMotocrossGear ||
    clean.includes("monsoon-gear")
  ) {
    if (RIDING_GEAR_GUARD_NAME_RE.test(productName)) return true;
    const isMx = isOffRoadMotocrossGear;
    if (!isMx && /\bgoggles?\b/i.test(productName)) return true;
    for (const s of assignedSlugs) {
      if (NON_RIDING_GEAR_SLUG_SET.has(s)) return true;
      if (!isMx && HELMET_PARENT_AND_ACC_SLUGS.has(s)) return true;
    }
    return false;
  }

  if (clean === "motorcycle-bags-bike-luggage") {
    return /\b(helmets?|jackets?|boots?|shoes?|gloves?|pants?|jeans?|trousers?|chain\s*(?:lube|clean|cleaner)|t[-_\s]?shirts?|hoodies?)\b/i.test(
      productName
    );
  }
  if (clean.includes("saddle-bag")) {
    return /\b(tank\s*bag|tankbag|tail\s*bag|tailbag|top\s*case|top\s*box|hydration|bladder)\b/i.test(
      productName
    );
  }
  if (clean.includes("tank-bag")) {
    return /\b(saddle\s*bag|saddlebag|panniers?|tail\s*bag|tailbag|top\s*case|top\s*box|hydration|bladder)\b/i.test(
      productName
    );
  }
  if (clean.includes("tail-bag")) {
    return /\b(tank\s*bag|tankbag|saddle\s*bag|saddlebag|panniers?|top\s*case|top\s*box|hydration|bladder)\b/i.test(
      productName
    );
  }
  if (clean.includes("full-face")) {
    return /\b(modular|flip\s*up|open\s*face|half\s*face|jet\b|off\s*road|motocross|dirt\s*bike|bluetooth(?!\s*(?:smart\s*)?helmets?)|intercom|headset|earphone|communicator|cleaner|spray|wash|backpack|bag)\b/i.test(
      productName
    );
  }
  if (clean.includes("modular")) {
    return /\b(open\s*face|half\s*face|jet\b|bluetooth(?!\s*(?:smart\s*)?helmets?)|intercom|headset|earphone|communicator|cleaner|spray|wash|backpack|bag)\b/i.test(
      productName
    );
  }
  if (clean.includes("open-face")) {
    return /\b(modular|flip\s*up|full\s*face|bluetooth(?!\s*(?:smart\s*)?helmets?)|intercom|headset|earphone|communicator|cleaner|spray|wash|backpack|bag)\b/i.test(
      productName
    );
  }
  if (
    clean.includes("helmet") &&
    !clean.includes("bag") &&
    !clean.includes("visor") &&
    !clean.includes("cleaner") &&
    !clean.includes("balaclava") &&
    !clean.includes("intercom") &&
    !clean.includes("communicator") &&
    !clean.includes("spoiler") &&
    !clean.includes("pinlock") &&
    !clean.includes("lens") &&
    !clean.includes("shield") &&
    !clean.includes("accessories")
  ) {
    const blockedByHelmetPart =
      /\b(communicator|communicators|intercom|intercoms|bluetooth(?!\s*(?:smart\s*)?helmets?)|headset|camera|action\s*cam|pinlock|spoiler|deflector|pad|pads|screw|lock|chin\s*curtain|ratchet|pivot|vent|vents|replacement|cleaner|spray|masks?|balaclavas?|neck\s*gaiters?|gaiters?|bandanas?|buffs?|face\s*coverings?|face\s*tubes?|neck\s*tubes?|neck\s*warmers?|headwraps?|lens|shield|glove|gloves|jacket|jackets|boots?|shoes?|pants?|backpacks?|bags?|luggage|hydration|tail\s*bag|tank\s*bag|saddle\s*bag|panniers?|goggle|goggles)\b/i.test(
        productName
      );
    if (blockedByHelmetPart) return true;
    const isStandaloneVisor =
      /\bvisors?\b/i.test(productName) && !/\b(dual|double)\s+visor/i.test(productName);
    if (isStandaloneVisor) return true;
  }
  return false;
}

const L0_ROOT_CATEGORY_SLUGS = new Set([
  "motorcycle-helmets",
  "helmets",
  "riding-gear",
  "motorcycle-bags-bike-luggage",
  "luggage",
  "bike-luggage",
  "motorcycle-bags",
  "motorcycle-accessories-online",
  "motorcycle-accessories-bike-accessories",
  "bike-accessories",
  "accessories",
  "spares",
  "bike-spares",
  "bike-spare-parts-online",
  "exhausts",
  "bike-exhausts",
  "gadgets",
]);

function isL0RootCategorySlugLocal(slug?: string): boolean {
  if (!slug) return false;
  return L0_ROOT_CATEGORY_SLUGS.has(slug.replace(/\.html$/i, "").toLowerCase().trim());
}

/**
 * Mirrors backend `resolveDirectParentSlugInTree` so price-SEO categories
 * (e.g. `helmets-between-rs-6000-10000` nested under `full-face-helmets`)
 * resolve to their real tree parent instead of guessing from the slug string.
 */
function resolveDirectParentSlugInTreeLocal(tree: any[], targetSlug?: string): string | null {
  if (!Array.isArray(tree) || tree.length === 0 || !targetSlug) return null;
  const cleanTarget = targetSlug.replace(/\.html$/i, "").toLowerCase().trim();
  if (!cleanTarget) return null;

  let explicitlySoftDeleted = false;
  let exactParentSlug: string | null = null;
  let exactFallbackParentIdSlug: string | null = null;
  let singularPluralParentSlug: string | null = null;
  const targetSingular = cleanTarget.replace(/s$/, "");
  const isObjectId = (val: string) => /^[0-9a-fA-F]{24}$/.test(val);

  const walk = (nodes: any[], parentSlug: string | null) => {
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const nSlug = String(node.slug || "").replace(/\.html$/i, "").toLowerCase().trim();
      if (node.isDeleted) {
        if (nSlug === cleanTarget) explicitlySoftDeleted = true;
        continue;
      }
      if (nSlug) {
        const rawPid =
          typeof node.parentId === "string"
            ? node.parentId.replace(/\.html$/i, "").toLowerCase().trim()
            : "";
        if (nSlug === cleanTarget) {
          if (exactParentSlug === null && parentSlug) {
            exactParentSlug = parentSlug;
          } else if (
            exactFallbackParentIdSlug === null &&
            rawPid &&
            rawPid !== "null" &&
            !isObjectId(rawPid)
          ) {
            exactFallbackParentIdSlug = rawPid;
          }
        } else if (
          nSlug.replace(/s$/, "") === targetSingular &&
          singularPluralParentSlug === null &&
          parentSlug
        ) {
          singularPluralParentSlug = parentSlug;
        }
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children, nSlug || parentSlug);
      }
    }
  };

  walk(tree, null);
  if (explicitlySoftDeleted) return null;
  return exactParentSlug || exactFallbackParentIdSlug || singularPluralParentSlug || null;
}

/**
 * Mirrors backend `resolveDirectL1ParentSlugInTree` so L2+ categories
 * accurately reflect inherited non-root parent guardrails & hide overrides.
 */
function resolveDirectL1ParentSlugInTreeLocal(tree: any[], targetSlug?: string): string | null {
  if (!Array.isArray(tree) || tree.length === 0 || !targetSlug) return null;
  const cleanTarget = targetSlug.replace(/\.html$/i, "").toLowerCase().trim();
  if (!cleanTarget || L0_ROOT_CATEGORY_SLUGS.has(cleanTarget)) return null;

  let explicitlySoftDeleted = false;
  let exactParentSlug: string | null = null;
  let exactFallbackParentIdSlug: string | null = null;
  let singularPluralParentSlug: string | null = null;
  const targetSingular = cleanTarget.replace(/s$/, "");
  const isObjectId = (val: string) => /^[0-9a-fA-F]{24}$/.test(val);

  const walk = (nodes: any[], ancestorSlugs: string[]) => {
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const nSlug = String(node.slug || "").replace(/\.html$/i, "").toLowerCase().trim();
      if (node.isDeleted) {
        if (nSlug === cleanTarget) explicitlySoftDeleted = true;
        continue;
      }

      const directParent = ancestorSlugs.length > 0 ? ancestorSlugs[ancestorSlugs.length - 1] : null;
      const isNonRootParent =
        Boolean(directParent) &&
        ancestorSlugs.length >= 2 &&
        !L0_ROOT_CATEGORY_SLUGS.has(directParent!);

      if (nSlug) {
        const rawPid =
          typeof node.parentId === "string"
            ? node.parentId.replace(/\.html$/i, "").toLowerCase().trim()
            : "";
        if (nSlug === cleanTarget) {
          if (exactParentSlug === null && isNonRootParent && directParent) {
            exactParentSlug = directParent;
          } else if (
            exactFallbackParentIdSlug === null &&
            ancestorSlugs.length === 0 &&
            rawPid &&
            rawPid !== "null" &&
            !isObjectId(rawPid) &&
            !L0_ROOT_CATEGORY_SLUGS.has(rawPid)
          ) {
            exactFallbackParentIdSlug = rawPid;
          }
        } else if (
          nSlug.replace(/s$/, "") === targetSingular &&
          singularPluralParentSlug === null &&
          isNonRootParent &&
          directParent
        ) {
          singularPluralParentSlug = directParent;
        }
      }

      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children, nSlug ? [...ancestorSlugs, nSlug] : ancestorSlugs);
      }
    }
  };

  walk(tree, []);
  if (explicitlySoftDeleted) return null;
  return exactParentSlug || exactFallbackParentIdSlug || singularPluralParentSlug || null;
}

const HIDDEN_CATEGORY_CROSS_EXCLUSIONS_LOCAL: Record<string, Set<string>> = {
  gadgets: new Set([
    "bike-phone-holders",
    "bike-phone-holders-mobile-holder-for-bike",
    "mobile-holder-for-bike",
    "communicators",
    "bluetooth-intercoms",
  ]),
  "riding-boots": new Set(["short-biking-boots", "sports-riding-shoes"]),
  "riding-pants": new Set(["touring-pants", "touring-pant"]),
  "riding-pant": new Set(["touring-pants", "touring-pant"]),
  "motorcycle-riding-pants": new Set(["touring-pants", "touring-pant"]),
  "biker-pants": new Set(["touring-pants", "touring-pant"]),
  "touring-pants": new Set(["riding-pants", "riding-pant"]),
  "bike-auxiliary-lights": new Set(["bike-auxiliary-lights-filters-flashers"]),
  "auxiliary-lights": new Set(["bike-auxiliary-lights-filters-flashers"]),
  "helmet-cleaners": new Set(["motorcycle-care", "cleaner"]),
  spares: new Set(["performance-parts"]),
  "bike-spares": new Set(["performance-parts"]),
  "bike-spare-parts-online": new Set(["performance-parts"]),
};

function shouldInheritParentHiddenLocal(childSlug: string, parentSlug: string): boolean {
  const cleanChild = childSlug.replace(/\.html$/i, "").toLowerCase().trim();
  const cleanParent = parentSlug.replace(/\.html$/i, "").toLowerCase().trim();
  if (!cleanChild || !cleanParent || cleanChild === cleanParent) return false;
  const parentBlocked = HIDDEN_CATEGORY_CROSS_EXCLUSIONS_LOCAL[cleanParent];
  if (parentBlocked && parentBlocked.has(cleanChild)) return false;
  const childBlocked = HIDDEN_CATEGORY_CROSS_EXCLUSIONS_LOCAL[cleanChild];
  if (childBlocked && childBlocked.has(cleanParent)) return false;
  return true;
}

function matchesAdminOverrideSlug(targetSlug: string, overrideSlugs: string[]): boolean {
  const cleanTarget = targetSlug.toLowerCase().trim();
  if (!cleanTarget || overrideSlugs.length === 0) return false;
  return overrideSlugs.some(
    (s) =>
      s.toLowerCase().trim() === cleanTarget || areCategorySlugsEquivalent(cleanTarget, s)
  );
}

/**
 * Computes an accurate storefront category visibility breakdown for the Admin product form
 * using primary/additional category assignments, parent category expansion, auto-guardrails,
 * explicit admin hide overrides (`hiddenCategorySlugs`), and explicit admin guardrail
 * overrides (`forcedCategorySlugs`).
 */
export function computeStorefrontCategoryVisibility({
  productName,
  categoryId,
  categorySlugs,
  hiddenCategorySlugs,
  forcedCategorySlugs = [],
  dbCategories,
  effectivePrice,
}: {
  productName: string;
  categoryId: string;
  categorySlugs: string[];
  hiddenCategorySlugs: string[];
  forcedCategorySlugs?: string[];
  dbCategories: any[];
  effectivePrice?: number | null;
}): StorefrontCategoryVisibilityEntry[] {
  const options = buildSelectCategoryOptions(dbCategories);
  const byId = new Map<string, CategoryOption>();
  const bySlug = new Map<string, CategoryOption>();

  // Pass 1: register exact IDs and exact slugs so no alias can hijack another option's slot
  for (const opt of options) {
    if (opt.id && !byId.has(opt.id)) byId.set(opt.id, opt);
    const s = opt.slug.toLowerCase().trim();
    if (s && !bySlug.has(s)) bySlug.set(s, opt);
  }
  // Pass 2: register non-exact equivalent aliases only into unclaimed slots
  for (const opt of options) {
    const s = opt.slug.toLowerCase().trim();
    for (const eq of getEquivalentCategorySlugs(s)) {
      if (!bySlug.has(eq)) bySlug.set(eq, opt);
    }
  }

  const resolveOption = (raw?: string): CategoryOption | undefined => {
    const val = (raw || "").trim();
    if (!val) return undefined;
    return byId.get(val) || bySlug.get(val.toLowerCase());
  };

  const primaryOpt = resolveOption(categoryId);
  const assignedSlugsNormalized = new Set<string>();
  const entriesBySlug = new Map<string, StorefrontCategoryVisibilityEntry>();

  const registerRawSlug = (rawVal: string, source: CategoryVisibilitySource) => {
    const clean = rawVal.trim();
    if (!clean) return;
    const opt = resolveOption(clean);
    const slug = (opt?.slug || clean).toLowerCase().trim();
    if (!slug) return;

    assignedSlugsNormalized.add(slug);
    for (const eq of getEquivalentCategorySlugs(slug)) {
      assignedSlugsNormalized.add(eq);
    }

    const existing = entriesBySlug.get(slug);
    const rank: Record<CategoryVisibilitySource, number> = {
      primary: 4,
      additional: 3,
      parent: 2,
      price_rule: 1,
    };
    if (existing && rank[existing.source] >= rank[source]) {
      return;
    }

    entriesBySlug.set(slug, {
      slug,
      name: opt?.name || clean,
      linkUrl: opt?.linkUrl || `/${slug}`,
      source,
      status: "visible",
      reason: "",
    });
  };

  if (categoryId) {
    registerRawSlug(categoryId, "primary");
  }
  for (const slug of categorySlugs) {
    if (!slug) continue;
    const resolvedSlug = resolveOption(slug);
    const matchesPrimary =
      primaryOpt &&
      (slug.trim() === categoryId.trim() ||
        (resolvedSlug
          ? resolvedSlug.slug === primaryOpt.slug
          : areCategorySlugsEquivalent(slug, primaryOpt.slug)));
    registerRawSlug(slug, matchesPrimary ? "primary" : "additional");
  }

  // Detect parent category pages that also surface this product via backend buildSearchSlugs()
  for (const rule of PARENT_EXPANSION_RULES) {
    const hasMatchingChild = rule.childSlugs.some(
      (child) =>
        assignedSlugsNormalized.has(child) ||
        Array.from(assignedSlugsNormalized).some((a) => areCategorySlugsEquivalent(a, child))
    );
    if (!hasMatchingChild) continue;
    registerRawSlug(rule.parentSlug, "parent");
  }

  // Detect dynamic price-range SEO categories from live DB options matching this product's price & parent
  const priceRuleReasons = new Map<string, string>();
  const numericPrice =
    typeof effectivePrice === "number" && Number.isFinite(effectivePrice) && effectivePrice > 0
      ? effectivePrice
      : null;
  if (numericPrice !== null) {
    const reachableParents = new Set<string>(assignedSlugsNormalized);
    for (const slug of entriesBySlug.keys()) {
      reachableParents.add(slug);
    }

    for (const opt of options) {
      const optSlug = opt.slug.toLowerCase().trim();
      const rule = parsePriceSeoSlug(optSlug);
      if (!rule) continue;

      const withinMin = rule.minPrice === undefined || numericPrice >= rule.minPrice;
      const withinMax = rule.maxPrice === undefined || numericPrice <= rule.maxPrice;
      if (!withinMin || !withinMax) continue;

      const directTreeParent = resolveDirectParentSlugInTreeLocal(dbCategories, optSlug);
      const effectiveParentSlug = directTreeParent || rule.parentSlug;
      const matchesParent =
        reachableParents.has(effectiveParentSlug) ||
        Array.from(reachableParents).some((s) => areCategorySlugsEquivalent(s, effectiveParentSlug));
      if (!matchesParent) continue;

      const parentHidden =
        Boolean(directTreeParent && !isL0RootCategorySlugLocal(effectiveParentSlug)) &&
        shouldInheritParentHiddenLocal(optSlug, effectiveParentSlug) &&
        matchesAdminOverrideSlug(effectiveParentSlug, hiddenCategorySlugs);
      if (parentHidden && !entriesBySlug.has(optSlug)) continue;

      const parentAutoBlocked = isAutoBlockedOnCategory(
        effectiveParentSlug,
        productName || "",
        assignedSlugsNormalized
      );
      const parentForced =
        matchesAdminOverrideSlug(optSlug, forcedCategorySlugs) ||
        matchesAdminOverrideSlug(effectiveParentSlug, forcedCategorySlugs);
      if (parentAutoBlocked && !parentForced) {
        continue;
      }

      if (!entriesBySlug.has(optSlug)) {
        entriesBySlug.set(optSlug, {
          slug: optSlug,
          name: opt.name || optSlug,
          linkUrl: opt.linkUrl || `/${optSlug}`,
          source: "price_rule",
          status: "visible",
          reason: "",
        });
      }
      if (!priceRuleReasons.has(optSlug)) {
        priceRuleReasons.set(
          optSlug,
          `Included dynamically via price range rule (${formatPriceSeoRangeLabel(rule)})`
        );
      }
    }
  }

  // Evaluate final storefront status per reachable category page
  const result: StorefrontCategoryVisibilityEntry[] = [];
  for (const entry of entriesBySlug.values()) {
    const directL1Parent = resolveDirectL1ParentSlugInTreeLocal(dbCategories, entry.slug);
    const hasNonRootParent = Boolean(
      directL1Parent && !isL0RootCategorySlugLocal(directL1Parent)
    );

    const hiddenSelf = matchesAdminOverrideSlug(entry.slug, hiddenCategorySlugs);
    const hiddenByParent =
      hasNonRootParent &&
      shouldInheritParentHiddenLocal(entry.slug, directL1Parent!) &&
      matchesAdminOverrideSlug(directL1Parent!, hiddenCategorySlugs);
    const hidden = hiddenSelf || hiddenByParent;

    const autoBlockedSelf = isAutoBlockedOnCategory(
      entry.slug,
      productName || "",
      assignedSlugsNormalized
    );
    const autoBlockedByParent =
      hasNonRootParent &&
      isAutoBlockedOnCategory(directL1Parent!, productName || "", assignedSlugsNormalized);

    const forcedSelf = matchesAdminOverrideSlug(entry.slug, forcedCategorySlugs);
    const forcedByParent =
      hasNonRootParent && matchesAdminOverrideSlug(directL1Parent!, forcedCategorySlugs);

    const selfCleared = !autoBlockedSelf || forcedSelf;
    const parentCleared = !autoBlockedByParent || forcedSelf || forcedByParent;
    const isEffectivelyAutoBlocked = !(selfCleared && parentCleared);
    const isGuardOverridden = (autoBlockedSelf || autoBlockedByParent) && !isEffectivelyAutoBlocked;

    let status: CategoryVisibilityStatus = "visible";
    let isForcedVisible = false;
    let hiddenByParentSlug: string | undefined;
    let reason =
      entry.source === "primary"
        ? "Primary category assignment"
        : entry.source === "additional"
          ? "Attached in Additional Categories"
          : entry.source === "price_rule"
            ? priceRuleReasons.get(entry.slug) || "Included dynamically via price range rule"
            : "Included automatically via parent category expansion";

    if (hidden) {
      status = "hidden_by_admin";
      if (!hiddenSelf && directL1Parent) {
        hiddenByParentSlug = directL1Parent;
        reason = `Hidden on storefront via parent category (${directL1Parent})`;
      } else {
        reason = "Hidden on storefront by Admin override";
      }
    } else if (isGuardOverridden) {
      status = "visible";
      isForcedVisible = true;
      reason = "Guardrail overridden by Admin — visible live to customers";
    } else if (isEffectivelyAutoBlocked) {
      status = "auto_blocked";
      reason = autoBlockedSelf
        ? "Blocked automatically by category guardrail rule"
        : `Blocked automatically by parent category guardrail (${directL1Parent})`;
    }

    result.push({
      ...entry,
      status,
      ...(isForcedVisible ? { isForcedVisible: true } : {}),
      ...(hiddenByParentSlug ? { hiddenByParentSlug } : {}),
      reason,
    });
  }

  // Sort: visible first, then auto_blocked, then hidden_by_admin (primary -> additional -> parent inside each)
  const statusWeight: Record<CategoryVisibilityStatus, number> = {
    visible: 0,
    hidden_by_admin: 1,
    auto_blocked: 2,
  };
  const sourceWeight: Record<CategoryVisibilitySource, number> = {
    primary: 0,
    additional: 1,
    parent: 2,
    price_rule: 3,
  };

  result.sort(
    (a, b) =>
      statusWeight[a.status] - statusWeight[b.status] ||
      sourceWeight[a.source] - sourceWeight[b.source] ||
      a.name.localeCompare(b.name)
  );

  return result;
}
