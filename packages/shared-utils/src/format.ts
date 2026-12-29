import { resolveActiveSpecialPrice } from "./pricing";

/**
 * Formats a number to an Indian Rupee currency string.
 * @param amount - The amount to format
 * @returns The formatted price string
 */
export const formatPrice = (amount: number): string => {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

/**
 * Truncates a string to a maximum length and adds an ellipsis if necessary.
 * @param text - The text to truncate
 * @param maxLength - The maximum length of the string
 * @returns The truncated string
 */
export const truncateText = (text: string, maxLength: number): string => {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength) + "...";
};

/**
 * Resolves the active unit price for a cart item, prioritizing active sale/variant price over MRP basePrice.
 */
export const resolveCartItemUnitPrice = (item: any): number => {
  const p = item?.product;
  const activeProductSpecial = p ? resolveActiveSpecialPrice(p) : undefined;
  const rawStored = item?.price ?? p?.price;

  // Guard against stale guest cart snapshots that captured a now-expired specialPrice
  if (
    rawStored !== undefined &&
    rawStored !== null &&
    p &&
    Number(p.specialPrice) > 0 &&
    activeProductSpecial === undefined &&
    Number(p.basePrice) > 0 &&
    Number(rawStored) === Number(p.specialPrice)
  ) {
    return Number(p.basePrice) || 0;
  }

  const raw = rawStored ?? activeProductSpecial ?? p?.basePrice ?? 0;
  return Number(raw) || 0;
};

/**
 * Builds the minimal item payload required by `/coupons/validate`.
 */
export const buildCouponItemsPayload = (
  items: Array<{ productId: string; variantId?: string | null; quantity: number }>
) =>
  items.map((it) => ({
    productId: it.productId,
    variantId: it.variantId || null,
    quantity: it.quantity,
  }));

/**
 * Formats a coupon's brand/category targeting scope into a readable storefront label, or null if storewide.
 */
export const formatCouponScopeLabel = (coupon?: {
  scope?: string;
  applicableBrands?: string[];
  applicableCategories?: string[];
}): string | null => {
  if (!coupon) return null;
  if (coupon.scope === "brand" && Array.isArray(coupon.applicableBrands) && coupon.applicableBrands.length > 0) {
    const shown = coupon.applicableBrands.slice(0, 2).join(", ");
    const extra = coupon.applicableBrands.length > 2 ? ` +${coupon.applicableBrands.length - 2} more` : "";
    return `Brands: ${shown}${extra}`;
  }
  if (coupon.scope === "category" && Array.isArray(coupon.applicableCategories) && coupon.applicableCategories.length > 0) {
    const formatSlug = (slug: string) =>
      slug
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const shown = coupon.applicableCategories.slice(0, 2).map(formatSlug).join(", ");
    const extra = coupon.applicableCategories.length > 2 ? ` +${coupon.applicableCategories.length - 2} more` : "";
    return `Valid on: ${shown}${extra}`;
  }
  return null;
};

/**
 * Formats a retry-after duration in seconds into a concise human-readable wait string.
 */
export const formatRetryAfterDuration = (seconds: number): string => {
  const total = Math.max(0, Math.ceil(Number(seconds) || 0));
  if (total <= 0) return "a moment";
  if (total < 60) {
    return `${total} second${total === 1 ? "" : "s"}`;
  }
  if (total < 3600) {
    const mins = Math.floor(total / 60);
    const rem = total % 60;
    if (rem === 0) {
      return `${mins} minute${mins === 1 ? "" : "s"}`;
    }
    return `${mins}m ${rem}s`;
  }
  const hours = Math.ceil(total / 3600);
  return `${hours} hour${hours === 1 ? "" : "s"}`;
};

/**
 * Appends a clear wait-time hint to a rate-limit error message when retryAfterSeconds is known.
 */
export const formatRateLimitMessage = (
  baseMessage: string,
  retryAfterSeconds?: number | null
): string => {
  const cleanBase = String(baseMessage || "Too many requests.").trim();
  const secs = typeof retryAfterSeconds === "number" ? Math.ceil(retryAfterSeconds) : 0;
  if (secs <= 0) return cleanBase;

  const waitLabel = formatRetryAfterDuration(secs);
  if (/\b\d+\s*(?:second|minute|hour|m\s+\d+s)/i.test(cleanBase)) {
    return cleanBase;
  }
  const withoutGenericLater = cleanBase.replace(/\s*Please try again later\.?$/i, "").trim();
  const separator = withoutGenericLater.endsWith(".") ? " " : ". ";
  return `${withoutGenericLater}${separator}Please try again in ${waitLabel}.`;
};

/**
 * Checks whether any item currently in the cart satisfies a coupon's brand/category targeting scope.
 * Returns `{ eligible: true }` when items lack scope metadata so legacy cached items are never falsely blocked.
 */
export const checkCouponCartScopeEligibility = (
  coupon: {
    scope?: string;
    applicableBrands?: string[];
    applicableCategories?: string[];
  },
  items: Array<{ product?: any }>
): { eligible: boolean; reason?: string } => {
  if (!coupon || !coupon.scope || coupon.scope === "all") {
    return { eligible: true };
  }

  if (coupon.scope === "brand" && Array.isArray(coupon.applicableBrands) && coupon.applicableBrands.length > 0) {
    const itemBrands = items
      .map((it) => String(it?.product?.brand || "").trim().toLowerCase())
      .filter(Boolean);
    if (itemBrands.length === 0) return { eligible: true };

    const targetBrands = coupon.applicableBrands.map((b) => String(b).trim().toLowerCase()).filter(Boolean);
    const matches = itemBrands.some((b) => targetBrands.includes(b));
    if (matches) return { eligible: true };

    const label = coupon.applicableBrands.slice(0, 2).join(", ");
    return { eligible: false, reason: `Only valid on ${label}` };
  }

  if (coupon.scope === "category" && Array.isArray(coupon.applicableCategories) && coupon.applicableCategories.length > 0) {
    const itemSlugs = new Set<string>();
    items.forEach((it) => {
      const p = it?.product;
      if (!p) return;
      if (Array.isArray(p.categorySlugs)) {
        p.categorySlugs.forEach((s: string) => s && itemSlugs.add(String(s).trim().toLowerCase()));
      }
      if (p.categorySlug) itemSlugs.add(String(p.categorySlug).trim().toLowerCase());
      if (p.subCategorySlug) itemSlugs.add(String(p.subCategorySlug).trim().toLowerCase());
      if (p.categoryId) itemSlugs.add(String(p.categoryId).trim().toLowerCase());
    });
    if (itemSlugs.size === 0) return { eligible: true };

    const targetCats = coupon.applicableCategories.map((c) => String(c).trim().toLowerCase()).filter(Boolean);
    const matches = targetCats.some((c) => itemSlugs.has(c));
    if (matches) return { eligible: true };

    const scopeText = formatCouponScopeLabel(coupon)?.replace(/^Valid on:\s*/i, "") || "selected categories";
    return { eligible: false, reason: `Requires ${scopeText} in cart` };
  }

  return { eligible: true };
};

export const IST_TIME_ZONE = "Asia/Kolkata";

/**
 * Formats a Date/string/timestamp as YYYY-MM-DD in IST (Asia/Kolkata).
 */
export const formatDateIST = (value?: Date | string | number | null): string => {
  if (value === undefined || value === null || value === "") return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
};

/**
 * Formats a Date/string/timestamp into a readable IST timestamp (e.g. "26 Dec 2026, 05:15 pm IST").
 */
export const formatDateTimeIST = (value?: Date | string | number | null): string => {
  if (value === undefined || value === null || value === "") return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIME_ZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
  return `${formatted} IST`;
};

/**
 * Parses an incoming timestamp robustly:
 * - Epoch numbers (< 1e12 treated as seconds, >= 1e12 as milliseconds)
 * - Strings with explicit timezone (`Z` or `+HH:MM`/`-HH:MM`) parsed directly
 * - Naive ISO/space-separated strings (e.g. "2026-12-26 17:15:00") interpreted explicitly as IST (+05:30)
 */
export const parseTimestampAssumingIST = (value: Date | string | number): Date | null => {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const raw = String(value || "").trim();
  if (!raw) return null;

  // Numeric string epoch
  if (/^\d{10,13}$/.test(raw)) {
    const num = Number(raw);
    const ms = raw.length === 10 ? num * 1000 : num;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Date-only string YYYY-MM-DD -> start of day IST
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T00:00:00.000+05:30`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Naive datetime without explicit timezone offset -> treat as IST (+05:30)
  const naiveMatch = raw.match(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/
  );
  if (naiveMatch) {
    const timePart = naiveMatch[2].length === 5 ? `${naiveMatch[2]}:00` : naiveMatch[2];
    const d = new Date(`${naiveMatch[1]}T${timePart}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * Returns exact IST day start (00:00:00.000+05:30) and end (23:59:59.999+05:30) Date bounds.
 */
export const getIstDayBounds = (dateStr: string): { start: Date; end: Date } | null => {
  const clean = String(dateStr || "").trim();
  if (!clean) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const start = new Date(`${clean}T00:00:00.000+05:30`);
    const end = new Date(`${clean}T23:59:59.999+05:30`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
    return { start, end };
  }
  const parsed = parseTimestampAssumingIST(clean);
  if (!parsed) return null;
  const istDate = formatDateIST(parsed);
  if (!istDate) return null;
  return {
    start: new Date(`${istDate}T00:00:00.000+05:30`),
    end: new Date(`${istDate}T23:59:59.999+05:30`),
  };
};

export interface IAddressLike {
  addressLine1?: string | null;
  addressLine2?: string | null;
  street?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  country?: string | null;
}

const INDIAN_STATE_CANONICAL_MAP: Record<string, string> = {
  andhrapradesh: "Andhra Pradesh",
  ap: "Andhra Pradesh",
  arunachalpradesh: "Arunachal Pradesh",
  ar: "Arunachal Pradesh",
  assam: "Assam",
  as: "Assam",
  bihar: "Bihar",
  br: "Bihar",
  chhattisgarh: "Chhattisgarh",
  chattisgarh: "Chhattisgarh",
  cg: "Chhattisgarh",
  ct: "Chhattisgarh",
  goa: "Goa",
  ga: "Goa",
  gujarat: "Gujarat",
  gj: "Gujarat",
  haryana: "Haryana",
  hr: "Haryana",
  himachalpradesh: "Himachal Pradesh",
  hp: "Himachal Pradesh",
  jharkhand: "Jharkhand",
  jh: "Jharkhand",
  karnataka: "Karnataka",
  ka: "Karnataka",
  kerala: "Kerala",
  kl: "Kerala",
  madhyapradesh: "Madhya Pradesh",
  mp: "Madhya Pradesh",
  maharashtra: "Maharashtra",
  mh: "Maharashtra",
  manipur: "Manipur",
  mn: "Manipur",
  meghalaya: "Meghalaya",
  ml: "Meghalaya",
  mizoram: "Mizoram",
  mz: "Mizoram",
  nagaland: "Nagaland",
  nl: "Nagaland",
  odisha: "Odisha",
  orissa: "Odisha",
  od: "Odisha",
  or: "Odisha",
  punjab: "Punjab",
  pb: "Punjab",
  rajasthan: "Rajasthan",
  rj: "Rajasthan",
  sikkim: "Sikkim",
  sk: "Sikkim",
  tamilnadu: "Tamil Nadu",
  tn: "Tamil Nadu",
  telangana: "Telangana",
  ts: "Telangana",
  tg: "Telangana",
  tripura: "Tripura",
  tr: "Tripura",
  uttarpradesh: "Uttar Pradesh",
  up: "Uttar Pradesh",
  uttarakhand: "Uttarakhand",
  uttaranchal: "Uttarakhand",
  uk: "Uttarakhand",
  ua: "Uttarakhand",
  westbengal: "West Bengal",
  bengal: "West Bengal",
  wb: "West Bengal",
  andamanandnicobarislands: "Andaman and Nicobar Islands",
  andamannicobar: "Andaman and Nicobar Islands",
  an: "Andaman and Nicobar Islands",
  chandigarh: "Chandigarh",
  ch: "Chandigarh",
  dadraandnagarhavelianddamananddiu: "Dadra and Nagar Haveli and Daman and Diu",
  dadranagarhavelidamandiu: "Dadra and Nagar Haveli and Daman and Diu",
  damananddiu: "Dadra and Nagar Haveli and Daman and Diu",
  dadraandnagarhaveli: "Dadra and Nagar Haveli and Daman and Diu",
  dn: "Dadra and Nagar Haveli and Daman and Diu",
  dd: "Dadra and Nagar Haveli and Daman and Diu",
  delhi: "Delhi",
  newdelhi: "Delhi",
  nctofdelhi: "Delhi",
  dl: "Delhi",
  jammukashmir: "Jammu and Kashmir",
  jammuandkashmir: "Jammu and Kashmir",
  jk: "Jammu and Kashmir",
  ladakh: "Ladakh",
  la: "Ladakh",
  lakshadweep: "Lakshadweep",
  ld: "Lakshadweep",
  puducherry: "Puducherry",
  pondicherry: "Puducherry",
  py: "Puducherry",
};

function toStateLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\b(state|ut|union territory)\b/gi, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildFlexiblePhrasePattern(phrase: string): string {
  const parts = phrase
    .trim()
    .split(/[\s,/\-]+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(escapeRegExp);
  return parts.join("[\\s,/\\-]+");
}

function normalizeAddressSegment(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s]+/g, " ")
    .replace(/[,.;\-]+$/g, "")
    .trim();
}

/**
 * Formats an Indian state name or abbreviation into canonical display casing
 * (e.g. "maharashtra" / "MH" -> "Maharashtra", "westbengal" / "WB" -> "West Bengal").
 * Unknown/international values are returned trimmed without alteration.
 */
export const formatIndianStateName = (raw?: string | null): string => {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const key = toStateLookupKey(cleaned);
  return INDIAN_STATE_CANONICAL_MAP[key] || cleaned;
};

/**
 * Strips a trailing `{city} {state} {pincode}` (and optional `India`) suffix
 * appended by external portals such as Snapmint's CSV export when all parts match.
 * Preserves the original address if stripping would leave fewer than 3 characters.
 */
export const stripTrailingLocationSuffix = (
  rawAddress: string,
  city?: string | null,
  state?: string | null,
  pincode?: string | null
): string => {
  const address = String(rawAddress || "").trim();
  const cleanCity = String(city || "").trim();
  const cleanState = String(state || "").trim();
  const cleanPin = String(pincode || "").replace(/\D/g, "").slice(0, 6);

  if (!address || !cleanCity || !cleanState || cleanPin.length !== 6) {
    return address;
  }

  const canonicalState = formatIndianStateName(cleanState);
  const stateKey = toStateLookupKey(cleanState);
  const stateCandidates = new Set<string>([cleanState, canonicalState]);
  if (stateKey) {
    for (const [alias, canonical] of Object.entries(INDIAN_STATE_CANONICAL_MAP)) {
      if (canonical === canonicalState) {
        stateCandidates.add(alias);
      }
    }
  }

  const statePattern = Array.from(stateCandidates)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(buildFlexiblePhrasePattern)
    .join("|");

  const cityPattern = buildFlexiblePhrasePattern(cleanCity);
  const pinPattern = escapeRegExp(cleanPin);
  const sameCityAndState =
    toStateLookupKey(cleanCity) !== "" && toStateLookupKey(cleanCity) === stateKey;

  const locationCore = sameCityAndState
    ? `(?:${cityPattern}[,\\s\\-]+)?(?:${statePattern})[,\\s\\-]+${pinPattern}`
    : `${cityPattern}[,\\s\\-]+(?:${statePattern})[,\\s\\-]+${pinPattern}`;

  const suffixRegex = new RegExp(
    `[,\\s\\-]+${locationCore}(?:[,\\s\\-]+india)?[\\s,.\\-]*$`,
    "i"
  );

  const stripped = address.replace(suffixRegex, "").replace(/[,\s\-]+$/g, "").trim();
  return stripped.length >= 3 ? stripped : address;
};

/**
 * Checks whether an address object has at least one non-empty address field.
 */
export const hasAddressContent = (addr?: IAddressLike | null): boolean => {
  if (!addr || typeof addr !== "object") return false;
  return Boolean(
    String(addr.addressLine1 || "").trim() ||
      String(addr.street || "").trim() ||
      String(addr.addressLine2 || "").trim() ||
      String(addr.city || "").trim() ||
      String(addr.state || "").trim() ||
      String(addr.pincode || "").trim()
  );
};

/**
 * Returns deduplicated street address lines (`[line1]` or `[line1, line2]`).
 * Never uses `street` as a fallback for `addressLine2`, preventing doubled addresses
 * when writers mirror `addressLine1` and `street`.
 */
export const getOrderStreetLines = (addr?: IAddressLike | null): string[] => {
  if (!addr || typeof addr !== "object") return [];

  const rawLine1 = String(addr.addressLine1 || "").trim() || String(addr.street || "").trim();
  const rawLine2 = String(addr.addressLine2 || "").trim();

  const line1 = stripTrailingLocationSuffix(rawLine1, addr.city, addr.state, addr.pincode);
  const line2 = stripTrailingLocationSuffix(rawLine2, addr.city, addr.state, addr.pincode);

  const lines: string[] = [];
  if (line1) lines.push(line1);

  if (line2) {
    const norm1 = normalizeAddressSegment(line1);
    const norm2 = normalizeAddressSegment(line2);
    if (!norm1) {
      lines.push(line2);
    } else if (norm2 !== norm1) {
      const line1Segments = new Set(
        line1
          .split(",")
          .map(normalizeAddressSegment)
          .filter(Boolean)
      );
      const line2Segments = line2
        .split(",")
        .map(normalizeAddressSegment)
        .filter(Boolean);
      const allLine2SegmentsPresent =
        line2Segments.length > 0 && line2Segments.every((seg) => line1Segments.has(seg));
      if (!allLine2SegmentsPresent) {
        lines.push(line2);
      }
    }
  }

  return lines;
};

/**
 * Formats deduplicated street lines of an address into a single comma-separated string.
 */
export const formatOrderStreetAddress = (addr?: IAddressLike | null): string => {
  return getOrderStreetLines(addr).join(", ");
};

/**
 * Formats a complete single-line shipping address with safe fallback and deduplication.
 * Returns "" when neither primary nor fallback contains any address data (never returns lone "India").
 */
export const formatFullOrderAddress = (
  primary?: IAddressLike | null,
  fallback?: IAddressLike | null
): string => {
  const addr = hasAddressContent(primary)
    ? primary!
    : hasAddressContent(fallback)
    ? fallback!
    : null;
  if (!addr) return "";

  const streetLines = getOrderStreetLines(addr);
  const city = String(addr.city || "").trim();
  const state = formatIndianStateName(addr.state);
  const pincode = String(addr.pincode || "").trim();
  const country = String(addr.country || "India").trim() || "India";

  return [...streetLines, city, state, pincode, country].filter(Boolean).join(", ");
};
