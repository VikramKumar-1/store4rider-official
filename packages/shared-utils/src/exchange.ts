export interface ParsedExchangeNote {
  raw: string;
  reasonType: string;
  replacementRequirement: string;
  itemsList: string;
  customerNote: string;
}

/**
 * Parses pipe-delimited or legacy exchange request note strings into clean structured fields.
 */
export function parseExchangeNote(text?: string): ParsedExchangeNote {
  if (!text) {
    return {
      raw: "",
      reasonType: "Customer Exchange Request",
      replacementRequirement: "",
      itemsList: "",
      customerNote: "",
    };
  }

  const clean = text.replace(/^(Exchange|Return)\s+requested:\s*/i, "").trim();

  if (clean.includes("|")) {
    const parts = clean.split("|").map((p) => p.trim());
    let reasonType = "";
    let replacementRequirement = "";
    let itemsList = "";
    let customerNote = "";

    for (const part of parts) {
      const lower = part.toLowerCase();
      if (lower.startsWith("reason:") || lower.startsWith("type:")) {
        reasonType = part.replace(/^(reason|type):\s*/i, "").trim();
      } else if (lower.startsWith("replacement:") || lower.startsWith("desired replacement:")) {
        replacementRequirement = part.replace(/^(replacement|desired replacement):\s*/i, "").trim();
      } else if (lower.startsWith("item(s):") || lower.startsWith("item:") || lower.startsWith("items:")) {
        itemsList = part.replace(/^items?(\(s\))?:\s*/i, "").trim();
      } else if (lower.startsWith("note:") || lower.startsWith("details:")) {
        customerNote = part.replace(/^(note|details):\s*/i, "").trim();
      }
    }

    return {
      raw: text,
      reasonType: reasonType || "Exchange Requested",
      replacementRequirement,
      itemsList,
      customerNote,
    };
  }

  return {
    raw: text,
    reasonType: "Exchange Requested",
    replacementRequirement: "",
    itemsList: "",
    customerNote: clean,
  };
}

export interface WhatsAppFeeMessageParams {
  customerName?: string;
  orderNumber: string;
  desiredReplacement?: string;
  shippingFee: number;
  orderUrl?: string;
  upiMerchantVpa?: string;
}

/**
 * Builds a clear, customer-friendly WhatsApp message to request return + re-shipping fee after QC passes.
 */
export function buildWhatsAppExchangeFeeMessage(params: WhatsAppFeeMessageParams): string {
  const {
    customerName = "Rider",
    orderNumber,
    desiredReplacement,
    shippingFee,
    orderUrl,
    upiMerchantVpa,
  } = params;

  const replacementLine = desiredReplacement
    ? `Your replacement (*${desiredReplacement}*) is ready for packing once shipping charges are settled.\n\n`
    : `Your replacement gear is ready for packing once shipping charges are settled.\n\n`;

  const lines = [
    `*Store4Riders — Exchange QC Passed!*`,
    ``,
    `Hello *${customerName}*,`,
    `Your gear exchange for Order *#${orderNumber}* has passed our warehouse quality inspection.`,
    ``,
    replacementLine.trim(),
    `As per our Exchange Policy (customer bears 2-way pickup & replacement shipping charges), please settle *₹${shippingFee}* using any option below:`,
  ];

  if (orderUrl) {
    lines.push(`• *Pay Online (UPI / Card / NetBanking):* ${orderUrl}`);
  }
  if (upiMerchantVpa) {
    lines.push(`• *Direct UPI ID:* ${upiMerchantVpa} (Amount: ₹${shippingFee})`);
  }
  lines.push(`• *Prefer Cash on Delivery?* Reply "COD" and we will dispatch your replacement with ₹${shippingFee} COD payable at delivery.`);
  lines.push(``);
  lines.push(`Reply with payment confirmation/screenshot if paying via Direct UPI so we can dispatch immediately!`);

  return lines.join("\n");
}

export interface ExchangeNoteEntry {
  text?: string;
  timestamp?: string | Date;
}

const SYSTEM_EXCHANGE_NOTE_PREFIXES = [
  "exchange approved",
  "exchange rejected",
  "reverse pickup",
  "reverse tracking",
  "courier picked up exchange parcel",
  "warehouse qc ",
  "exchange shipping fee",
  "replacement dispatched",
  "exchange completed",
];

/**
 * Finds the original customer exchange/return request note instead of picking up
 * subsequent admin lifecycle log entries (approval, pickup, QC, fee, dispatch).
 */
export function findExchangeRequestNote<T extends ExchangeNoteEntry>(notes?: T[] | null): T | undefined {
  if (!Array.isArray(notes) || notes.length === 0) return undefined;

  const valid = notes.filter((n) => typeof n?.text === "string" && n.text.trim().length > 0);
  const reversed = valid.slice().reverse();

  const explicitRequest = reversed.find((n) => {
    const lower = n.text!.trim().toLowerCase();
    return lower.startsWith("exchange requested:") || lower.startsWith("return requested:");
  });
  if (explicitRequest) return explicitRequest;

  const structuredNote = reversed.find((n) => {
    const lower = n.text!.toLowerCase();
    return lower.includes("reason:") && lower.includes("|");
  });
  if (structuredNote) return structuredNote;

  const nonSystemExchangeNote = reversed.find((n) => {
    const lower = n.text!.trim().toLowerCase();
    const isSystemLog = SYSTEM_EXCHANGE_NOTE_PREFIXES.some((prefix) => lower.startsWith(prefix));
    return !isSystemLog && (lower.includes("exchange") || lower.includes("return"));
  });
  if (nonSystemExchangeNote) return nonSystemExchangeNote;

  return undefined;
}

export interface InferredExchangeState {
  stage: string;
  qcStatus: "pending" | "passed" | "failed";
  shippingFee: number;
  shippingFeeStatus: string;
  qcNotes: string;
  rejectionReason: string;
  reverseAwb: string;
  replacementAwb: string;
}

/**
 * Reconstructs exchange lifecycle stage, QC status, and shipping fee status
 * from order status + chronological order notes when `order.exchangeDetails` is missing.
 */
export function inferExchangeProgressFromNotes(
  notes?: ExchangeNoteEntry[] | null,
  orderStatus?: string,
  configuredDefaultFee = 299
): InferredExchangeState {
  const status = String(orderStatus || "").toLowerCase();
  let stage = "requested";
  let qcStatus: "pending" | "passed" | "failed" = "pending";
  let shippingFee = configuredDefaultFee;
  let shippingFeeStatus = shippingFee <= 0 ? "waived" : "pending";
  let qcNotes = "";
  let rejectionReason = "";
  let reverseAwb = "";
  let replacementAwb = "";

  if (status === "return_approved") stage = "approved";
  else if (status === "return_picked") stage = "picked_up";
  else if (status === "returned") {
    stage = "completed";
    qcStatus = "passed";
  }

  if (Array.isArray(notes)) {
    for (const note of notes) {
      const text = typeof note?.text === "string" ? note.text.trim() : "";
      if (!text) continue;
      const lower = text.toLowerCase();

      if (lower.startsWith("exchange approved")) {
        if (stage === "requested") stage = "approved";
        const awbMatch = text.match(/AWB:\s*([A-Za-z0-9_-]+)/i);
        if (awbMatch?.[1]) reverseAwb = awbMatch[1];
      } else if (lower.startsWith("exchange rejected")) {
        stage = "rejected";
        rejectionReason = text.replace(/^Exchange rejected\.?\s*(Reason:\s*)?/i, "").trim();
      } else if (lower.startsWith("reverse pickup") || lower.startsWith("reverse tracking")) {
        if (stage === "requested") stage = "approved";
        const awbMatch = text.match(/AWB:\s*([A-Za-z0-9_-]+)/i);
        if (awbMatch?.[1]) reverseAwb = awbMatch[1];
      } else if (lower.startsWith("courier picked up exchange parcel")) {
        if (qcStatus !== "passed") stage = "picked_up";
        const awbMatch = text.match(/AWB:\s*([A-Za-z0-9_-]+)/i);
        if (awbMatch?.[1]) reverseAwb = awbMatch[1];
      } else if (lower.startsWith("warehouse qc passed")) {
        qcStatus = "passed";
        const notesMatch = text.match(/^Warehouse QC PASSED\s*\(([^)]+)\)/i);
        if (notesMatch?.[1]) qcNotes = notesMatch[1].trim();
        const feeMatch = text.match(/Rs\.\s*(\d+(?:\.\d+)?)/i);
        if (feeMatch?.[1]) shippingFee = Number(feeMatch[1]);
        shippingFeeStatus =
          shippingFee <= 0
            ? "waived"
            : shippingFeeStatus !== "pending"
            ? shippingFeeStatus
            : "pending";
        stage = shippingFee <= 0 || shippingFeeStatus !== "pending" ? "fee_settled" : "qc_passed";
      } else if (lower.startsWith("warehouse qc failed")) {
        qcStatus = "failed";
        stage = "qc_failed";
        qcNotes = text.replace(/^Warehouse QC FAILED:\s*/i, "").trim();
        rejectionReason = qcNotes;
      } else if (lower.startsWith("exchange shipping fee")) {
        const feeMatch = text.match(/Rs\.\s*(\d+(?:\.\d+)?)/i);
        if (feeMatch?.[1]) shippingFee = Number(feeMatch[1]);
        if (lower.includes("online pay mode")) {
          shippingFeeStatus = "pending";
          stage = "qc_passed";
          continue;
        }
        if (lower.includes("paid online")) {
          shippingFeeStatus = "paid_online";
        } else if (lower.includes("paid manually")) {
          shippingFeeStatus = "paid_manual";
        } else if (lower.includes("cod on replacement")) {
          shippingFeeStatus = "cod_on_replacement";
        } else if (lower.includes("waived")) {
          shippingFeeStatus = "waived";
          shippingFee = 0;
        }
        if (stage !== "replacement_dispatched" && stage !== "completed") {
          stage = "fee_settled";
        }
      } else if (lower.startsWith("replacement dispatched via")) {
        qcStatus = "passed";
        stage = "replacement_dispatched";
        const awbMatch = text.match(/AWB:\s*([A-Za-z0-9_-]+)/i);
        if (awbMatch?.[1]) replacementAwb = awbMatch[1];
      } else if (lower.startsWith("exchange completed")) {
        qcStatus = "passed";
        stage = "completed";
      }
    }
  }

  return {
    stage,
    qcStatus,
    shippingFee,
    shippingFeeStatus,
    qcNotes,
    rejectionReason,
    reverseAwb,
    replacementAwb,
  };
}

export interface ExchangeWindowStatus {
  allowed: boolean;
  reason?: "disabled" | "expired";
  daysElapsed: number;
  windowDays?: number;
}

/**
 * Evaluates whether a delivered order falls within the Admin-configured exchange window.
 */
export function getExchangeWindowStatus(
  deliveredAt?: string | Date | null,
  returnWindowDays?: number,
  nowMs: number = Date.now()
): ExchangeWindowStatus {
  if (returnWindowDays === 0) {
    return { allowed: false, reason: "disabled", daysElapsed: 0, windowDays: 0 };
  }

  if (typeof returnWindowDays === "number" && returnWindowDays > 0 && deliveredAt) {
    const deliveredTime = new Date(deliveredAt).getTime();
    if (Number.isFinite(deliveredTime)) {
      const daysElapsed = Math.max(0, (nowMs - deliveredTime) / (1000 * 60 * 60 * 24));
      if (daysElapsed > returnWindowDays) {
        return {
          allowed: false,
          reason: "expired",
          daysElapsed,
          windowDays: returnWindowDays,
        };
      }
      return {
        allowed: true,
        daysElapsed,
        windowDays: returnWindowDays,
      };
    }
  }

  return {
    allowed: true,
    daysElapsed: 0,
    windowDays: returnWindowDays,
  };
}

export function doesExchangeCoverOrderItem(exchange: any, orderItem: any): boolean {
  if (!exchange || !orderItem) return false;
  const exItems = Array.isArray(exchange.items) ? exchange.items : [];
  if (exItems.length === 0) {
    return true;
  }

  const oiId = String(orderItem._id || orderItem.id || "");
  const oiProdId = String(orderItem.productId || "");
  const oiVar = String(orderItem.variantId || "").toLowerCase();
  const oiSku = String(orderItem.sku || "").toLowerCase();

  return exItems.some((exItm: any) => {
    const exOrderItemId = exItm?.orderItemId ? String(exItm.orderItemId) : "";
    if (exOrderItemId && oiId && exOrderItemId === oiId) return true;

    const exProdId = exItm?.productId ? String(exItm.productId) : "";
    if (exProdId && oiProdId && exProdId === oiProdId) {
      const exVar = String(exItm?.variantId || "").toLowerCase();
      if (exVar) return exVar === oiVar;
      const exSku = String(exItm?.sku || "").toLowerCase();
      if (exSku) return exSku === oiSku;
      return true;
    }

    const exSku = String(exItm?.sku || "").toLowerCase();
    return Boolean(exSku && oiSku && exSku === oiSku);
  });
}

export function getOrderExchangesList(order: any): any[] {
  if (Array.isArray(order?.exchanges) && order.exchanges.length > 0) {
    return order.exchanges;
  }
  if (order?.exchangeDetails?.stage) {
    return [order.exchangeDetails];
  }
  return [];
}

export function findExchangeForOrderItem(order: any, orderItem: any): any | undefined {
  const list = getOrderExchangesList(order);
  if (list.length === 0) return undefined;

  const activeMatch = list.find(
    (ex) => !["rejected", "qc_failed"].includes(ex?.stage) && doesExchangeCoverOrderItem(ex, orderItem)
  );
  if (activeMatch) return activeMatch;

  return list.find((ex) => doesExchangeCoverOrderItem(ex, orderItem));
}

export type ExchangeBlockCategory =
  | "override"
  | "spares"
  | "hygiene"
  | "sale_clearance"
  | "policy_excluded";

export interface ExchangeEligibilityResult {
  eligible: boolean;
  category?: ExchangeBlockCategory;
  reason?: string;
}

const SPARE_PART_SLUGS = new Set([
  "spare-parts",
  "spares",
  "performance-parts",
  "chain-sprocket-kits",
  "chain-sprockets",
  "sprockets",
  "sprocket",
  "spark-plugs",
  "spark-plug",
  "air-filters",
  "air-filter",
  "oil-filters",
  "oil-filter",
  "brake-pads",
  "brake-pad",
  "engine-oil",
  "oils-lubes",
  "lubes",
  "chain-lube",
  "chain-cleaner",
  "clutches",
  "bearings",
  "cables",
  "gaskets",
  "fork-seals",
  "oil-seals",
  "relays",
  "fuses",
  "batteries",
  "filters",
]);

const HYGIENE_SLUGS = new Set([
  "balaclavas",
  "balaclava",
  "base-layers",
  "base-layer",
  "undergarments",
  "undergarment",
  "thermal-wear",
  "inner-wear",
  "innerwear",
  "compression-wear",
  "socks",
  "neck-warmers",
  "neck-gaiters",
  "face-masks",
  "bandanas",
  "buffs",
]);

const POLICY_EXCLUDED_SLUGS = new Set([
  "decals",
  "decal",
  "customized-decals",
  "custom-decals",
  "stickers",
  "sticker",
  "keychains",
  "keychain",
  "key-chains",
  "badges",
  "badge",
  "visors",
  "helmet-visors",
  "helmet-accessories",
  "pinlock",
  "pinlock-inserts",
  "ratchets",
  "chin-curtains",
  "nose-guards",
  "t-shirts",
  "tshirts",
  "t-shirt",
  "hoodies",
  "hoodie",
]);

const HELMET_PRIMARY_SLUGS = new Set([
  "helmets",
  "motorcycle-helmets",
  "full-face-helmets",
  "open-face-helmets",
  "modular-helmets",
  "flip-up-helmets",
  "off-road-helmets",
  "motocross-helmets",
  "adventure-helmets",
  "dual-sport-helmets",
  "half-face-helmets",
  "kids-helmets",
  "bluetooth-helmets",
  "race-helmets",
  "carbon-helmets",
]);

const SALE_CLEARANCE_TOKEN_RE =
  /(?:^|[\s,/_-])(?:sale|clearance|final[-_\s]*clearance|final[-_\s]*sale|stock[-_\s]*clearance|clearance[-_\s]*sale|end[-_\s]*of[-_\s]*season[-_\s]*sale|mega[-_\s]*sale|flash[-_\s]*sale|special[-_\s]*offers?|offers?|deals?)(?:$|[\s,/_-])/;

const SPARE_NAME_RE =
  /\b(?:spark\s*plugs?|sprockets?|chain\s*(?:&|and|\/|-|\s)\s*sprockets?|air\s*filters?|oil\s*filters?|brake\s*pads?|spare\s*parts?|clutch\s*(?:plates?|cables?|levers?|kits?)|(?:accelerator|throttle|brake)\s*cables?|fork\s*seals?|oil\s*seals?|wheel\s*bearings?|gaskets?)\b/i;

const HYGIENE_NAME_RE =
  /\b(?:balaclavas?|base[-_\s]?layers?|undergarments?|inner\s*(?:wear|gloves?|liners?)|thermal\s*(?:wear|tops?|bottoms?|pants?|shirts?|sets?|inners?)|compression\s*(?:wear|tops?|bottoms?|tights?|shorts?|shirts?|pants?)|boxers?|briefs?|socks?|neck\s*(?:warmers?|gaiters?)|face\s*masks?|bandanas?)\b/i;

const SALE_NAME_RE =
  /\b(?:final\s+clearance|clearance\s+sale|final\s+sale|on\s+sale|mega\s+sale|stock\s+clearance|flash\s+sale)\b/i;

const NON_EXCHANGE_APPAREL_OR_ACCESSORY_NAME_RE =
  /\b(?:decals?|stickers?|key\s*chains?|key\s*rings?|badges?|t-?shirts?|hoodies?|chin\s*curtains?|nose\s*guards?|breath\s*guards?)\b/i;

const HELMET_PRODUCT_NAME_RE = /\bhelmets?\b/i;
const VISOR_OR_RATCHET_NAME_RE = /\b(?:visors?|pinlocks?|ratchets?)\b/i;
const REPLACEMENT_HELMET_PART_RE =
  /\b(?:replacement|spare)\s+(?:visor|shield|pinlock|ratchet|chin\s*curtain|nose\s*guard|cheek\s*pad|liner)\b|\b(?:visor|helmet)\s+(?:ratchet|mechanism|pivot|screw)\b/i;

function normalizeAttrMap(raw: any): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const entries = raw instanceof Map ? Array.from(raw.entries()) : Object.entries(raw);
  const out: Record<string, string> = {};
  for (const [k, v] of entries) {
    if (v !== undefined && v !== null) {
      out[String(k).trim().toLowerCase()] = String(v).trim().toLowerCase();
    }
  }
  return out;
}

function collectCategoryTokens(product: any, item: any): string[] {
  const tokens: string[] = [];
  const push = (val: unknown) => {
    if (typeof val !== "string") return;
    const trimmed = val.trim().toLowerCase();
    if (!trimmed) return;
    tokens.push(trimmed);
    const slug = trimmed.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (slug && slug !== trimmed) tokens.push(slug);
  };

  for (const src of [product, item]) {
    if (!src) continue;
    if (Array.isArray(src.categorySlugs)) {
      for (const s of src.categorySlugs) push(s);
    }
    if (typeof src.categoryId === "string") push(src.categoryId);
    if (typeof src.magentoCategories === "string") {
      for (const part of src.magentoCategories.split(/[,/|>]/)) push(part);
    }
    if (typeof src.attributeSetCode === "string") push(src.attributeSetCode);
    if (Array.isArray(src.tags)) {
      for (const t of src.tags) push(t);
    }
  }
  return tokens;
}

const TRUTHY_FLAG_VALUES = new Set(["true", "1", "yes", "on"]);
const FALSY_FLAG_VALUES = new Set(["false", "0", "no", "off"]);

/**
 * Single source of truth for Store4Riders exchange eligibility.
 * Enforces the Exchange & Replacement Policy:
 * - No spares (sprockets, spark plugs, air filters, oil filters, brake pads, etc.)
 * - No hygiene items (balaclavas, undergarments, base layers, etc.)
 * - No products marked Sale / Final Clearance
 * - No customized decals, stickers, keychains, badges, T-shirts, hoodies,
 *   visors, or helmet accessories (ratchets, chin curtains, nose guards)
 * While preserving full exchange eligibility for actual helmets (even with "Dual Visor"),
 * jackets, gloves, riding pants, and boots.
 */
export function getOrderItemExchangeEligibility(
  item?: any,
  product?: any
): ExchangeEligibilityResult {
  if (!item && !product) return { eligible: true };

  // 1. Explicit admin override flags on product or attributes
  if (product?.isExchangeable === false || item?.isExchangeable === false) {
    return {
      eligible: false,
      category: "override",
      reason: "This product is marked non-exchangeable per store policy.",
    };
  }
  const attrs = {
    ...normalizeAttrMap(item?.attributes),
    ...normalizeAttrMap(product?.attributes),
  };
  if (
    FALSY_FLAG_VALUES.has(attrs.is_exchangeable || "") ||
    FALSY_FLAG_VALUES.has(attrs.exchangeable || "") ||
    TRUTHY_FLAG_VALUES.has(attrs.non_exchangeable || "")
  ) {
    return {
      eligible: false,
      category: "override",
      reason: "This product is marked non-exchangeable per store policy.",
    };
  }

  const name = String(product?.name || item?.name || "").trim();
  const slug = String(product?.slug || item?.slug || "").trim().toLowerCase().replace(/[-_]+/g, " ");
  const combinedName = `${name} ${slug}`.trim();
  const categoryTokens = collectCategoryTokens(product, item);
  const tokenSet = new Set(categoryTokens);

  const isActualHelmet =
    HELMET_PRODUCT_NAME_RE.test(name) && !REPLACEMENT_HELMET_PART_RE.test(name);
  const hasHelmetCategory = Array.from(HELMET_PRIMARY_SLUGS).some((s) => tokenSet.has(s));

  // 2. Sale / Final Clearance products
  const isMarkedSaleAttr =
    TRUTHY_FLAG_VALUES.has(attrs.is_sale || "") ||
    TRUTHY_FLAG_VALUES.has(attrs.on_sale || "") ||
    TRUTHY_FLAG_VALUES.has(attrs.clearance || "") ||
    TRUTHY_FLAG_VALUES.has(attrs.final_clearance || "") ||
    TRUTHY_FLAG_VALUES.has(attrs.final_sale || "");

  const hasSaleCategoryOrTag = categoryTokens.some((tok) => SALE_CLEARANCE_TOKEN_RE.test(tok));
  if (isMarkedSaleAttr || hasSaleCategoryOrTag || SALE_NAME_RE.test(name)) {
    return {
      eligible: false,
      category: "sale_clearance",
      reason: 'Products marked as "Sale" or "Final Clearance" cannot be exchanged per store policy.',
    };
  }

  // 3. Spare parts (sprockets, spark plugs, air filters, etc.)
  const hasSpareCategory = categoryTokens.some((tok) => {
    if (SPARE_PART_SLUGS.has(tok)) return true;
    return /\bspare[-_\s]?parts?\b|\bspark[-_\s]?plugs?\b|\bchain[-_\s]?sprockets?\b|\bair[-_\s]?filters?\b|\boil[-_\s]?filters?\b|\bbrake[-_\s]?pads?\b/.test(
      tok
    );
  });
  if (hasSpareCategory || SPARE_NAME_RE.test(combinedName)) {
    return {
      eligible: false,
      category: "spares",
      reason: "Exchange / Replacement for spare parts (sprockets, spark plugs, air filters, etc.) is not permitted.",
    };
  }

  // 4. Hygiene items (balaclavas, undergarments, base layers)
  const hasHygieneCategory = categoryTokens.some((tok) => {
    if (HYGIENE_SLUGS.has(tok)) return true;
    return /\bbalaclavas?\b|\bbase[-_\s]?layers?\b|\bundergarments?\b|\bthermal[-_\s]?wear\b|\binner[-_\s]?wear\b/.test(
      tok
    );
  });
  if (hasHygieneCategory || HYGIENE_NAME_RE.test(combinedName)) {
    return {
      eligible: false,
      category: "hygiene",
      reason: "Balaclavas, undergarments, and base layers cannot be exchanged due to statutory hygiene guidelines.",
    };
  }

  // 5. Policy-excluded accessories, decals & casual apparel
  const hasExcludedCategory = categoryTokens.some((tok) => {
    if (POLICY_EXCLUDED_SLUGS.has(tok)) {
      if (
        (tok === "visors" ||
          tok === "helmet-visors" ||
          tok === "helmet-accessories" ||
          tok === "pinlock" ||
          tok === "pinlock-inserts") &&
        hasHelmetCategory
      ) {
        return false;
      }
      return true;
    }
    if (/\bdecals?\b|\bstickers?\b|\bkey[-_\s]?chains?\b|\bbadges?\b|\bt-?shirts?\b|\bhoodies?\b/.test(tok)) {
      return true;
    }
    return false;
  });

  const isHelmetAccessoryPart =
    REPLACEMENT_HELMET_PART_RE.test(name) ||
    (!isActualHelmet && !hasHelmetCategory && VISOR_OR_RATCHET_NAME_RE.test(combinedName)) ||
    (!hasHelmetCategory && /\bhelmet\s+(?:visor|pinlock|ratchet|cheek\s*pad|liner)\b/i.test(name));

  if (
    hasExcludedCategory ||
    NON_EXCHANGE_APPAREL_OR_ACCESSORY_NAME_RE.test(combinedName) ||
    isHelmetAccessoryPart
  ) {
    return {
      eligible: false,
      category: "policy_excluded",
      reason:
        "Customized decals, stickers, keychains, visors, helmet accessories, badges, T-shirts, and hoodies cannot be exchanged per store policy.",
    };
  }

  return { eligible: true };
}

/**
 * Convenience helper for UI components: prefers backend-computed `item.exchangeEligible`
 * when present, falling back to `getOrderItemExchangeEligibility` for unenriched items.
 */
export function isOrderItemExchangeEligible(item?: any, product?: any): boolean {
  if (typeof item?.exchangeEligible === "boolean") {
    return item.exchangeEligible;
  }
  return getOrderItemExchangeEligibility(item, product).eligible;
}
