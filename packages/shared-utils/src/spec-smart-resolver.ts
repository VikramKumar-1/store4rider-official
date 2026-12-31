/**
 * @fileoverview Smart Category Specifications & Attributes Template value resolver.
 *
 * Strictly bound by the Category Specifications & Attributes Template fields:
 * NEVER outputs unconfigured keys and NEVER hallucinates values not present in the product.
 *
 * Resolution Priority per Template Field:
 * 1. Explicit `product.attributes` (exact key -> attribute synonyms -> concept alias match)
 * 2. Explicit structured Product document fields (`countryOfManufacture`, `brand`, `gender`, `weight`, `dimensions`, `variants`)
 * 3. Conservative, negation-aware factual extraction from `name`, `shortDescription`, and clean `description`
 */

import type { ProductSpecificationItem, SpecFieldDefinition } from "./spec-templates";
import { extractNormalizedGenders } from "./catalog-filters";

export type SpecConcept =
  | "capacity"
  | "weight_in_ml"
  | "material"
  | "certification"
  | "waterproof"
  | "pinlock_ready"
  | "sun_visor"
  | "bluetooth_ready"
  | "closure_type"
  | "rain_cover"
  | "convertible_in_backpack"
  | "magnetic_non_magnetic"
  | "luggage_suitable_for_upswept_e"
  | "glove_type"
  | "knuckle_protection"
  | "touchscreen_friendly"
  | "boot_type"
  | "ankle_protection"
  | "thermal_liner"
  | "ventilation"
  | "visor_wipe"
  | "riding_style"
  | "external_pockets"
  | "sole_grip"
  | "formulation"
  | "application_type"
  | "intercom_range"
  | "battery_runtime"
  | "motorcycle_model"
  | "bike_compatibility"
  | "placement"
  | "exhaust_type"
  | "db_killer"
  | "lumens"
  | "wattage"
  | "voltage"
  | "color_temperature"
  | "pad_compound"
  | "front_sprocket_teeth"
  | "rear_sprocket_teeth"
  | "chain_links"
  | "warranty"
  | "country_of_origin"
  | "gender"
  | "brand"
  | "weight"
  | "dimensions"
  | "color"
  | "size";

export type SpecExtractionMode = "strict" | "suggest";

export interface ProductSpecExtractionContext {
  /**
   * "strict" (default, PDP): only explicit customSpecs, product.attributes,
   * structured schema fields, and exact-key 2-column HTML specification tables
   * with strict value validation. Zero free-text prose scraping.
   * "suggest" (Admin form chips): additionally extracts conservative suggestions
   * from name, shortDescription, description bullets, and key-value lines.
   */
  extractionMode?: SpecExtractionMode;
  /** Optional category name/slug/template title hint to scope context-sensitive checks (e.g. Helmet vs Jacket). */
  categoryHint?: string;
  name?: string;
  shortDescription?: string;
  description?: string;
  brand?: string;
  gender?: string;
  countryOfManufacture?: string;
  weight?: number;
  weightUnit?: string;
  length?: number;
  breadth?: number;
  height?: number;
  dimensionUnit?: string;
  variants?: Array<{
    attributes?: Record<string, string> | Map<string, string>;
  }>;
  customSpecs?: Array<{ label: string; value: string }> | null;
}

const JUNK_SPEC_VALUES = new Set([
  "new",
  "used",
  "refurbished",
  "none",
  "null",
  "undefined",
  "n/a",
  "na",
  "default",
  "standard",
  "-",
  "--",
  "0",
  "0.000000",
]);

function isHtmlLikeString(str: string): boolean {
  return (
    /<[a-z\d]+(?:\s+[^>]*>|>)/i.test(str) ||
    str.includes("</") ||
    str.includes("/>") ||
    str.includes("<table") ||
    str.includes("<div")
  );
}

export function isJunkSpecValue(val: string): boolean {
  const v = val.trim().toLowerCase();
  if (!v || v.length > 220) return true;
  if (isHtmlLikeString(val)) return true;
  return JUNK_SPEC_VALUES.has(v);
}

export function isHighlightSpec(key: string, value: string): boolean {
  const k = key.toLowerCase();
  const v = value.toLowerCase();
  if (
    k.includes("cert") ||
    k.includes("safety") ||
    k.includes("armour") ||
    k.includes("armor") ||
    k.includes("homolog")
  ) {
    return true;
  }
  return (
    v.includes("ece 22.06") ||
    v.includes("ece 22.05") ||
    v.includes("ce level 2") ||
    v.includes("carbon fiber") ||
    v.includes("snell") ||
    v.includes("double d") ||
    v.includes("100% waterproof")
  );
}

export function normalizeLookupKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

const ATTRIBUTES_BY_CONCEPT: Record<SpecConcept, string[]> = {
  capacity: ["capacity", "volume", "luggage_volume", "luggage_capacity", "storage_capacity", "bag_capacity"],
  weight_in_ml: ["weight_in_ml", "net_volume", "net_quantity", "fluid_volume"],
  material: ["material", "shell_material", "outer_shell", "outer_material", "construction_material", "outer_fabric", "fabric", "upper_material"],
  certification: ["certification", "safety_certification", "homologation", "safety_standard", "armor_protection", "armour_level", "ce_rating", "protection_level", "ce_certification", "included_armor"],
  waterproof: ["waterproof", "waterproofing", "water_resistance", "water_resistant", "weather_resistance", "rain_protection", "ip_rating"],
  pinlock_ready: ["pinlock_ready", "pinlock", "anti_fog", "antifog"],
  sun_visor: ["sun_visor", "internal_visor", "dual_visor", "internal_sun_visor"],
  bluetooth_ready: ["bluetooth_ready", "intercom_ready", "bluetooth", "bluetooth_spec", "speaker_pockets"],
  closure_type: ["closure_type", "closure", "closure_system", "fastening", "fastening_system", "fastener", "retention_system", "chin_strap"],
  rain_cover: ["rain_cover", "raincover", "rain_liner"],
  convertible_in_backpack: ["convertible_in_backpack", "backpack_conversion", "shoulder_conversion"],
  magnetic_non_magnetic: ["magnetic_non_magnetic", "mounting_system", "mount_type", "attachment_system", "tank_mount"],
  luggage_suitable_for_upswept_e: ["luggage_suitable_for_upswept_e", "upswept_exhaust", "exhaust_clearance"],
  glove_type: ["glove_type", "glove_style", "cuff_type"],
  knuckle_protection: ["knuckle_protection", "knuckle_protector", "knuckle_armor", "knuckle_guard", "knuckle_palm_protection"],
  touchscreen_friendly: ["touchscreen_friendly", "touchscreen", "touch_screen"],
  boot_type: ["boot_type", "boot_classification", "boot_style"],
  ankle_protection: ["ankle_protection", "shin_protection", "ankle_armor", "ankle_guard"],
  thermal_liner: ["thermal_liner", "warm_liner", "winter_liner", "thermal"],
  ventilation: ["ventilation", "airflow", "air_flow", "vents", "breathability"],
  visor_wipe: ["visor_wipe", "visor_wiper", "visor_wipe_available"],
  riding_style: ["riding_style", "style_fit", "riding_style_fit", "fit_style"],
  external_pockets: ["external_pockets", "outer_pockets", "pockets"],
  sole_grip: ["sole_grip", "sole_and_grip", "outsole", "sole"],
  formulation: ["formulation", "chemical_formulation", "lubricant_type"],
  application_type: ["application_type", "application_method", "dispenser"],
  intercom_range: ["intercom_range", "mesh_range", "bluetooth_range", "range"],
  battery_runtime: ["battery_runtime", "battery_life", "talk_time", "battery"],
  motorcycle_model: ["motorcycle_model", "compatible_motorcycle_models", "compatible_bikes", "compatible_models", "bike_model", "suitable_motorcycle", "suitable_bike"],
  bike_compatibility: ["bike_compatibility", "fitment_type", "fitment", "compatibility"],
  placement: ["placement", "mounting_location", "mounting_position", "position"],
  exhaust_type: ["exhaust_type", "system_type", "silencer_type"],
  db_killer: ["db_killer", "db_level", "noise_baffle", "baffle"],
  lumens: ["lumens", "lumen_output", "brightness", "light_output"],
  wattage: ["wattage", "power", "power_consumption", "watts"],
  voltage: ["voltage", "operating_voltage", "input_voltage"],
  color_temperature: ["color_temperature", "colour_temperature", "kelvin", "beam_color"],
  pad_compound: ["pad_compound", "brake_pad_compound", "compound", "friction_material"],
  front_sprocket_teeth: ["front_sprocket_teeth", "front_sprocket", "front_teeth", "front_sprocket_size", "engine_sprocket_teeth", "pinion_teeth"],
  rear_sprocket_teeth: ["rear_sprocket_teeth", "rear_sprocket", "rear_teeth", "rear_sprocket_size", "wheel_sprocket_teeth"],
  chain_links: [
    "chain_links",
    "chain_link",
    "number_of_links",
    "number_of_chain_links",
    "no_of_chain_links",
    "total_chain_links",
    "link_count",
    "links",
    "chain_size_links",
    "chain_length",
  ],
  warranty: ["warranty", "warranty_period", "manufacturer_warranty"],
  country_of_origin: ["country_of_origin", "country_of_manufacture", "made_in", "origin"],
  gender: ["gender", "rider_fit", "fit", "target_gender"],
  brand: ["brand", "manufacturer", "make"],
  weight: ["weight", "product_weight", "net_weight", "gross_weight", "shipping_weight"],
  dimensions: ["dimensions", "dimension", "size_dimensions"],
  color: ["color", "colour", "colors", "colours"],
  size: ["size", "sizes", "available_sizes"],
};

const EXACT_CONCEPT_LOOKUP: Map<string, SpecConcept> = (() => {
  const map = new Map<string, SpecConcept>();
  for (const [concept, aliases] of Object.entries(ATTRIBUTES_BY_CONCEPT) as Array<[SpecConcept, string[]]>) {
    for (const alias of aliases) {
      map.set(alias, concept);
    }
  }
  return map;
})();

const FRONT_SPROCKET_MIN_TEETH = 8;
const FRONT_SPROCKET_MAX_TEETH = 25;
const REAR_SPROCKET_MIN_TEETH = 24;
const REAR_SPROCKET_MAX_TEETH = 75;

/**
 * Returns true when a sprocket-related spec key describes non-tooth metadata
 * (e.g. "Rear sprocket mounting holes", "bolt pattern", "BCD", "pitch") so it
 * can never be misclassified or parsed as sprocket tooth count.
 */
function isNonTeethSprocketKey(raw: string): boolean {
  const spaced = ` ${normalizeLookupKey(raw).replace(/_/g, " ")} `;
  if (/\b(?:teeth|tooth)\b/i.test(spaced)) return false;
  return /\b(?:mounting|holes?|bolts?|screws?|nuts?|washers?|studs?|bcd|pcd|diameter|thickness|width|offset|hub|pitch|material|finish|coating|weight|colou?r|brand|part|sku|pattern|spacer|bearing|seal|price|warranty)\b/i.test(
    spaced
  );
}

/**
 * Maps a Category Template field `key` and `label` to its canonical specification concept.
 * Supports arbitrary admin-defined labels/slugs like "Water Resistance" -> "waterproof".
 */
export function inferSpecConcept(key: string, label?: string): SpecConcept | null {
  const normKey = normalizeLookupKey(key || "");
  if (EXACT_CONCEPT_LOOKUP.has(normKey)) {
    return EXACT_CONCEPT_LOOKUP.get(normKey)!;
  }

  const normLabel = normalizeLookupKey(label || "");
  if (normLabel && EXACT_CONCEPT_LOOKUP.has(normLabel)) {
    return EXACT_CONCEPT_LOOKUP.get(normLabel)!;
  }

  const combined = ` ${normKey} ${normLabel} `.replace(/_/g, " ");

  if (combined.includes("weight in ml") || combined.includes("net volume") || combined.includes("net quantity") || combined.includes("fluid")) {
    return "weight_in_ml";
  }
  if (combined.includes("battery") || combined.includes("talk time")) return "battery_runtime";
  if (combined.includes("capacity") || combined.includes("luggage volume") || combined.includes("storage volume")) {
    return "capacity";
  }
  if (combined.includes("warranty")) return "warranty";
  if (
    combined.includes("country") ||
    combined.includes("origin") ||
    combined.includes("made in") ||
    (combined.includes("manufacture") && !combined.includes("manufacturer"))
  ) {
    return "country_of_origin";
  }
  if (combined.includes("waterproof") || combined.includes("water resist") || combined.includes("weather resist") || combined.includes("rain protection")) {
    return "waterproof";
  }
  if (combined.includes("rain cover") || combined.includes("raincover")) return "rain_cover";
  if (combined.includes("backpack") || combined.includes("shoulder conversion")) return "convertible_in_backpack";
  if (combined.includes("magnetic") || combined.includes("mounting system")) return "magnetic_non_magnetic";
  if (combined.includes("upswept")) return "luggage_suitable_for_upswept_e";
  if (combined.includes("pinlock") || combined.includes("anti fog")) return "pinlock_ready";
  if (combined.includes("sun visor") || combined.includes("dual visor")) return "sun_visor";
  if (combined.includes("bluetooth") || combined.includes("intercom ready") || combined.includes("speaker pocket")) return "bluetooth_ready";
  if (combined.includes("intercom range") || combined.includes("mesh range")) return "intercom_range";
  if (combined.includes("visor wipe") || combined.includes("visor wiper")) return "visor_wipe";
  if (combined.includes("external pocket") || combined.includes("outer pocket")) return "external_pockets";
  if (combined.includes("sole") && (combined.includes("grip") || combined.includes("rubber"))) return "sole_grip";
  if (combined.includes("riding style") || (combined.includes("style") && combined.includes("fit"))) return "riding_style";
  // Keep body-slot armor fields (e.g. Hip Armour, Shoulder Armour, Back Protector) distinct from Certification
  const isSpecificArmorSlot =
    /\b(?:hip|shoulder|elbow|back|chest|knee|shin|thigh|tailbone|spine)\b/.test(combined) &&
    /\b(?:armor|armour|protector|pad)\b/.test(combined);
  if (
    !isSpecificArmorSlot &&
    (combined.includes("certif") ||
      combined.includes("homolog") ||
      combined.includes("safety standard") ||
      combined.includes("armor protection") ||
      combined.includes("armour") ||
      combined.includes("included armor"))
  ) {
    return "certification";
  }
  if (combined.includes("knuckle")) return "knuckle_protection";
  if (combined.includes("ankle") || combined.includes("shin")) return "ankle_protection";
  if (combined.includes("touchscreen") || combined.includes("touch screen")) return "touchscreen_friendly";
  if (combined.includes("glove style") || combined.includes("glove type") || combined.includes("cuff")) return "glove_type";
  if (combined.includes("boot class") || combined.includes("boot type") || combined.includes("boot style")) return "boot_type";
  if (combined.includes("thermal") || combined.includes("warm liner") || combined.includes("winter liner")) return "thermal_liner";
  if (combined.includes("ventilation") || combined.includes("airflow") || combined.includes("air flow")) return "ventilation";
  if (combined.includes("closure") || combined.includes("fasten") || combined.includes("chin strap") || combined.includes("retention")) {
    return "closure_type";
  }
  const isNonPrimaryMaterialField =
    /\b(?:number\s+of\s+shells|shell\s+(?:count|weight|sizes?)|liner|lining|palm|visor|lens|strap|buckle|padding|inner)\b/.test(
      combined
    );
  if (
    !isNonPrimaryMaterialField &&
    (combined.includes("material") || combined.includes("shell") || combined.includes("fabric") || combined.includes("construction"))
  ) {
    return "material";
  }
  if (combined.includes("motorcycle") || combined.includes("compatible bike")) return "motorcycle_model";
  const isNonBikeCompatibility =
    /\b(?:intercom|helmet|pinlock|bluetooth|visor|device|phone|communicator|camera|app|charger)\b/.test(combined);
  if (!isNonBikeCompatibility && (combined.includes("fitment") || combined.includes("compatibility"))) {
    return "bike_compatibility";
  }
  if (combined.includes("placement") || combined.includes("mounting location") || combined.includes("mounting position")) {
    return "placement";
  }
  if (combined.includes("exhaust type") || combined.includes("system type") || combined.includes("slip on") || combined.includes("full system")) {
    return "exhaust_type";
  }
  if (combined.includes("db killer") || combined.includes("baffle") || combined.includes("db level")) {
    return "db_killer";
  }
  if (combined.includes("lumen") || combined.includes("brightness")) return "lumens";
  if (combined.includes("watt")) return "wattage";
  if (combined.includes("voltage")) return "voltage";
  if (combined.includes("color temp") || combined.includes("colour temp") || combined.includes("kelvin")) {
    return "color_temperature";
  }
  if (combined.includes("pad compound") || combined.includes("friction")) return "pad_compound";
  if (
    !isNonTeethSprocketKey(combined) &&
    ((combined.includes("front") && (combined.includes("sprocket") || combined.includes("teeth") || combined.includes("tooth"))) ||
      combined.includes("engine sprocket") ||
      combined.includes("pinion teeth"))
  ) {
    return "front_sprocket_teeth";
  }
  if (
    !isNonTeethSprocketKey(combined) &&
    ((combined.includes("rear") && (combined.includes("sprocket") || combined.includes("teeth") || combined.includes("tooth"))) ||
      combined.includes("wheel sprocket"))
  ) {
    return "rear_sprocket_teeth";
  }
  if (
    (combined.includes("chain") && combined.includes("link")) ||
    combined.includes("link count") ||
    combined.includes("number of links")
  ) {
    return "chain_links";
  }
  if (combined.includes("formulation") || combined.includes("chemical")) return "formulation";
  if (combined.includes("application") || combined.includes("dispenser")) return "application_type";
  if (combined.includes("gender") || combined.includes("rider fit")) return "gender";
  if (combined.includes("brand") || combined.includes("manufacturer")) return "brand";
  const isNonProductWeightField =
    /\b(?:max\s+rider|rider\s+weight|weight\s+limit|load\s+weight|carry\s+weight|shipping\s+weight)\b/.test(combined);
  if (!isNonProductWeightField && combined.includes("weight") && !combined.includes("lightweight")) {
    return "weight";
  }
  if (combined.includes("dimension")) return "dimensions";

  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&times;/gi, "×")
    .replace(/&ndash;|&mdash;/gi, "-");
}

function stripNoiseToPlainText(raw?: string): string {
  if (!raw || typeof raw !== "string") return "";

  let cleaned = raw
    .replace(/\{\{media\b[^}]{0,500}\}\}/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<table\b[\s\S]*?<\/table>/gi, (tableHtml, offset, fullText) => {
      const preceding = fullText.slice(Math.max(0, offset - 200), offset);
      const plainTable = tableHtml.replace(/<[^>]{0,1000}>/g, " ");
      const isSizeChart =
        /catalog-size-chart/i.test(preceding) ||
        /\b(?:size\s*chart|palm\s*(?:width|size)|hand\s*(?:circumference|length)|chest\s*\(|waist\s*\(|uk\s*&\s*india|eu\s*size|cm\s*\/\s*inch)\b/i.test(
          plainTable
        );
      if (isSizeChart) {
        return " ";
      }

      const rows: string[] = [];
      const rowMatches = tableHtml.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
      for (const rowHtml of rowMatches) {
        const cellMatches = rowHtml.match(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi) || [];
        const cells = cellMatches
          .map((cell) =>
            cell
              .replace(/<[^>]{0,1000}>/g, " ")
              .replace(/\s+/g, " ")
              .trim()
          )
          .filter(Boolean);
        if (cells.length === 2) {
          rows.push(`${cells[0]}: ${cells[1]}`);
        } else if (cells.length > 0) {
          rows.push(cells.join(" - "));
        }
      }
      return rows.length > 0 ? `\n${rows.join("\n")}\n` : " ";
    });

  // Remove injected wash-care boilerplate blocks so care notes do not pollute gear armor/detergent specs
  const washIdx = cleaned.search(/step\s*1\s*[-–:]?\s*prep/i);
  if (
    washIdx !== -1 &&
    /(?:detergent|microfiber|microfibre|machine[- ]?wash|tumble\s+dry|leather\s+conditioner)/i.test(
      cleaned.slice(washIdx)
    )
  ) {
    cleaned = cleaned.slice(0, washIdx);
  }

  cleaned = cleaned
    .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]{0,1000}>/g, " ");

  cleaned = decodeHtmlEntities(cleaned)
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/[ \t\r]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();

  // Strip FAQ blocks (heading + Q/A lines) so FAQ answers mentioning other models/specs never leak
  const faqHeadingIdx = cleaned.search(/(?:^|\n)\s*(?:frequently\s+asked\s+questions|faqs?)\s*[:\-–]?\s*(?:\n|$)/i);
  if (faqHeadingIdx !== -1) {
    cleaned = cleaned.slice(0, faqHeadingIdx);
  }

  cleaned = cleaned
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      if (!t) return false;
      if (/^(?:q\s*\d*\s*[:.)-]|\d+\.\s*(?:is|are|does|do|can|will)\b)/i.test(t) && t.endsWith("?")) {
        return false;
      }
      if (/^a\s*\d*\s*[:.)-]\s+/i.test(t)) {
        return false;
      }
      if (/^(?:is\s+(?:it|this|the)|are\s+(?:these|the|they))\b[^.]{0,120}\?$/i.test(t)) {
        return false;
      }
      return true;
    })
    .map((line) =>
      line
        .replace(
          /[^.!?\n]*\b(?:mild\s+soap|microfib(?:er|re)\s+cloth|machine[- ]?wash|tumble\s+dry|harsh\s+chemicals|guide\s+to\s+helmet\s+maintenance)\b[^.!?\n]*[.!?]?/gi,
          " "
        )
        .replace(
          /[^.!?\n]*\b(?:unlike|compared\s+to|compare\s+with|upgrade\s+from|alternative\s+to|check\s+out\s+our|see\s+also)\b[^.!?\n]*[.!?]?/gi,
          " "
        )
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter(Boolean)
    .join("\n");

  return cleaned;
}

function isInsideQuestionOrHypothetical(text: string, matchIdx: number, matchLen: number): boolean {
  const before = text.slice(Math.max(0, matchIdx - 80), matchIdx);
  const after = text.slice(matchIdx + matchLen, Math.min(text.length, matchIdx + matchLen + 80));
  const sentenceStart = Math.max(
    before.lastIndexOf("."),
    before.lastIndexOf("\n"),
    before.lastIndexOf("!"),
    before.lastIndexOf("?")
  );
  const localBefore = (sentenceStart >= 0 ? before.slice(sentenceStart + 1) : before).toLowerCase();
  const qIdx = after.indexOf("?");
  const pIdx = after.search(/[.\n!]/);
  if (qIdx !== -1 && (pIdx === -1 || qIdx < pIdx)) {
    return true;
  }
  if (/\b(?:rather\s+than|instead\s+of|not\s+fully|such\s+as)\b/.test(localBefore)) {
    return true;
  }
  return false;
}

function hasNegationNear(text: string, matchIdx: number, matchLen = 0): boolean {
  const beforeSlice = text.slice(Math.max(0, matchIdx - 42), matchIdx);
  const clauseSepIdx = Math.max(
    beforeSlice.lastIndexOf("."),
    beforeSlice.lastIndexOf("\n"),
    beforeSlice.lastIndexOf(";"),
    beforeSlice.lastIndexOf(":"),
    beforeSlice.lastIndexOf("!")
  );
  const clauseBefore = (clauseSepIdx >= 0 ? beforeSlice.slice(clauseSepIdx + 1) : beforeSlice).toLowerCase();

  if (/\b(?:no|not|without|non|never|avoid|lacks?|free from|doesn't|does not|won't|will not|optional|unlike|instead of|rather than|not\s+100%)\b/.test(clauseBefore)) {
    return true;
  }

  if (matchLen > 0) {
    const afterSlice = text.slice(matchIdx + matchLen, matchIdx + matchLen + 75).toLowerCase();
    const afterBoundary = afterSlice.search(/[.\n;!]/);
    const clauseAfter = afterBoundary >= 0 ? afterSlice.slice(0, afterBoundary) : afterSlice;
    if (/(?:will not|won't|does not|doesn't|not\s+(?:included|available|compatible|supported|work)|sold\s+separately|purchased\s+separately|available\s+separately|bought\s+separately|optional\s+(?:extra|add[- ]?on|upgrade|accessory)|extra\s+cost|damaged|peeling\s+off)/.test(clauseAfter)) {
      return true;
    }
  }

  return false;
}

function formatWeightCleanly(weight: number, unit?: string): string {
  const cleanNum = Number.isInteger(weight) ? String(weight) : String(Number(weight.toFixed(2)));
  return `${cleanNum} ${unit || "kg"}`.trim();
}

function formatGenderValue(raw: string): string {
  return extractNormalizedGenders(raw).join(", ");
}

function cleanMagentoAttributeString(val: string): string {
  if (!val.includes("|")) return val.trim();
  const parts = val
    .replace(/"\|"/g, "|")
    .replace(/"/g, "")
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  return Array.from(new Set(parts)).join(", ");
}

function resolveStructuredField(concept: SpecConcept, ctx?: ProductSpecExtractionContext | null): string {
  if (!ctx) return "";

  switch (concept) {
    case "country_of_origin": {
      const country = (ctx.countryOfManufacture || "").trim();
      return country && !isJunkSpecValue(country) ? country : "";
    }
    case "brand": {
      const brand = (ctx.brand || "").trim();
      return brand && !isJunkSpecValue(brand) ? brand : "";
    }
    case "gender": {
      return ctx.gender ? formatGenderValue(ctx.gender) : "";
    }
    case "weight": {
      if (typeof ctx.weight === "number" && Number.isFinite(ctx.weight) && ctx.weight > 0) {
        return formatWeightCleanly(ctx.weight, ctx.weightUnit);
      }
      return "";
    }
    case "dimensions": {
      if (
        typeof ctx.length === "number" &&
        ctx.length > 0 &&
        typeof ctx.breadth === "number" &&
        ctx.breadth > 0 &&
        typeof ctx.height === "number" &&
        ctx.height > 0
      ) {
        return `${ctx.length} × ${ctx.breadth} × ${ctx.height} ${ctx.dimensionUnit || "cm"}`;
      }
      return "";
    }
    case "color":
    case "size": {
      if (!Array.isArray(ctx.variants) || ctx.variants.length === 0) return "";
      const collected = new Set<string>();
      for (const v of ctx.variants) {
        if (!v?.attributes) continue;
        const attrs = v.attributes instanceof Map ? Object.fromEntries(v.attributes) : v.attributes;
        for (const [k, rawV] of Object.entries(attrs)) {
          const lk = k.toLowerCase();
          const val = String(rawV || "").trim();
          if (!val || isJunkSpecValue(val)) continue;
          if (concept === "color" && (lk === "color" || lk === "colour")) collected.add(val);
          if (concept === "size" && lk.includes("size")) collected.add(val);
        }
      }
      return collected.size > 0 ? Array.from(collected).slice(0, 12).join(", ") : "";
    }
    default:
      return "";
  }
}

interface ExtractedKeyValue {
  rawKey: string;
  normKey: string;
  value: string;
  concept: SpecConcept | null;
}

const IGNORED_KV_KEYS = new Set([
  "note",
  "notes",
  "tip",
  "tips",
  "warning",
  "important",
  "disclaimer",
  "faq",
  "faqs",
  "q",
  "a",
  "step",
  "steps",
  "http",
  "https",
]);

function isSizeChartTableHtml(tableHtml: string, preceding: string): boolean {
  const plainTable = tableHtml.replace(/<[^>]{0,1000}>/g, " ");
  return (
    /catalog-size-chart|size-chart-table/i.test(preceding) ||
    /size-chart-table/i.test(tableHtml) ||
    /\b(?:size\s*chart|size\s*guide|palm\s*(?:width|size)|hand\s*(?:circumference|length)|chest\s*\(|waist\s*\(|uk\s*\/\s*ind\s*size|uk\s*&\s*india|eu\s*size|euro\s*size|cm\s*\/\s*inch)\b/i.test(
      plainTable
    )
  );
}

function isComparisonTableHtml(tableHtml: string, preceding: string): boolean {
  const rowMatches = tableHtml.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
  const hasMultiColumnMatrix = rowMatches.some((rowHtml) => {
    const cellMatches = rowHtml.match(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi) || [];
    return cellMatches.length > 2;
  });
  if (hasMultiColumnMatrix) return true;
  if (/\b(?:compare|comparison|vs\.?|versus|difference\s+between|other\s+models?|alternatives?|which\s+\w+\s+is\s+right|faq|frequently\s+asked)\b/i.test(preceding)) {
    return true;
  }
  return false;
}

function isProseLikeSpecValue(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 85) return true;
  if (/[.!?]\s+[A-Z]/.test(trimmed)) return true;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  return wordCount >= 12;
}

function isHelmetContext(ctx?: ProductSpecExtractionContext | null, fieldLabel?: string): boolean {
  const hint = `${ctx?.categoryHint || ""} ${ctx?.name || ""}`.trim();
  if (/\b(?:helmet|helmets)\b/i.test(hint) && !/\b(?:bag|cleaner|spray|lock|visor\s+wipe|pinlock\s+insert|communicator|intercom|pant|jacket|glove|boot|vest)\b/i.test(hint)) {
    return true;
  }
  if (fieldLabel && /\bshell\s+material\b/i.test(fieldLabel) && !/\bouter\s+shell\b/i.test(fieldLabel) && !/\b(?:jacket|pant|suit|apparel|bag|luggage|glove|boot)\b/i.test(hint)) {
    return true;
  }
  return false;
}

function isNonHelmetShellCategory(ctx?: ProductSpecExtractionContext | null, fieldLabel?: string): boolean {
  const hint = `${ctx?.categoryHint || ""} ${ctx?.name || ""}`.trim();
  if (fieldLabel && /\bouter\s*shell\b/i.test(fieldLabel)) return true;
  return /\b(?:jacket|jackets|pant|pants|suit|suits|jeans|apparel|bag|bags|luggage|tank\s*bag|tail\s*bag|saddle\s*bag|dry\s*bag|glove|gloves|boot|boots|shoe|shoes|vest|rain\s*wear)\b/i.test(hint);
}

function parseNumericWeightFromText(raw: string): string {
  const clean = raw.replace(/\b(?:up\s*to\s+)?\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|gms|grams?)\s+of\s+weight\b/gi, " ");
  const m =
    clean.match(/\b(?:weighs?|weight)(?:\s+(?:around|approx\.?|approximately|about|is|of)){0,2}\s*[:\-–~]?\s*(?:~|approx\.?\s*)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:\(\s*±\s*(\d+)\s*(?:g|gr\.?|gm|gms|grams?)?\s*\)\s*)?(kg|kgs|g|gr\.?|gm|gms|grams?)\b/i) ||
    clean.match(/\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:\(?\s*±\s*(\d+)\s*(?:g|gr\.?|gm|gms|grams?)?\s*\)?\s*)?(kg|kgs|g|gr\.?|gm|gms|grams?)\b(?=.{0,25}\b(?:helmet|shell|weight|lightweight|gram)\b)/i);
  if (m) {
    const numStr = m[1].replace(/,/g, "");
    const num = Number(numStr);
    if (!Number.isFinite(num) || num <= 0) return "";
    const unitRaw = m[3].toLowerCase();
    const unit = unitRaw.startsWith("kg") ? "kg" : "g";
    if (unit === "g" && num > 15000) return "";
    if (unit === "kg" && num > 100) return "";
    const tol = m[2] ? ` (±${m[2]} g)` : "";
    return `${numStr} ${unit}${tol}`;
  }
  const bareWithTol = clean.match(/^\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:\(\s*±\s*(\d+)\s*(?:g|gr\.?|gm|gms|grams?)?\s*\))\s*$/i);
  if (bareWithTol) {
    const numStr = bareWithTol[1].replace(/,/g, "");
    return `${numStr} g (±${bareWithTol[2]} g)`;
  }
  return "";
}

function cleanKvText(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]{0,1000}>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function stripParentheticalUnit(raw: string): string {
  return raw.replace(/\s*\([^)]{1,18}\)\s*/g, " ").replace(/\s+/g, " ").trim();
}

function matchesAnyTemplateField(
  rawKey: string,
  normKey: string,
  templateFields: SpecFieldDefinition[]
): boolean {
  if (templateFields.length === 0) return false;
  const strippedNorm = normalizeLookupKey(stripParentheticalUnit(rawKey));
  const singularNorm = normKey.replace(/s$/, "");
  const singularStripped = strippedNorm.replace(/s$/, "");
  const kvTokens = tokenizeSpecName(stripParentheticalUnit(rawKey));

  for (const field of templateFields) {
    const fieldConcept = inferSpecConcept(field.key || "", field.label || "");
    if (
      (fieldConcept === "front_sprocket_teeth" || fieldConcept === "rear_sprocket_teeth") &&
      isNonTeethSprocketKey(rawKey)
    ) {
      continue;
    }
    const fNormKey = normalizeLookupKey(field.key || "");
    const fNormLabel = normalizeLookupKey(field.label || "");
    const fStrippedLabel = normalizeLookupKey(stripParentheticalUnit(field.label || ""));
    if (
      normKey === fNormKey ||
      normKey === fNormLabel ||
      normKey === fStrippedLabel ||
      strippedNorm === fNormKey ||
      strippedNorm === fNormLabel ||
      strippedNorm === fStrippedLabel ||
      (singularNorm && (singularNorm === fNormKey.replace(/s$/, "") || singularNorm === fNormLabel.replace(/s$/, ""))) ||
      (singularStripped &&
        (singularStripped === fNormKey.replace(/s$/, "") ||
          singularStripped === fNormLabel.replace(/s$/, "")))
    ) {
      return true;
    }

    if (kvTokens.size > 0) {
      const fTokens = tokenizeSpecName(`${field.key || ""} ${stripParentheticalUnit(field.label || "")}`);
      let overlap = 0;
      for (const t of kvTokens) {
        if (fTokens.has(t)) overlap++;
      }
      if (overlap >= 2) {
        return true;
      }
    }
  }
  return false;
}

function extractStructuredKeyValues(
  ctx?: ProductSpecExtractionContext | null,
  templateFields?: SpecFieldDefinition[] | null,
  options?: { tablesOnly?: boolean }
): ExtractedKeyValue[] {
  if (!ctx) return [];
  const rawSources = [ctx.shortDescription || "", ctx.description || ""].filter(Boolean);
  if (rawSources.length === 0) return [];

  const tablesOnly = Boolean(options?.tablesOnly);
  const activeTemplateFields = Array.isArray(templateFields) ? templateFields : [];
  const results: ExtractedKeyValue[] = [];
  const seen = new Set<string>();

  const pushPair = (rawKey: string, rawVal: string) => {
    const k = rawKey.replace(/[:\-–\s]+$/, "").trim();
    const v = rawVal.replace(/^[:\-–\s]+/, "").trim();
    if (!k || k.length > 48 || !v || v.length > 180) return;
    if (/^(?:q|a)\s*\d*$/i.test(k) || /^step\s*\d+$/i.test(k)) return;
    const normKey = normalizeLookupKey(k);
    if (!normKey || IGNORED_KV_KEYS.has(normKey)) return;
    if (isJunkSpecValue(v)) return;
    const dedupeKey = `${normKey}::${v.toLowerCase()}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    results.push({
      rawKey: k,
      normKey,
      value: v,
      concept: inferSpecConcept(normKey, k),
    });
  };

  for (const rawHtml of rawSources) {
    // Strip FAQ sections before scanning tables/bullets so FAQ answers never pollute specs
    const faqCutIdx = rawHtml.search(/<h[1-6][^>]*>\s*(?:frequently\s+asked\s+questions|faqs?)\b/i);
    const scopedHtml = faqCutIdx !== -1 ? rawHtml.slice(0, faqCutIdx) : rawHtml;

    // 1. HTML specification tables (skipping size charts & comparison matrices)
    const tableRe = /<table\b[\s\S]*?<\/table>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tableRe.exec(scopedHtml)) !== null) {
      const tableHtml = tm[0];
      const preceding = scopedHtml.slice(Math.max(0, tm.index - 200), tm.index);
      if (isSizeChartTableHtml(tableHtml, preceding)) continue;
      if (isComparisonTableHtml(tableHtml, preceding)) continue;
      const rowMatches = tableHtml.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
      for (const rowHtml of rowMatches) {
        const cellMatches = rowHtml.match(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi) || [];
        if (cellMatches.length === 2) {
          const k = cleanKvText(cellMatches[0]);
          const v = cleanKvText(cellMatches[1]);
          pushPair(k, v);
        }
      }
    }

    // Strict PDP mode stops after clean 2-column HTML specification tables
    if (tablesOnly) continue;

    // 2. HTML <li> / <p> with <strong>Key:</strong> Value or <b>Key:</b> Value (also handles colon outside tag and dash separator)
    const boldKvRe = /<(?:li|p)\b[^>]*>\s*(?:<span\b[^>]*>\s*)?<(?:strong|b)>([^<]{2,55}?)(?::\s*<\/(?:strong|b)>|<\/(?:strong|b)>\s*(?::|–|-)\s*)(?:<\/span>\s*)?([\s\S]{1,220}?)<\/(?:li|p)>/gi;
    let bm: RegExpExecArray | null;
    while ((bm = boldKvRe.exec(scopedHtml)) !== null) {
      const k = cleanKvText(bm[1]);
      const v = cleanKvText(bm[2]);
      pushPair(k, v);
    }

    // 3. Plain <li>Key: Value</li>, <p>/<br>/<div>-separated lines, and pipe/semicolon-delimited pairs
    // Matches any known SpecConcept OR any active admin-configured template field key/label.
    const lineChunks = scopedHtml
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:li|p|div|tr)>/gi, "\n")
      .split("\n");
    for (const chunk of lineChunks) {
      const plainLine = cleanKvText(chunk);
      if (!plainLine || plainLine.length > 240) continue;
      const subParts = plainLine.includes("|") || plainLine.includes(";")
        ? plainLine.split(/\s*[|;]\s*/)
        : [plainLine];
      for (const part of subParts) {
        const plain = part.trim();
        if (!plain || plain.length > 180) continue;
        const plainKv = plain.match(/^([A-Za-z][A-Za-z0-9\s/&().,-]{1,42}?)\s*:\s*([^:\n]{1,120})$/);
        if (!plainKv) continue;
        const k = plainKv[1].trim();
        const v = plainKv[2].trim();
        if (/^https?$/i.test(k) || /^(?:note|notes|tip|faq|step|q|a|important|warning)$/i.test(k)) continue;
        const normK = normalizeLookupKey(k);
        if (
          inferSpecConcept(normK, k) ||
          matchesAnyTemplateField(k, normK, activeTemplateFields)
        ) {
          pushPair(k, v);
        }
      }
    }
  }

  return results;
}

function normalizeMatchedKvValue(
  kv: ExtractedKeyValue,
  fieldLabel: string,
  concept: SpecConcept | null,
  ctx?: ProductSpecExtractionContext | null
): string {
  const val = kv.value.trim();
  const helmetCtx = isHelmetContext(ctx, fieldLabel);
  if (concept === "waterproof") {
    const extracted = extractWaterproofFromTexts(val);
    if (extracted) return extracted;
    if (isProseLikeSpecValue(val)) return "";
    return /\b(?:water\s*proof|water[- ]?resistant|stormproof|ip[- ]?(?:x|[0-6])[ -]?[5-8]|membrane|seam[- ]?sealed|heat[- ]?welded)\b/i.test(val)
      ? val
      : "";
  }
  if (concept === "certification") {
    return extractCertificationFromTexts(val, { isHelmetContext: helmetCtx });
  }
  if (concept === "warranty") {
    return extractWarrantyFromTexts(val);
  }
  if (concept === "material") {
    if (!isProseLikeSpecValue(val)) return val;
    return extractMaterialFromTexts(val, fieldLabel, ctx);
  }
  if (concept === "weight") {
    const parsedWeight = parseNumericWeightFromText(`${kv.rawKey}: ${val}`) || parseNumericWeightFromText(val);
    return parsedWeight;
  }
  if (concept === "color_temperature") {
    const kRange = val.match(/\b(\d{4}\s*k(?:\s*(?:-|to|–)\s*\d{4}\s*k)?)\b/i);
    if (!kRange) return "";
    const firstNum = parseInt(kRange[1], 10);
    if (!Number.isFinite(firstNum) || firstNum < 2700 || firstNum > 10000) return "";
    return !isProseLikeSpecValue(val) ? val : kRange[1].toUpperCase().replace(/\s+/g, " ");
  }
  if (concept === "voltage") {
    const vMatch = val.match(/\b(?:DC\s*)?\d{1,2}(?:\.\d+)?(?:\s*(?:-|to|–)\s*\d{1,2}(?:\.\d+)?)?\s*V(?:DC)?\b/i);
    if (!vMatch) return "";
    return !isProseLikeSpecValue(val) ? val.replace(/\.$/, "") : vMatch[0].trim();
  }
  if (concept === "wattage") {
    const wMatch = val.match(/\b\d+(?:\.\d+)?\s*(?:W|watts?)\b/i);
    if (!wMatch) return "";
    return !isProseLikeSpecValue(val) ? val.replace(/\.$/, "") : wMatch[0].trim();
  }
  if (concept === "lumens") {
    const lMatch = val.match(/\b(?:\d{1,3}(?:,\d{3})+|\d{3,5})(?:\s*(?:-|to|–)\s*(?:\d{1,3}(?:,\d{3})+|\d{3,5}))?\s*(?:lumens?|lm)\b/i);
    if (!lMatch) return "";
    return !isProseLikeSpecValue(val) ? val.replace(/\.$/, "") : lMatch[0].trim();
  }
  if (concept === "front_sprocket_teeth" || concept === "rear_sprocket_teeth") {
    if (isNonTeethSprocketKey(kv.rawKey)) return "";
    const extracted = extractConceptFromTexts(
      concept,
      { primaryText: `${kv.rawKey}: ${val}`, bodyText: "", allText: `${kv.rawKey}: ${val}` },
      fieldLabel,
      ctx
    );
    if (extracted) return extracted;
    const bareNum = val.match(/^\s*(\d{1,2})\s*T?\s*$/i);
    if (bareNum) {
      const num = Number(bareNum[1]);
      const min = concept === "front_sprocket_teeth" ? FRONT_SPROCKET_MIN_TEETH : REAR_SPROCKET_MIN_TEETH;
      const max = concept === "front_sprocket_teeth" ? FRONT_SPROCKET_MAX_TEETH : REAR_SPROCKET_MAX_TEETH;
      if (num >= min && num <= max) return `${num}T`;
    }
    return "";
  }
  if (concept === "chain_links") {
    const bareLinks = val.match(/^\s*(\d{2,3})(?:\s*(\+\s*\d{1,2}))?\s*$/);
    if (bareLinks) {
      const num = Number(bareLinks[1]);
      if (num >= 60 && num <= 160) {
        return bareLinks[2] ? `${num}${bareLinks[2].replace(/\s+/g, "")}` : `${num}`;
      }
      return "";
    }
    const extracted = extractConceptFromTexts(
      concept,
      { primaryText: `${kv.rawKey}: ${val}`, bodyText: "", allText: `${kv.rawKey}: ${val}` },
      fieldLabel,
      ctx
    );
    if (extracted) return extracted;
    return "";
  }
  if (concept === "closure_type") {
    if (!isProseLikeSpecValue(val)) return val.replace(/\.$/, "");
    return extractClosureFromTexts(val);
  }
  if (
    concept === "pinlock_ready" ||
    concept === "sun_visor" ||
    concept === "bluetooth_ready" ||
    concept === "rain_cover" ||
    concept === "thermal_liner" ||
    concept === "db_killer" ||
    concept === "touchscreen_friendly" ||
    concept === "visor_wipe"
  ) {
    if (!isProseLikeSpecValue(val)) return val;
    return extractConceptFromTexts(
      concept,
      { primaryText: val, bodyText: "", allText: val },
      fieldLabel,
      ctx
    );
  }
  if (isProseLikeSpecValue(val)) return "";
  return val;
}

function tokenizeSpecName(raw: string): Set<string> {
  const stop = new Set(["and", "or", "the", "of", "for", "in", "with", "sizes", "size", "included"]);
  return new Set(
    normalizeLookupKey(raw)
      .split("_")
      .map((t) => (t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t))
      .filter((t) => t && !stop.has(t))
  );
}

function resolveFromStructuredKeyValues(
  kvEntries: ExtractedKeyValue[],
  field: SpecFieldDefinition,
  concept: SpecConcept | null,
  options?: { strictMatch?: boolean; ctx?: ProductSpecExtractionContext | null }
): string {
  if (kvEntries.length === 0) return "";
  const strictMatch = Boolean(options?.strictMatch);
  const fieldNormKey = normalizeLookupKey(field.key || "");
  const fieldNormLabel = normalizeLookupKey(field.label || "");
  const fieldStrippedLabel = normalizeLookupKey(stripParentheticalUnit(field.label || ""));
  const conceptAliases = concept ? new Set(ATTRIBUTES_BY_CONCEPT[concept] || []) : null;
  const fieldTokens = tokenizeSpecName(`${field.key || ""} ${stripParentheticalUnit(field.label || "")}`);

  let best: { kv: ExtractedKeyValue; score: number } | null = null;

  for (const kv of kvEntries) {
    if (
      (concept === "front_sprocket_teeth" || concept === "rear_sprocket_teeth") &&
      isNonTeethSprocketKey(kv.rawKey)
    ) {
      continue;
    }
    // Never let a single generic token like "Color" collide with "Color Temperature"
    if (concept === "color_temperature" && kv.concept && kv.concept !== "color_temperature") {
      continue;
    }
    let score = 0;
    const strippedKvNorm = normalizeLookupKey(stripParentheticalUnit(kv.rawKey));
    const singularKv = kv.normKey.replace(/s$/, "");
    const singularStrippedKv = strippedKvNorm.replace(/s$/, "");
    const singularKey = fieldNormKey.replace(/s$/, "");
    const singularLabel = fieldNormLabel.replace(/s$/, "");
    const singularStrippedLabel = fieldStrippedLabel.replace(/s$/, "");

    if (
      kv.normKey === fieldNormKey ||
      kv.normKey === fieldNormLabel ||
      strippedKvNorm === fieldNormKey ||
      strippedKvNorm === fieldNormLabel ||
      (fieldStrippedLabel && strippedKvNorm === fieldStrippedLabel) ||
      singularKv === singularKey ||
      singularKv === singularLabel ||
      (singularStrippedKv && (singularStrippedKv === singularKey || singularStrippedKv === singularStrippedLabel))
    ) {
      score = 100;
    } else if (
      conceptAliases &&
      (conceptAliases.has(kv.normKey) ||
        conceptAliases.has(singularKv) ||
        conceptAliases.has(strippedKvNorm))
    ) {
      score = 90;
    } else if (!strictMatch && concept && kv.concept === concept) {
      score = 80;
    } else if (!strictMatch && fieldTokens.size > 0) {
      const kvTokens = tokenizeSpecName(stripParentheticalUnit(kv.rawKey));
      let overlap = 0;
      for (const t of kvTokens) {
        if (fieldTokens.has(t)) overlap++;
      }
      if (overlap >= 2) {
        score = 60 + overlap * 5;
      }
    }

    if (score > 0 && (!best || score > best.score)) {
      best = { kv, score };
    }
  }

  if (!best) return "";
  return normalizeMatchedKvValue(best.kv, field.label || "", concept, options?.ctx);
}

interface PreparedTexts {
  primaryText: string;
  bodyText: string;
  allText: string;
}

function prepareTexts(ctx?: ProductSpecExtractionContext | null): PreparedTexts {
  const name = stripNoiseToPlainText(ctx?.name);
  const shortDesc = stripNoiseToPlainText(ctx?.shortDescription);
  const desc = stripNoiseToPlainText(ctx?.description);
  const primaryText = [name, shortDesc].filter(Boolean).join("\n");
  const allText = [primaryText, desc].filter(Boolean).join("\n");
  return { primaryText, bodyText: desc, allText };
}

function extractCapacityFromTexts(texts: PreparedTexts): string {
  const searchOrder = [texts.primaryText, texts.bodyText].filter(Boolean);
  for (const chunk of searchOrder) {
    const rangeMatch = chunk.match(
      /\b(\d+(?:\.\d+)?)\s*(?:l|ltrs?\.?|litres?|liters?)?\s*(?:-|to|–)\s*(\d+(?:\.\d+)?)\s*(?:l|ltrs?\.?|litres?|liters?)\b/i
    );
    if (rangeMatch) {
      return `${rangeMatch[1]} - ${rangeMatch[2]} Litres`;
    }

    // Check explicit litres words or capital "L" adjacent to luggage terms
    const re = /\b(\d+(?:\.\d+)?)\s*(?:(ltrs?\.?|litres?|liters?)|L(?=\s*(?:\b|capacity|bag|pack|volume|expandable|dry|tail|saddle|tank|$)))/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(chunk)) !== null) {
      const after = chunk.slice(m.index + m[0].length, m.index + m[0].length + 28).toLowerCase();
      if (/^\s*(?:water\s+bottle|bottle|flask)/.test(after)) continue;
      // Avoid accidental uppercase/lowercase match on unitless "1 L" inside apparel sizing unless unit word matched
      if (!m[2]) {
        const before = chunk.slice(Math.max(0, m.index - 20), m.index).toLowerCase();
        if (/(?:size|chest|waist)\s*$/.test(before)) continue;
      }
      const num = parseFloat(m[1]);
      if (!Number.isFinite(num) || num <= 0 || num > 250) continue;
      return num === 1 ? "1 Litre" : `${m[1]} Litres`;
    }
  }
  return "";
}

function extractVolumeInMlFromTexts(texts: PreparedTexts): string {
  for (const chunk of [texts.primaryText, texts.bodyText].filter(Boolean)) {
    const mlMatch = chunk.match(/\b(\d+(?:\.\d+)?)\s*(ml|millilitres?|milliliters?)\b/i);
    if (mlMatch) return `${mlMatch[1]} ml`;
    const ltrMatch = chunk.match(/\b(\d+(?:\.\d+)?)\s*(ltrs?\.?|litres?|liters?)\b/i);
    if (ltrMatch) {
      const after = chunk.slice((ltrMatch.index || 0) + ltrMatch[0].length, (ltrMatch.index || 0) + ltrMatch[0].length + 24).toLowerCase();
      if (!/^\s*water\s+bottle/.test(after)) {
        return parseFloat(ltrMatch[1]) === 1 ? "1 Litre" : `${ltrMatch[1]} Litres`;
      }
    }
  }
  return "";
}

function extractCertificationFromTexts(
  allText: string,
  options?: { isHelmetContext?: boolean }
): string {
  const allowHelmetCerts = options?.isHelmetContext !== false;
  const helmetCerts: string[] = [];

  if (allowHelmetCerts) {
    const ece2206 = allText.match(/\bece\s*(?:r[- ]?)?22\.?06\b/i);
    if (ece2206 && !hasNegationNear(allText, ece2206.index || 0, ece2206[0].length) && !isInsideQuestionOrHypothetical(allText, ece2206.index || 0, ece2206[0].length)) {
      helmetCerts.push("ECE 22.06");
    } else {
      const ece2205 = allText.match(/\bece\s*(?:r[- ]?)?22\.?05(?:\s*\(p\/j\))?/i);
      if (ece2205 && !hasNegationNear(allText, ece2205.index || 0, ece2205[0].length) && !isInsideQuestionOrHypothetical(allText, ece2205.index || 0, ece2205[0].length)) {
        helmetCerts.push(/\bece\s*(?:r[- ]?)?22\.?05\s*\(p\/j\)/i.test(ece2205[0]) ? "ECE 22.05 (P/J)" : "ECE 22.05");
      } else {
        const ece22 = allText.match(/\bece\s*r[- ]?22\b/i);
        if (ece22 && !hasNegationNear(allText, ece22.index || 0, ece22[0].length) && !isInsideQuestionOrHypothetical(allText, ece22.index || 0, ece22[0].length)) {
          helmetCerts.push("ECE R22");
        }
      }
    }

    const dotMatch = allText.match(/\bDOT\b(?!\s*(?:matrix|pattern|print|grid))|\bdot\s*(?:certified|approved|fmvss)\b/i);
    if (dotMatch && !hasNegationNear(allText, dotMatch.index || 0, dotMatch[0].length) && !isInsideQuestionOrHypothetical(allText, dotMatch.index || 0, dotMatch[0].length)) {
      helmetCerts.push("DOT");
    }

    const isiMatch = allText.match(/\b(?:is\s*4151|isi\s*(?:certified|approved|mark))\b|\bISI\b(?!\s*[-–]\s*ISO\b|\s+fittings?\b)/i);
    if (
      isiMatch &&
      !/\bisi\s*[-–]\s*iso\b/i.test(allText.slice(Math.max(0, (isiMatch.index || 0) - 2), (isiMatch.index || 0) + isiMatch[0].length + 6)) &&
      !hasNegationNear(allText, isiMatch.index || 0, isiMatch[0].length) &&
      !isInsideQuestionOrHypothetical(allText, isiMatch.index || 0, isiMatch[0].length)
    ) {
      helmetCerts.push("ISI");
    }

    const snellMatch = allText.match(/\bSNELL\s*(?:M\d{4}|certified|approved|homologat\w*|standard)\b/i);
    if (snellMatch && !hasNegationNear(allText, snellMatch.index || 0, snellMatch[0].length) && !isInsideQuestionOrHypothetical(allText, snellMatch.index || 0, snellMatch[0].length)) {
      helmetCerts.push(snellMatch[0].replace(/\s*(?:certified|approved|homologat\w*|standard)$/i, "").trim().toUpperCase());
    }

    const fimMatch = allText.match(/\bFIM\b(?=\s*(?:homologat|certifi|approv|spec|racing))/i);
    if (fimMatch && !hasNegationNear(allText, fimMatch.index || 0, fimMatch[0].length) && !isInsideQuestionOrHypothetical(allText, fimMatch.index || 0, fimMatch[0].length)) {
      helmetCerts.push("FIM");
    }

    if (helmetCerts.length > 0) {
      return Array.from(new Set(helmetCerts)).join(" & ");
    }
  }

  const isOptionalArmorMention = (idx: number, len: number): boolean => {
    const before = allText.slice(Math.max(0, idx - 32), idx).toLowerCase();
    if (/\b(?:optional|compatible\s+with|upgrade\s+to|ready\s+for|pocket\s+for|fits)\s+$/.test(before)) {
      return true;
    }
    return hasNegationNear(allText, idx, len) || isInsideQuestionOrHypothetical(allText, idx, len);
  };

  const armorCerts: string[] = [];
  const l2Match = allText.match(/\bce\s*(?:approved\s*|certified\s*)?level\s*[-]?\s*2\b|\blevel\s*[-]?\s*2\s*(?:ce\s*)?(?:armor|armour|protector)/i);
  const l1Match = allText.match(/\bce\s*(?:approved\s*|certified\s*)?level\s*[-]?\s*1\b|\blevel\s*[-]?\s*1\s*(?:ce\s*)?(?:armor|armour|protector)/i);
  const enBaseMatch = allText.match(/\b(?:ce\s*[- ]?(?:approved|certified)|en\s*13594|en\s*13634|en\s*17092|en\s*1621[- ]?[123])\b/i);

  if (l2Match && !isOptionalArmorMention(l2Match.index || 0, l2Match[0].length)) {
    armorCerts.push("CE Level 2");
  } else if (l1Match && !isOptionalArmorMention(l1Match.index || 0, l1Match[0].length)) {
    armorCerts.push("CE Level 1");
  } else if (enBaseMatch && !isOptionalArmorMention(enBaseMatch.index || 0, enBaseMatch[0].length)) {
    const enMatch = allText.match(/\bEN\s*(13594(?::\d{4}(?:-\d)?)?(?:-KP)?|13634(?::\d{4})?|17092(?:-\d)?|1621-[123](?::\d{4})?)\b/i);
    armorCerts.push(enMatch ? `CE Certified (EN ${enMatch[1].toUpperCase()})` : "CE Certified");
  }

  const sasMatch = allText.match(/\bsas[- ]?tec\b/i);
  if (sasMatch && !isOptionalArmorMention(sasMatch.index || 0, sasMatch[0].length)) armorCerts.push("SAS-TEC");

  const knoxMicroMatch = allText.match(/\bknox\s*micro[- ]?lock\b/i);
  const knoxSpsMatch = allText.match(/\bknox\s*sps\b/i);
  const knoxMatch = allText.match(/\bknox\b/i);
  if (knoxMicroMatch && !isOptionalArmorMention(knoxMicroMatch.index || 0, knoxMicroMatch[0].length)) {
    armorCerts.push("Knox Micro-Lock");
  } else if (knoxSpsMatch && !isOptionalArmorMention(knoxSpsMatch.index || 0, knoxSpsMatch[0].length)) {
    armorCerts.push("Knox SPS");
  } else if (knoxMatch && !isOptionalArmorMention(knoxMatch.index || 0, knoxMatch[0].length)) {
    armorCerts.push("Knox Armor");
  }

  const d3oMatch = allText.match(/\bd3o\b/i);
  if (d3oMatch && !isOptionalArmorMention(d3oMatch.index || 0, d3oMatch[0].length)) armorCerts.push("D3O");

  return Array.from(new Set(armorCerts)).join(" • ");
}

function getLocalClauseAround(text: string, idx: number, len: number): string {
  const before = text.slice(Math.max(0, idx - 80), idx);
  const after = text.slice(idx + len, Math.min(text.length, idx + len + 80));
  const start = Math.max(before.lastIndexOf("."), before.lastIndexOf("\n"), before.lastIndexOf("!"));
  const end = after.search(/[.\n!]/);
  return `${start >= 0 ? before.slice(start + 1) : before}${text.slice(idx, idx + len)}${end >= 0 ? after.slice(0, end) : after}`;
}

function extractWaterproofFromTexts(allText: string): string {
  const ipMatch = allText.match(/\bip[- ]?(x|[0-6])[ -]?([5-8])\b/i);
  if (
    ipMatch &&
    !hasNegationNear(allText, ipMatch.index || 0, ipMatch[0].length) &&
    !isInsideQuestionOrHypothetical(allText, ipMatch.index || 0, ipMatch[0].length)
  ) {
    return `IP${ipMatch[1].toUpperCase()}${ipMatch[2]} Waterproof`;
  }

  const membranes: Array<{ pattern: RegExp; label: string }> = [
    { pattern: /\bReissa\b/i, label: "100% Waterproof (Reissa Membrane)" },
    { pattern: /\bGore[- ]?Tex\b/i, label: "100% Waterproof (Gore-Tex Membrane)" },
    { pattern: /\bDryTek\b/i, label: "100% Waterproof (DryTek Membrane)" },
    { pattern: /\bHumax\b/i, label: "100% Waterproof (Humax Membrane)" },
    { pattern: /\bHipora\b/i, label: "100% Waterproof (Hipora Membrane)" },
    { pattern: /\bDrystar\b/i, label: "100% Waterproof (Drystar Membrane)" },
  ];
  for (const mem of membranes) {
    const mm = allText.match(mem.pattern);
    if (
      mm &&
      !hasNegationNear(allText, mm.index || 0, mm[0].length) &&
      !isInsideQuestionOrHypothetical(allText, mm.index || 0, mm[0].length)
    ) {
      return mem.label;
    }
  }

  const hundredRe = /\b100%\s*water\s*proof\b/gi;
  let hm: RegExpExecArray | null;
  while ((hm = hundredRe.exec(allText)) !== null) {
    if (isInsideQuestionOrHypothetical(allText, hm.index, hm[0].length)) continue;
    if (hasNegationNear(allText, hm.index, hm[0].length)) {
      return "Not Waterproof";
    }
    const local = getLocalClauseAround(allText, hm.index, hm[0].length);
    if (/heat[- ]?welded/i.test(local) || /heat[- ]?welded\s+seams/i.test(allText)) {
      return "100% Waterproof (Heat-Welded Seams)";
    }
    if (/seam[- ]?sealed/i.test(local) || /seam[- ]?sealed/i.test(allText)) {
      return "100% Waterproof (Seam-Sealed)";
    }
    return "100% Waterproof";
  }

  const rainLinerMatch = allText.match(/\b(?:external\s+|detachable\s+|standalone\s+)?(?:waterproof\s+)?rain\s*liner\b/i);
  if (
    rainLinerMatch &&
    !hasNegationNear(allText, rainLinerMatch.index || 0, rainLinerMatch[0].length) &&
    !isInsideQuestionOrHypothetical(allText, rainLinerMatch.index || 0, rainLinerMatch[0].length)
  ) {
    return "Rain Liner Included";
  }

  const nonWpMatch = allText.match(/\bnon[- ]?waterproof\b/i);
  if (nonWpMatch) return "Non-Waterproof";

  const wpRe = /\bwater\s*proof\b/gi;
  let wm: RegExpExecArray | null;
  while ((wm = wpRe.exec(allText)) !== null) {
    if (isInsideQuestionOrHypothetical(allText, wm.index, wm[0].length)) continue;

    // Ignore waterproof when it only refers to a small pocket, zipper, tech pocket, or separate socks
    const afterWord = allText.slice(wm.index + wm[0].length, wm.index + wm[0].length + 28).toLowerCase();
    if (/^\s*(?:socks?|pockets?|zippers?|tech\s+pockets?|tech\s+for\s+protected|dry\s+bags?|riding\s+gear)\b/.test(afterWord)) continue;
    const beforeSlice = allText.slice(Math.max(0, wm.index - 45), wm.index).toLowerCase();
    if (/\b(?:cargo\s+pocket|napoleon\s+pocket|drycore|pocket\s*:\s*[^.\n]{0,30}|pocket\s+uses|internal\s+waterproof)\b/.test(beforeSlice)) continue;

    if (!hasNegationNear(allText, wm.index, wm[0].length)) {
      const local = getLocalClauseAround(allText, wm.index, wm[0].length);
      if (/heat[- ]?welded/i.test(local)) return "100% Waterproof (Heat-Welded Seams)";
      if (/seam[- ]?sealed/i.test(local)) return "100% Waterproof (Seam-Sealed)";
      return "Waterproof";
    }
    return "Not Waterproof";
  }

  const wrMatch = allText.match(/\bwater[- ]?(?:resistant|repellent)\b/i);
  if (
    wrMatch &&
    !hasNegationNear(allText, wrMatch.index || 0, wrMatch[0].length) &&
    !isInsideQuestionOrHypothetical(allText, wrMatch.index || 0, wrMatch[0].length)
  ) {
    return "Water-Resistant";
  }

  return "";
}

function extractMaterialFromTexts(
  allText: string,
  fieldLabel?: string,
  ctx?: ProductSpecExtractionContext | null
): string {
  const isHelmetShellField =
    Boolean(fieldLabel && /\bshell\b/i.test(fieldLabel)) &&
    !isNonHelmetShellCategory(ctx, fieldLabel);
  const candidates: Array<{ pattern: RegExp; label: string; group?: string; shellMaterial?: boolean; guard?: (text: string, idx: number, matchLen: number) => boolean }> = [
    // Composites / Helmets
    { pattern: /\b(?:100%\s*)?carbon\s*fib(?:er|re)\b/i, label: "Carbon Fiber", group: "carbon", shellMaterial: true },
    { pattern: /\btri[- ]?composite(?:\s*fiber\s*glass|\s*fibreglass|\s*fiberglass)?\b/i, label: "Tri-Composite Fiberglass", group: "fiberglass", shellMaterial: true },
    { pattern: /\bkevlar\b/i, label: "Kevlar Composite", shellMaterial: true },
    { pattern: /\bfib(?:er|re)\s*glass\b|\bfiberglass\b/i, label: "Fiberglass Composite", group: "fiberglass", shellMaterial: true },
    { pattern: /\blexan\b(?:\s*polycarbonate)?/i, label: "Lexan Polycarbonate", group: "poly", shellMaterial: true },
    { pattern: /\bhirp\b/i, label: "HIRP Polycarbonate", group: "poly", shellMaterial: true },
    { pattern: /\bpolycarbonate\b/i, label: "Polycarbonate", group: "poly", shellMaterial: true },
    { pattern: /\beirt\b|\bthermoplastic\b(?!\s*rubber\b)/i, label: "High-Impact Thermoplastic", shellMaterial: true },
    {
      pattern: /\bhigh[- ]?impact\s*abs\b|\binjected\s*abs\b|\babs\s+(?:plastic\s+)?shell\b|\babs\s+(?:thermoplastic|composite|polymer|outer\s+shell)\b|\babs\b/i,
      label: "High-Impact ABS",
      shellMaterial: true,
      guard: (text, idx, matchLen) => {
        const matched = text.slice(idx, idx + matchLen).toLowerCase();
        if (matched !== "abs") return true;
        const before = text.slice(Math.max(0, idx - 28), idx).toLowerCase();
        const after = text.slice(idx + matchLen, Math.min(text.length, idx + matchLen + 28)).toLowerCase();
        // Exclude motorcycle braking ABS and small ABS hardware/buckles/hooks/palm sliders
        if (/\b(?:dual[- ]?channel|single[- ]?channel|brake|braking|zx-?\d+\w*|rtr|z\d+|duke|dominar|pulsar|apache|\d{3})\s+$/.test(before)) {
          return false;
        }
        if (/^\s*(?:base|model|version|variant|brake|braking|equipped|plastic\s+hooks?|hooks?|buckles?|protectors?|palm|sliders?|buttons?)\b/.test(after)) {
          return false;
        }
        return isHelmetShellField;
      },
    },
    // Technical Fabrics / Luggage
    { pattern: /\b1680d\s*(?:ballistic\s*)?nylon\b/i, label: "1680D Ballistic Nylon", group: "1680d" },
    { pattern: /\b1680d\s*fabric\b/i, label: "1680D Heavy-Duty Fabric", group: "1680d" },
    { pattern: /\bballistic\s*nylon\b/i, label: "Ballistic Nylon", group: "1680d" },
    { pattern: /\b1000d\s*cordura\b/i, label: "1000D Cordura", group: "cordura" },
    { pattern: /\b600d\s*cordura\b/i, label: "600D Cordura", group: "cordura" },
    { pattern: /\b500d\s*cordura\b/i, label: "500D Cordura", group: "cordura" },
    { pattern: /\bcordura\b/i, label: "Cordura Textile", group: "cordura" },
    { pattern: /\b600d\s*polyester\b/i, label: "600D Polyester", group: "polyester" },
    { pattern: /\b500d\s*(?:high[- ]?tenacity\s*)?nylon\b/i, label: "500D Nylon", group: "nylon" },
    { pattern: /\bvinyl[- ]?coated(?:\s+waterproof)?\s+fabric\b/i, label: "Vinyl-Coated Waterproof Fabric", group: "vinyl" },
    { pattern: /\bpvc\s*tarpaulin\b/i, label: "PVC Tarpaulin", group: "tarpaulin" },
    { pattern: /\btarpaulin\b/i, label: "Tarpaulin", group: "tarpaulin" },
    { pattern: /\bripstop(?:\s+nylon)?\b/i, label: "Ripstop Nylon" },
    { pattern: /\bsuperfabric\b/i, label: "SuperFabric" },
    { pattern: /\b3d\s*air\s*mesh\b/i, label: "3D Air Mesh", group: "mesh" },
    { pattern: /\bnylon\s*mesh\b/i, label: "Nylon Mesh", group: "mesh" },
    { pattern: /\bperforated\s*mesh\b|\bair\s*mesh\b/i, label: "Breathable Air Mesh", group: "mesh" },
    {
      pattern: /\bmesh\b/i,
      label: "Breathable Mesh",
      group: "mesh",
      guard: (text, idx, matchLen) => {
        const before = text.slice(Math.max(0, idx - 32), idx).toLowerCase();
        const after = text.slice(idx + matchLen, Math.min(text.length, idx + matchLen + 24)).toLowerCase();
        if (/\b(?:braided|inner|internal|under[- ]?flap|outside|back|side|cardo|sena|intercom)\s+$/.test(before)) {
          return false;
        }
        if (/\bback\s*panel\s*[:\-]?\s*(?:3d\s+)?(?:micro\s+)?$/.test(before)) {
          return false;
        }
        if (/^\s*(?:pockets?|dividers?|sleeves?|intercom|network|back\s*panel|lining|liner|pouch|organi[sz]er|compartment|insert)s?\b/.test(after)) {
          return false;
        }
        return true;
      },
    },
    { pattern: /\bpolyester\b/i, label: "Polyester Textile", group: "polyester" },
    { pattern: /\bpolyamide(?:[- ]elastane)?\b/i, label: "Polyamide-Elastane Blend", group: "polyamide" },
    { pattern: /\b(?:elastane|spandex)\b/i, label: "Stretch Elastane / Spandex", group: "polyamide" },
    { pattern: /\bclarino\b/i, label: "Clarino Microfiber", group: "microfiber" },
    { pattern: /\b(?:microfiber|microfibre)\b(?!\s*(?:cloth|towel|wipe|bag|pouch|lining|liner)s?\b)/i, label: "Microfiber", group: "microfiber" },
    { pattern: /\bamara\b/i, label: "Amara Suede", group: "microfiber" },
    { pattern: /\bneoprene\b/i, label: "Neoprene" },
    // Leathers
    { pattern: /\bkangaroo\s*leather\b/i, label: "Kangaroo Leather", group: "leather" },
    { pattern: /\bgoatskin(?:\s*leather)?\b/i, label: "Goatskin Leather", group: "leather" },
    { pattern: /\bnubuck\s*leather\b/i, label: "Nubuck Leather", group: "leather" },
    { pattern: /\bfull[- ]?grain\s*(?:cowhide\s*)?leather\b/i, label: "Full-Grain Leather", group: "leather" },
    { pattern: /\bperforated\s*leather\b/i, label: "Perforated Leather", group: "leather" },
    { pattern: /\bcowhide\s*leather\b/i, label: "Cowhide Leather", group: "leather" },
    { pattern: /\bsuede\s*leather\b/i, label: "Suede Leather", group: "leather" },
    { pattern: /\b(?:premium(?:\s+grade)?|genuine)\s+leather\b/i, label: "Genuine Leather", group: "leather" },
    { pattern: /\b(?:synthetic|faux|pu)\s+leather\b/i, label: "Synthetic Leather", group: "leather" },
    // Hardware / Metals
    { pattern: /\bt304\s*stainless\s*steel\b/i, label: "T304 Stainless Steel", group: "steel" },
    { pattern: /\bstainless\s*steel\b/i, label: "Stainless Steel", group: "steel" },
    { pattern: /\b6061[- ]?t6(?:\s*billet)?\s*alumin(?:um|ium)\b/i, label: "6061-T6 Billet Aluminum", group: "alu" },
    { pattern: /\bcnc(?:\s*machined)?\s*alumin(?:um|ium)\b/i, label: "CNC Machined Aluminum", group: "alu" },
    { pattern: /\balumin(?:um|ium)\s*alloy\b|\balumin(?:um|ium)\b/i, label: "Aluminum Alloy", group: "alu" },
    { pattern: /\bpowder[- ]?coated(?:\s*mild)?\s*steel\b|\bmild\s*steel\b/i, label: "Powder-Coated Steel", group: "steel" },
  ];

  const found: string[] = [];
  const usedGroups = new Set<string>();

  for (const item of candidates) {
    if (isHelmetShellField && !item.shellMaterial) continue;
    const flags = item.pattern.flags.includes("g") ? item.pattern.flags : `${item.pattern.flags}g`;
    const re = new RegExp(item.pattern.source, flags);
    let match: RegExpExecArray | null;
    while ((match = re.exec(allText)) !== null) {
      if (hasNegationNear(allText, match.index, match[0].length)) continue;
      if (isInsideQuestionOrHypothetical(allText, match.index, match[0].length)) continue;
      if (item.guard && !item.guard(allText, match.index, match[0].length)) continue;
      if (item.group && usedGroups.has(item.group)) break;
      if (item.group) usedGroups.add(item.group);
      found.push(item.label);
      break;
    }
    if (found.length >= 2) break;
  }

  return found.join(" / ");
}

function extractClosureFromTexts(allText: string): string {
  const validMatch = (pattern: RegExp): boolean => {
    const m = allText.match(pattern);
    if (!m) return false;
    return (
      !hasNegationNear(allText, m.index || 0, m[0].length) &&
      !isInsideQuestionOrHypothetical(allText, m.index || 0, m[0].length)
    );
  };
  if (validMatch(/\bdouble\s*d[- ]?ring\b/i)) return "Double D-Ring";
  if (validMatch(/\bmicrometric\b/i)) return "Micrometric Quick-Release Buckle";
  if (validMatch(/\bboa\b(?=\s*(?:dial|lacing|fit|closure|system))/i)) return "BOA Quick Dial System";
  if (validMatch(/\bratchet\s*buckle/i)) return "Micro-Metric Ratchet Buckles";
  if (validMatch(/\broll[- ]?top(?:\s*(?:clos|seal|fold|system))?/i)) return "Roll-Top Closure";
  if (validMatch(/\bquick[- ]?release\s*(?:buckle|clasp|strap)/i)) return "Quick-Release Buckle";
  if (validMatch(/\bykk\b(?:\s*(?:heavy[- ]?duty|waterproof))?\s*zip/i)) return "YKK Zippers";
  if (validMatch(/\bvelcro\s*(?:closure|strap|straps|cuff|flap|fasten\w*|wrist|system)\b/i)) {
    return validMatch(/\bzip(?:per)?\b/i) ? "Zipper & Velcro" : "Velcro Closure";
  }
  return "";
}

function extractConceptFromTexts(
  concept: SpecConcept,
  texts: PreparedTexts,
  fieldLabel?: string,
  ctx?: ProductSpecExtractionContext | null
): string {
  const { allText } = texts;
  if (!allText) return "";

  switch (concept) {
    case "capacity":
      return extractCapacityFromTexts(texts);
    case "weight_in_ml":
      return extractVolumeInMlFromTexts(texts);
    case "certification":
      return extractCertificationFromTexts(allText, {
        isHelmetContext: isHelmetContext(ctx, fieldLabel),
      });
    case "waterproof":
      return extractWaterproofFromTexts(allText);
    case "material":
      return extractMaterialFromTexts(allText, fieldLabel, ctx);
    case "closure_type":
      return extractClosureFromTexts(allText);

    case "pinlock_ready": {
      const m = allText.match(/\bpin[- ]?lock(?:\s*(120|70|30))?(?:\s*(?:max\s*vision))?\b/i);
      if (m) {
        if (hasNegationNear(allText, m.index || 0, m[0].length)) return "Not Pinlock Ready";
        const after = allText.slice((m.index || 0) + m[0].length, (m.index || 0) + m[0].length + 28).toLowerCase();
        if (/\b(?:included|in\s*(?:the\s*)?box)\b/.test(after)) {
          return m[1] ? `Pinlock ${m[1]} Lens Included` : "Pinlock Lens Included";
        }
        return m[1] ? `Pinlock ${m[1]} Ready` : "Pinlock Anti-Fog Ready";
      }
      const af = allText.match(/\banti[- ]?fog\s*(?:visor|ready|insert|shield|treatment)\b/i);
      if (af && !hasNegationNear(allText, af.index || 0, af[0].length)) return "Anti-Fog Visor Ready";
      return "";
    }

    case "sun_visor": {
      if (/\bno\s+(?:internal\s+)?sun\s*visor\b|\bwithout\s+(?:internal\s+)?sun\s*visor\b/i.test(allText)) {
        return "No Sun Visor";
      }
      const m = allText.match(/\b(?:internal|drop[- ]?down|integrated|retractable)\s*(?:uv\s*400\s*)?sun\s*visor\b|\bdual\s*visor\b|\btwin\s*shield\b/i);
      if (m && !hasNegationNear(allText, m.index || 0, m[0].length)) {
        return "Internal Retractable Sun Visor";
      }
      return "";
    }

    case "bluetooth_ready": {
      const btVer = allText.match(/\bbluetooth\s*(?:v\s*)?(5\.[0-4]|4\.[0-2])\b/i);
      if (btVer) return `Bluetooth ${btVer[1]}`;
      const m = allText.match(/\b(?:speaker\s*pockets|intercom[- ]?ready|bluetooth[- ]?ready|bluetooth\s*prepared)\b/i);
      if (m && !hasNegationNear(allText, m.index || 0, m[0].length)) {
        return "Bluetooth / Intercom Ready";
      }
      return "";
    }

    case "intercom_range": {
      const m = allText.match(/\b(?:up\s*to\s*)?(\d+(?:\.\d+)?)\s*(km|m|meters?|metres?)\b(?=.{0,32}(?:range|intercom|mesh|riders))/i);
      if (m) return `Up to ${m[1]} ${m[2].toLowerCase()}`;
      return "";
    }

    case "battery_runtime": {
      const m = allText.match(/\b(?:up\s*to\s*)?(\d+)\s*(hours?|hrs?)\s*(?:talk\s*time|battery(?:\s*life)?)\b/i);
      if (m) return `Up to ${m[1]} Hours Talk Time`;
      return "";
    }

    case "rain_cover": {
      const rc = allText.match(/\brain\s*cover\b/i);
      if (rc) {
        if (hasNegationNear(allText, rc.index || 0, rc[0].length)) return "Not Included";
        if (/hi[- ]?vi[sz]|seam[- ]?sealed|100%\s*waterproof/i.test(allText)) {
          return "Included (Waterproof / Seam-Sealed)";
        }
        return "Included";
      }
      return "";
    }

    case "touchscreen_friendly": {
      const re = /\btouch\s*screen(?:\s*(?:friendly|compatible|enabling|layer|fingertips?))?\b/gi;
      let m: RegExpExecArray | null;
      let sawPositive = false;
      while ((m = re.exec(allText)) !== null) {
        if (hasNegationNear(allText, m.index, m[0].length)) {
          return "No";
        }
        sawPositive = true;
      }
      return sawPositive ? "Yes (Touchscreen Compatible)" : "";
    }

    case "glove_type": {
      if (/\bfull\s*gauntlet\b/i.test(allText)) return "Full Gauntlet";
      if (/\bsemi[- ]?gauntlet\b/i.test(allText)) return "Semi Gauntlet";
      if (/\bshort[- ]?cuff\b/i.test(allText)) return "Short Cuff";
      if (/\b(?:mx|motocross|off[- ]?road)\s*(?:gloves?)?\b/i.test(texts.primaryText)) return "Off-Road / MX";
      return "";
    }

    case "knuckle_protection": {
      if (/\bcarbon(?:\s*[-]?\s*fib(?:er|re))?(?:\s+\w+){0,2}\s+knuckle/i.test(allText)) {
        return "Carbon Fiber Knuckle Protectors";
      }
      if (/\b(?:moulded|molded|hard)?\s*tpu(?:\s+\w+){0,2}\s+knuckle|\bhard\s*knuckle\b|\bknuckle\b.{0,25}\btpu\b/i.test(allText)) {
        return "TPU Hard Molded Knuckles";
      }
      if (/\bknox\s*sps\b/i.test(allText)) return "Knox SPS Scaphoid Sliders & Knuckle Armor";
      if (/\btpr(?:\s+\w+){0,2}\s+knuckle|\b(?:viscoelastic|d3o)\b.{0,25}\bknuckle|\bknuckle\b.{0,25}\b(?:viscoelastic|d3o)\b/i.test(allText)) {
        return "TPR / Viscoelastic Knuckle Protection";
      }
      if (/\b(?:rigid|reinforced|moulded|molded)\s+(?:knuckle|knuckles)\b/i.test(allText)) {
        return "Molded Hard Knuckle Protection";
      }
      if (/\bknuckle\s+protect(?:ion|or|ors)\b/i.test(allText)) {
        return /\bpalm\b/i.test(allText) ? "Reinforced Knuckle & Palm Protection" : "Reinforced Knuckle Protection";
      }
      return "";
    }

    case "boot_type": {
      if (/\badventure\s*touring\b/i.test(allText)) return "Adventure Touring";
      if (/\b(?:off[- ]?road|motocross|enduro)\b/i.test(texts.primaryText)) return "Off-Road / Enduro";
      if (/\b(?:track|racing)\s*boots?\b/i.test(allText)) return "Sport / Track Racing";
      if (/\b(?:riding|motorcycle|bike)\s*sneakers?\b|\bshort\s*(?:biking|riding)\s*boots?\b/i.test(allText)) {
        return "Short Biking Boots / Riding Sneakers";
      }
      if (/\b(?:urban|short|city)\s*(?:riding\s*)?boots?\b/i.test(allText)) return "Urban / Short Cuff";
      return "";
    }

    case "ankle_protection": {
      if (/\bvisco[- ]?elastic\s*ankle\s*protectors?\b/i.test(allText)) {
        return /\btpu\b.{0,24}\b(?:toe|heel)\b/i.test(allText)
          ? "Visco-Elastic Ankle Protectors & TPU Toe/Heel"
          : "Visco-Elastic Ankle Protectors";
      }
      if (/\btpu\b.{0,24}\b(?:ankle|shin)\b|\b(?:ankle|shin)\b.{0,24}\btpu\b/i.test(allText)) {
        return "TPU Ankle & Shin Protection";
      }
      if (/\bankle\s*(?:cup|brace|disc|protectors?|support)\b/i.test(allText)) {
        return "Reinforced Ankle Support & Guards";
      }
      return "";
    }

    case "thermal_liner": {
      const m = allText.match(/\b(?:detachable|removable|standalone)?\s*(?:thermal|warm|winter)\s*(?:liner|vest|insulation)\b/i);
      if (m && !hasNegationNear(allText, m.index || 0, m[0].length)) {
        return "Detachable Thermal Liner Included";
      }
      return "";
    }

    case "ventilation": {
      if (/\b3d\s*air\s*mesh\b|\bhigh[- ]?flow\s*mesh\b/i.test(allText)) return "High-Flow 3D Air Mesh Panels";
      if (/\bzippered\s*(?:air\s*)?vents\b|\bair\s*vents\b/i.test(allText)) return "Multi-Point Zippered Air Vents";
      if (/\bperforated\b/i.test(allText) && /\bventilation\b/i.test(allText)) return "Perforated Airflow Panels";
      return "";
    }

    case "visor_wipe": {
      const vw = allText.match(/\bvisor\s*wiper?\b/i);
      if (vw) {
        return hasNegationNear(allText, vw.index || 0, vw[0].length) ? "No" : "Yes";
      }
      return "";
    }

    case "riding_style": {
      if (/\bsport\s*touring\b/i.test(allText)) return "Sport Touring";
      if (/\badventure\s*touring\b/i.test(allText)) return "Adventure Touring";
      if (/\b(?:track|race)\s*(?:fit|spec|suit|riding)\b/i.test(allText)) return "Racing / Track";
      if (/\b(?:off[- ]?road|motocross|enduro)\b/i.test(texts.primaryText)) return "Off-Road / Motocross";
      if (/\btouring\b/i.test(texts.primaryText) || /\blong\s*(?:highway|rides|touring)\b/i.test(allText)) return "Touring";
      if (/\b(?:street|urban|city|commute)\b/i.test(texts.primaryText)) return "Street Riding";
      return "";
    }

    case "external_pockets": {
      const m =
        allText.match(/\b(\d+)\s*(?:external|outer|front|cargo)\s*(?:waterproof\s*)?pockets?\b/i) ||
        allText.match(/\bexternal\s*pockets?\s*[:\-]?\s*(\d+)\b/i);
      if (m) return m[1];
      if (/\bexternal\s*pockets?\b/i.test(allText)) return "Multiple External Pockets";
      return "";
    }

    case "sole_grip": {
      if (/\bmulti[- ]?density\b.{0,20}\b(?:out)?soles?\b/i.test(allText)) return "Multi-Density Anti-Slip Sole";
      if (/\bracing\s*compound\s*rubber\s*(?:out)?soles?\b/i.test(allText)) return "Racing Compound Rubber Sole";
      if (/\banti[- ]?slip\b.{0,20}\btpr\b.{0,12}\b(?:out)?soles?\b/i.test(allText)) return "Anti-Slip TPR Outsole";
      if (/\banti[- ]?slip\b.{0,20}\b(?:out)?soles?\b|\brubber\s*(?:out)?soles?\b/i.test(allText)) return "Anti-Slip Rubber Compound";
      return "";
    }

    case "formulation": {
      if (/\bwhite\s*solid\s*lubricant|\bsynthetic\b.{0,30}\b(?:chain\s*lube|lubricant)\b/i.test(allText)) {
        return "Synthetic Anti-Fling Chain Formula";
      }
      if (/\bchain\s*cleaner\b/i.test(texts.primaryText)) return "Heavy-Duty Degreasing Chain Cleaner";
      return "";
    }

    case "application_type": {
      if (/\baerosol\s*spray\b/i.test(allText)) return "Aerosol Spray";
      if (/\btrigger\s*spray\b/i.test(allText)) return "Trigger Spray Bottle";
      return "";
    }

    case "magnetic_non_magnetic": {
      const m = allText.match(/\bmolle\s*loops?\b|\buniversal\s*straps?\b|\btail\s*straps?\b/i);
      if (m) return "Strap-On / MOLLE Loop Mounting";
      if (/\bneodymium\s*magnet/i.test(allText)) return "Magnetic (Neodymium Tank Magnets)";
      return "";
    }

    case "convertible_in_backpack": {
      const m = allText.match(/\bconverts?\s*(?:to|into)\s*(?:a\s*)?backpack\b|\bbackpack\s*straps\b/i);
      if (m && !hasNegationNear(allText, m.index || 0, m[0].length)) return "Yes - Converts to Backpack";
      return "";
    }

    case "bike_compatibility": {
      if (/\buniversal\s*fit(?:ment)?\b|\buniversal\b/i.test(texts.primaryText)) return "Universal Fit";
      if (/\bdirect\s*bolt[- ]?on\b/i.test(allText)) return "Direct Bolt-On";
      return "";
    }

    case "motorcycle_model": {
      const titleLine = texts.primaryText.split("\n")[0] || "";
      if (/\buniversal\b/i.test(titleLine) && !/\bfor\s+(?:royal enfield|ktm|bmw|himalayan|triumph|honda|yamaha|bajaj)\b/i.test(titleLine)) {
        return "Universal Motorcycle Fit";
      }
      const bikeBrandModelRe =
        /\b(?:meteor|classic|hunter|himalayan|interceptor|continental|scram|guerrilla|bullet|thunderbird|duke|adventure|rc\s*\d+|dominar|pulsar|avenger|platina|ct\s*\d+|discover|apache|ronin|rr\s*310|rtr|speed\s*400|scrambler|triumph|ktm|royal\s*enfield|yamaha|r15|mt[- ]?15|fz\w*|fazer|aerox|honda|cb\d*|cbr\s*\d*|hornet|unicorn|shine|sp\s*125|h'ness|highness|xpulse|karizma|xtreme|glamour|splendor|ninja|versys|v-strom|gixxer|gs\s*\d+|africa\s*twin|tenere|kawasaki|suzuki|bmw|bajaj|tvs|hero|jawa|yezdi|benelli|imperiale|tnt\s*\d*|leoncino|trk|ducati|harley|aprilia|husqvarna|vitpilen|svartpilen|mahindra|mojo)\b/i;
      const bikeForDelimited = titleLine.match(
        /\bfor\s+([A-Z0-9][A-Za-z0-9\s,&/+.-]{3,70}?)(?:\s*[-–|]\s*(?:\d{1,2}\s*T|\d{2,3}\s*L|chain|front|rear|kit|sprocket|brass|o[- ]?ring|x[- ]?ring|heavy\s*duty|noise[- ]?free)|\s*\()/i
      );
      if (bikeForDelimited && bikeBrandModelRe.test(bikeForDelimited[1])) {
        return bikeForDelimited[1].trim();
      }
      const bikeForMatch = titleLine.match(
        /\bfor\s+([A-Z0-9][A-Za-z0-9\s,&/+.-]{3,70}?)(?:\s+[A-Z0-9]+-[A-Z0-9]+)?$/
      );
      if (bikeForMatch && bikeBrandModelRe.test(bikeForMatch[1])) {
        return bikeForMatch[1].trim();
      }
      // Match titles that lead with the motorcycle model (e.g. "Benelli TNT300/302R Rolon X Ring Chain Sprocket Kit - HAXR-285")
      const leadingBikeMatch = titleLine.match(
        /^(?:rolon\s+)?([A-Z0-9][A-Za-z0-9\s,&/+().-]{2,60}?)\s+(?:rolon\b|high\s+performance\b|brass\b|x[- ]?ring\b|o[- ]?ring\b|chain\s*(?:\/|\s)?\s*sprocket\b|sprocket\s*kit\b)/i
      );
      if (leadingBikeMatch && bikeBrandModelRe.test(leadingBikeMatch[1])) {
        const cleaned = leadingBikeMatch[1].replace(/\s*[-–,]\s*$/, "").trim();
        if (cleaned && !isJunkSpecValue(cleaned)) return cleaned;
      }
      const descFitMatch = allText.match(
        /\b(?:compatible\s+with|designed\s+for|suitable\s+for|fits(?:\s+for)?)\s*[:\-]?\s*([A-Z0-9][A-Za-z0-9\s,&/+.()-]{2,80}?)(?=[.\n;]|$)/i
      );
      if (descFitMatch && bikeBrandModelRe.test(descFitMatch[1])) {
        const cleaned = descFitMatch[1]
          .replace(/^(?:the\s+engine\s+of\s+(?:the\s+)?|all\s+models\s+of\s+|all\s+|most\s+of\s+(?:the\s+)?)/i, "")
          .replace(/\s+/g, " ")
          .trim();
        if (
          cleaned &&
          !isJunkSpecValue(cleaned) &&
          !/\b(?:riders?|tall\s+wind\s*screen|adventure\s+motorcycles?)\b/i.test(cleaned)
        ) {
          return cleaned;
        }
      }
      return "";
    }

    case "front_sprocket_teeth": {
      const m =
        allText.match(/\bfront\s+(?:engine\s+)?sprocket\s*(?:\(\s*z\s*\)|teeth|size|tooth)?\s*[:\-–=]\s*(\d{1,2})\s*(?:T\b|teeth\b|tooth\b)?(?!\s*(?:psi|bar|mm|cm|kg|g|nm|hp|bhp|rpm|km)\b)/i) ||
        allText.match(/\bfront\s+(?:engine\s+)?sprocket(?:\s+teeth|\s+size|\s+tooth)?\s+(\d{1,2})\s*(?:T\b|teeth\b|tooth\b)/i) ||
        allText.match(/\b(\d{1,2})\s*(?:T|teeth)\s*(?:front|engine)\s*sprocket\b/i) ||
        allText.match(/\bsprocket\s*teeth\s*[:\-–=]?\s*front\s*[:\-–=]?\s*(\d{1,2})\s*(?:T\b|teeth\b)?/i) ||
        allText.match(/\b(\d{1,2})\s*T?\s*(?:front)\s*[/|,&]\s*\d{1,2}\s*T?\s*(?:rear)\b/i) ||
        allText.match(/\bfront\s*[:\-–=]\s*(\d{1,2})(?:\s*(?:T\b|teeth\b)|\s*[,/|])(?!\s*(?:psi|bar|mm|cm|kg|g|nm|hp|bhp|rpm|km)\b)/i) ||
        allText.match(/\bfront\s+sprocket\b[^.\n]{0,35}?[-–]\s*(\d{1,2})\s*(?:teeth\b|T\b)/i);
      if (m) {
        const num = Number(m[1]);
        if (num >= FRONT_SPROCKET_MIN_TEETH && num <= FRONT_SPROCKET_MAX_TEETH) return `${num}T`;
      }
      return "";
    }

    case "rear_sprocket_teeth": {
      const m =
        allText.match(/\brear\s+(?:wheel\s+)?sprocket\s*(?:\(\s*z\s*\)|teeth|size|tooth)?\s*[:\-–=]\s*(\d{2})\s*(?:T\b|teeth\b|tooth\b)?(?!\s*(?:psi|bar|mm|cm|kg|g|nm|hp|bhp|rpm|km)\b)/i) ||
        allText.match(/\brear\s+(?:wheel\s+)?sprocket(?:\s+teeth|\s+size|\s+tooth)?\s+(\d{2})\s*(?:T\b|teeth\b|tooth\b)/i) ||
        allText.match(/\b(\d{2})\s*(?:T|teeth)\s*(?:rear|wheel)\s*sprocket\b/i) ||
        allText.match(/\bsprocket\s*teeth\s*[:\-–=]?[^.\n]{0,30}?\brear\s*[:\-–=\s]\s*(\d{2})\s*(?:T\b|teeth\b)?/i) ||
        allText.match(/\b\d{1,2}\s*T?\s*(?:front)\s*[/|,&]\s*(\d{2})\s*T?\s*(?:rear)\b/i) ||
        allText.match(/\brear\s*[:\-–=\s]\s*(\d{2})\s*(?:T\b|teeth\b)/i) ||
        allText.match(/\brear\s*[:\-–=]\s*(\d{2})\b(?!\s*(?:psi|bar|mm|cm|kg|g|nm|hp|bhp|rpm|km)\b)/i) ||
        allText.match(/\brear\s+sprocket\b[^.\n]{0,35}?[-–]\s*(\d{2})\s*(?:teeth\b|T\b)/i);
      if (m) {
        const num = Number(m[1]);
        if (num >= REAR_SPROCKET_MIN_TEETH && num <= REAR_SPROCKET_MAX_TEETH) return `${num}T`;
      }
      return "";
    }

    case "chain_links": {
      const m =
        allText.match(/\b(?:no\.?\s*of|number\s+of|total)\s+(?:chain\s+)?links?\s*[:\-–=]\s*(\d{2,3})(\s*\+\s*\d{1,2})?\b/i) ||
        allText.match(/\bchain\s*(?:links?|length|size)\s*[:\-–=]\s*(?:(?:420|428|520|525|530|532)[A-Z]{0,3}\s*[-–/xX]\s*)?(\d{2,3})(\s*\+\s*\d{1,2})?\b/i) ||
        allText.match(/\bchain\s*(?:links?|length|size)?\s*[:\-–=]?\s*(?:(?:420|428|520|525|530|532)[A-Z]{0,3}\s*[-–/xX]\s*)?(\d{2,3})(\s*\+\s*\d{1,2})?\s*(?:L\b|links?\b)/i) ||
        allText.match(/\b(\d{2,3})(\s*\+\s*\d{1,2})?\s*(?:links?|L)\s*(?:chain|o[- ]?ring|x[- ]?ring|drive\s*chain|brass\s*chain)\b/i) ||
        allText.match(/\b(?:420|428|520|525|530|532)[A-Z]{0,3}\s*[-–/xX]\s*(\d{2,3})(\s*\+\s*\d{1,2})?\s*L?\b/i) ||
        allText.match(/\b(\d{2,3})(\s*\+\s*\d{1,2})?\s*links?\b/i);
      if (m) {
        const num = Number(m[1]);
        if (num >= 60 && num <= 160) {
          const suffix = m[2] ? m[2].replace(/\s+/g, "") : "";
          return `${num}${suffix} Links`;
        }
      }
      return "";
    }

    case "placement": {
      if (/\bradiator\s*guard\b/i.test(texts.primaryText)) return "Radiator";
      if (/\b(?:exhaust|slip[- ]?on|db\s*killer)\b/i.test(texts.primaryText)) return "Exhaust / Silencer";
      if (/\bcrash\s*guard\b|\bframe\s*slider\b/i.test(texts.primaryText)) return "Engine / Frame";
      if (/\bhandlebar\s*riser|\bhandlebar\b/i.test(texts.primaryText)) return "Handlebar";
      return "";
    }

    case "exhaust_type": {
      if (/\bfull\s*system\b/i.test(allText)) return "Full System Exhaust";
      if (/\bslip[- ]?on\b/i.test(allText)) return "Slip-On Exhaust";
      if (/\blink\s*pipe\b/i.test(allText)) return "Link Pipe";
      return "";
    }

    case "db_killer": {
      const m = allText.match(/\b(?:removable|detachable)?\s*db[- ]?killer\b/i);
      if (m && !hasNegationNear(allText, m.index || 0, m[0].length)) {
        return /removable|detachable/i.test(m[0]) ? "Removable dB Killer Included" : "dB Killer Included";
      }
      return "";
    }

    case "lumens": {
      const m = allText.match(/\b(\d{3,5}(?:\s*-\s*\d{3,5})?)\s*(?:lumens?|lm)\b/i);
      return m ? `${m[1].replace(/\s+/g, "")} Lumens` : "";
    }

    case "wattage": {
      const m = allText.match(/\b(\d+(?:\.\d+)?)\s*(?:w|watts?)\b(?=.{0,25}(?:light|led|bulb|power|draw|watt|auxiliary|fog|lamp))/i);
      return m ? `${m[1]} W` : "";
    }

    case "voltage": {
      const m = allText.match(/\b(\d{1,2}(?:\s*-\s*\d{1,2})?\s*v(?:dc)?)\b/i);
      return m ? m[1].toUpperCase().replace(/\s+/g, "") : "";
    }

    case "color_temperature": {
      const m = allText.match(/\b(\d{4}\s*k(?:\s*(?:-|to|–)\s*\d{4}\s*k)?)\b/i);
      if (!m) return "";
      const kelvin = parseInt(m[1], 10);
      if (!Number.isFinite(kelvin) || kelvin < 2700 || kelvin > 10000) return "";
      return m[1].toUpperCase().replace(/\s+/g, "");
    }

    case "pad_compound": {
      const matchPad = (re: RegExp) => {
        const m = allText.match(re);
        return Boolean(
          m &&
            !hasNegationNear(allText, m.index || 0, m[0].length) &&
            !isInsideQuestionOrHypothetical(allText, m.index || 0, m[0].length)
        );
      };
      if (matchPad(/\bsintered\b/i)) return "Sintered Metal";
      if (matchPad(/\bceramic\b/i)) return "Ceramic";
      if (matchPad(/\bsemi[- ]?metallic\b/i)) return "Semi-Metallic";
      if (matchPad(/\borganic\b(?!\s+(?:cotton|material|fabric|cleaner|soap))/i)) return "Organic";
      return "";
    }

    case "weight": {
      return parseNumericWeightFromText(allText);
    }

    case "warranty":
      return extractWarrantyFromTexts(allText);

    default:
      return "";
  }
}

function extractWarrantyFromTexts(allText: string): string {
  const noWarrantyMatch = allText.match(/\b(?:no|without)\s+warranty\b/i);
  if (noWarrantyMatch) {
    const after = allText.slice((noWarrantyMatch.index || 0) + noWarrantyMatch[0].length, (noWarrantyMatch.index || 0) + noWarrantyMatch[0].length + 40).toLowerCase();
    const isNarrowExclusion = /^\s+(?:on|for|against)\s+(?:wear|tear|crash|accidental|impact|visor|accessories|consumables|water|cosmetic|misuse|physical)/.test(after);
    if (!isNarrowExclusion && !isInsideQuestionOrHypothetical(allText, noWarrantyMatch.index || 0, noWarrantyMatch[0].length)) {
      return "No Warranty";
    }
  }
  const m =
    allText.match(
      /\b(\d+(?:\s*(?:-|to|–)\s*\d+)?)\s*[\s-]+(years?|months?)[\s-]+(?:manufacturer\s*|official\s*|brand\s*|replacement\s*)?warranty\b|\blifetime\s*warranty\b/i
    ) ||
    allText.match(
      /\bwarranty(?:\s+(?:period|of|for))?\s*[:\-]?\s*(\d+(?:\s*(?:-|to|–)\s*\d+)?)\s*[\s-]+(years?|months?)\b/i
    ) ||
    allText.match(
      /^\s*(\d+(?:\s*(?:-|to|–)\s*\d+)?)\s*[\s-]+(years?|months?)\b/i
    );
  if (m && !hasNegationNear(allText, m.index || 0, m[0].length)) {
    if (/lifetime/i.test(m[0])) return "Lifetime Warranty";
    const cleanNum = m[1].replace(/\s*(?:-|to|–)\s*/gi, "-").trim();
    const isRange = cleanNum.includes("-");
    const unitLabel = m[2].toLowerCase().startsWith("year")
      ? !isRange && Number(cleanNum) === 1
        ? "Year"
        : "Years"
      : !isRange && Number(cleanNum) === 1
        ? "Month"
        : "Months";
    return `${cleanNum} ${unitLabel} Manufacturer Warranty`;
  }
  return "";
}

function escapeRegexLiteral(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchPresetChipsInTexts(field: SpecFieldDefinition, texts: PreparedTexts): string {
  const presets = Array.isArray(field.presets) ? field.presets : [];
  if (presets.length === 0 || !texts.allText) return "";

  const text = texts.allText;
  const matched: string[] = [];
  const seen = new Set<string>();

  for (const rawPreset of presets) {
    const preset = String(rawPreset || "").trim();
    if (!preset || isJunkSpecValue(preset)) continue;
    if (preset.length < 3) continue;

    // Build candidate literal phrases: full preset, text before "(...)", and slash-separated parts >= 3 chars
    const candidates: string[] = [preset];
    const baseWithoutParen = preset.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
    if (baseWithoutParen.length >= 3 && baseWithoutParen.toLowerCase() !== preset.toLowerCase()) {
      candidates.push(baseWithoutParen);
    }
    if (baseWithoutParen.includes("/")) {
      for (const part of baseWithoutParen.split("/")) {
        const cleanPart = part.trim();
        if (cleanPart.length >= 3) candidates.push(cleanPart);
      }
    }

    let isHit = false;
    for (const candidate of candidates) {
      // Avoid matching generic yes/no/standard tokens or bare "no warranty" exclusions
      if (/^(?:yes|no|none|other|standard|default)$/i.test(candidate)) continue;
      if (/^no\s+warranty$/i.test(candidate)) {
        const nw = text.match(/\bno\s+warranty\b/i);
        if (nw) {
          const after = text.slice((nw.index || 0) + nw[0].length, (nw.index || 0) + nw[0].length + 40).toLowerCase();
          if (
            !/^\s+(?:on|for|against)\s+(?:wear|tear|crash|accidental|impact|visor|accessories|consumables|water|cosmetic|misuse|physical)/.test(after) &&
            !isInsideQuestionOrHypothetical(text, nw.index || 0, nw[0].length)
          ) {
            isHit = true;
            break;
          }
        }
        continue;
      }

      const pattern = new RegExp(`\\b${escapeRegexLiteral(candidate)}\\b`, "gi");
      let m: RegExpExecArray | null;
      while ((m = pattern.exec(text)) !== null) {
        if (candidate.toUpperCase() === "DOT") {
          const afterDot = text.slice(m.index + m[0].length, m.index + m[0].length + 14);
          if (m[0] !== "DOT" || /^\s*(?:matrix|pattern|print|grid)\b/i.test(afterDot)) continue;
        }
        if (candidate.toUpperCase() === "ISI") {
          const around = text.slice(Math.max(0, m.index - 2), m.index + m[0].length + 6);
          if (/\bisi\s*[-–]\s*iso\b/i.test(around)) continue;
        }
        if (candidate.toUpperCase() === "SNELL" && !/\bsnell\s*(?:m\d{4}|certified|approved|homologat\w*|standard)\b/i.test(text.slice(m.index, m.index + 24))) {
          continue;
        }
        if (hasNegationNear(text, m.index, m[0].length)) continue;
        if (isInsideQuestionOrHypothetical(text, m.index, m[0].length)) continue;
        isHit = true;
        break;
      }
      if (isHit) break;
    }

    if (isHit) {
      const key = preset.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        matched.push(preset);
      }
    }
  }

  if (matched.length === 0) return "";
  if (field.multiSelect) return matched.join(" & ");
  return matched.sort((a, b) => b.length - a.length)[0];
}

function buildAttributeLookup(
  attributes?: Record<string, string> | Map<string, string> | null
): { exact: Map<string, string>; normalized: Map<string, string> } {
  const exact = new Map<string, string>();
  const normalized = new Map<string, string>();
  if (!attributes) return { exact, normalized };

  const entries: Array<[string, unknown]> =
    attributes instanceof Map ? Array.from(attributes.entries()) : Object.entries(attributes);

  for (const [rawKey, rawVal] of entries) {
    const keyTrimmed = String(rawKey || "").trim();
    if (!keyTrimmed || /["'|,<>{}()[\]]/.test(keyTrimmed)) continue;

    const cleanRaw = typeof rawVal === "string" ? rawVal.trim() : String(rawVal ?? "").trim();
    const cleanVal = cleanMagentoAttributeString(cleanRaw);
    if (isJunkSpecValue(cleanVal)) continue;

    const lowerKey = keyTrimmed.toLowerCase();
    const normKey = normalizeLookupKey(keyTrimmed);
    if (!exact.has(lowerKey)) exact.set(lowerKey, cleanVal);
    if (normKey && !normalized.has(normKey)) normalized.set(normKey, cleanVal);
  }

  return { exact, normalized };
}

const MAX_FALLBACK_TABLE_SPECS = 8;

const FALLBACK_SKIP_KV_KEYS = new Set([
  "brand",
  "model",
  "category_compatibility",
  "compatibility_category",
]);

/**
 * Generates ordered PDP technical specifications strictly from a Category Specifications & Attributes Template.
 *
 * - Default (`extractionMode: "strict"`): Customer-facing PDP mode. Uses ONLY explicit
 *   `customSpecs`, `product.attributes`, structured Product schema fields, and exact-key
 *   2-column HTML specification tables with strict value validation. Zero prose scraping.
 * - Admin suggestion mode (`extractionMode: "suggest"`): Used by Admin ProductSpecsTab chips
 *   to suggest values from name, shortDescription, description bullets, and KV lines for human review.
 */
export function buildSpecificationsFromTemplate(
  templateFields: SpecFieldDefinition[] | undefined | null,
  attributes?: Record<string, string> | Map<string, string> | null,
  productContext?: ProductSpecExtractionContext | null
): ProductSpecificationItem[] {
  const extractionMode: SpecExtractionMode = productContext?.extractionMode === "suggest" ? "suggest" : "strict";
  const isStrictMode = extractionMode === "strict";
  const customSpecsList = Array.isArray(productContext?.customSpecs) ? productContext.customSpecs : [];
  const hasTemplate = Array.isArray(templateFields) && templateFields.length > 0;

  const { exact: exactAttrLookup, normalized: normalizedAttrLookup } = buildAttributeLookup(attributes);
  const templateKeys = new Set(
    (hasTemplate ? templateFields : []).map((f) => normalizeLookupKey(f.key || "")).filter(Boolean)
  );
  const preparedTexts = !isStrictMode && productContext ? prepareTexts(productContext) : null;
  const structuredKVs = extractStructuredKeyValues(productContext, hasTemplate ? templateFields : null, {
    tablesOnly: isStrictMode,
  });

  if (!hasTemplate && customSpecsList.length === 0 && structuredKVs.length === 0) {
    return [];
  }

  const seenLabels = new Set<string>();
  const seenKeys = new Set<string>();
  const seenConcepts = new Set<SpecConcept>();
  const result: ProductSpecificationItem[] = [];

  // Priority 0: Explicit admin/CSV custom specifications always render first and win over duplicates
  for (const custom of customSpecsList) {
    const label = typeof custom?.label === "string" ? custom.label.trim() : "";
    const value = typeof custom?.value === "string" ? custom.value.trim() : "";
    if (!label || !value || isJunkSpecValue(value)) continue;

    const normKey = normalizeLookupKey(label) || label.toLowerCase();
    const lowerLabel = label.toLowerCase();
    const concept = inferSpecConcept(normKey, label);

    if (seenKeys.has(normKey) || seenLabels.has(lowerLabel) || (concept && seenConcepts.has(concept))) {
      continue;
    }

    seenKeys.add(normKey);
    seenLabels.add(lowerLabel);
    if (concept) seenConcepts.add(concept);

    result.push({
      key: normKey,
      label,
      value,
      isHighlight: isHighlightSpec(normKey, value),
    });
  }

  if (!hasTemplate) {
    let fallbackAdded = 0;
    for (const kv of structuredKVs) {
      if (fallbackAdded >= MAX_FALLBACK_TABLE_SPECS) break;
      if (FALLBACK_SKIP_KV_KEYS.has(kv.normKey)) continue;
      if (seenKeys.has(kv.normKey) || seenLabels.has(kv.rawKey.toLowerCase())) continue;
      if (kv.concept && seenConcepts.has(kv.concept)) continue;

      const value = normalizeMatchedKvValue(kv, kv.rawKey, kv.concept, productContext);
      if (!value || isJunkSpecValue(value)) continue;

      seenKeys.add(kv.normKey);
      seenLabels.add(kv.rawKey.toLowerCase());
      if (kv.concept) seenConcepts.add(kv.concept);

      result.push({
        key: kv.normKey,
        label: kv.rawKey,
        value,
        isHighlight: isHighlightSpec(kv.normKey, value),
      });
      fallbackAdded++;
    }
    return result;
  }

  for (const field of templateFields!) {
    const rawKey = (field.key || "").trim();
    const label = (field.label || "").trim();
    if (!rawKey || !label) continue;

    const lowerKey = rawKey.toLowerCase();
    const normKey = normalizeLookupKey(rawKey);
    const concept = inferSpecConcept(rawKey, label);
    if (
      !normKey ||
      seenKeys.has(normKey) ||
      seenLabels.has(label.toLowerCase()) ||
      (concept && seenConcepts.has(concept))
    ) {
      continue;
    }

    // Tier 1: Explicit product.attributes lookup (exact key -> normalized key -> normalized label -> concept synonyms)
    const normLabelKey = normalizeLookupKey(label);
    let resolvedValue =
      exactAttrLookup.get(lowerKey) ??
      normalizedAttrLookup.get(normKey) ??
      (normLabelKey && !templateKeys.has(normLabelKey)
        ? normalizedAttrLookup.get(normLabelKey)
        : undefined) ??
      "";

    if (!resolvedValue && concept) {
      const synonyms = ATTRIBUTES_BY_CONCEPT[concept] || [];
      for (const syn of synonyms) {
        if (templateKeys.has(syn)) continue;
        const candidate = exactAttrLookup.get(syn) ?? normalizedAttrLookup.get(syn);
        if (candidate) {
          resolvedValue = concept === "gender" ? formatGenderValue(candidate) : candidate;
          break;
        }
      }
    }

    const preferExtractedWeight =
      concept === "weight" &&
      Array.isArray(field.presets) &&
      field.presets.some((p) => /\bgrams?\b/i.test(p));

    const kvOptions = { strictMatch: isStrictMode, ctx: productContext };

    if (preferExtractedWeight) {
      // For categories whose Weight presets are in grams (e.g. Helmets), prefer explicit
      // spec-table weight (and description weight in suggest mode only) before shipping weight.
      if (!resolvedValue && structuredKVs.length > 0) {
        resolvedValue = resolveFromStructuredKeyValues(structuredKVs, field, concept, kvOptions);
      }
      if (!resolvedValue && !isStrictMode && preparedTexts && concept) {
        resolvedValue = extractConceptFromTexts(concept, preparedTexts, label, productContext);
      }
      if (!resolvedValue && productContext && concept) {
        resolvedValue = resolveStructuredField(concept, productContext);
      }
    } else {
      // Tier 2: Explicit structured Product schema fields
      if (!resolvedValue && productContext && concept) {
        resolvedValue = resolveStructuredField(concept, productContext);
      }

      // Tier 2.5: Clean 2-column HTML spec tables (strict mode) or tables + bold/plain KV lines (suggest mode)
      if (!resolvedValue && structuredKVs.length > 0) {
        resolvedValue = resolveFromStructuredKeyValues(structuredKVs, field, concept, kvOptions);
      }

      // Tier 3: Description/name prose extraction & preset-chip matching — ONLY enabled for Admin suggestion chips
      if (!resolvedValue && !isStrictMode && preparedTexts) {
        if (concept) {
          resolvedValue = extractConceptFromTexts(concept, preparedTexts, label, productContext);
        }
        if (!resolvedValue && Array.isArray(field.presets) && field.presets.length > 0) {
          resolvedValue = matchPresetChipsInTexts(field, preparedTexts);
        }
      }
    }

    if (!resolvedValue || isJunkSpecValue(resolvedValue)) continue;

    seenKeys.add(normKey);
    seenLabels.add(label.toLowerCase());
    if (concept) seenConcepts.add(concept);
    result.push({
      key: rawKey,
      label,
      value: resolvedValue.trim(),
      isHighlight: isHighlightSpec(rawKey, resolvedValue),
    });
  }

  return result;
}
