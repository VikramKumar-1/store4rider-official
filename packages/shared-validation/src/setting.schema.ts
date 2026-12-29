import { z } from "zod";

export const packagePresetSchema = z.object({
  name: z.string().min(1),
  length: z.number().min(1),
  breadth: z.number().min(1),
  height: z.number().min(1),
});

export const footerLinkSchema = z.object({
  label: z.string().min(1, "Label is required"),
  url: z.string().min(1, "URL is required"),
  openInNewTab: z.boolean().optional(),
});

export const footerConfigSchema = z.object({
  aboutText: z.string().max(1000).optional().or(z.literal("")),
  showContact: z.boolean().optional(),
  contactPhone: z.string().max(50).optional().or(z.literal("")),
  contactEmail: z.string().max(100).optional().or(z.literal("")),
  contactAddress: z.string().max(300).optional().or(z.literal("")),
  showSocialLinks: z.boolean().optional(),
  column1Title: z.string().max(100).optional().or(z.literal("")),
  column1Links: z.array(footerLinkSchema).optional(),
  column2Title: z.string().max(100).optional().or(z.literal("")),
  column2Links: z.array(footerLinkSchema).optional(),
  column3Title: z.string().max(100).optional().or(z.literal("")),
  column3Links: z.array(footerLinkSchema).optional(),
  column4Title: z.string().max(100).optional().or(z.literal("")),
  column4Links: z.array(footerLinkSchema).optional(),
  newsletterTitle: z.string().max(100).optional().or(z.literal("")),
  newsletterSubtitle: z.string().max(300).optional().or(z.literal("")),
  newsletterPlaceholder: z.string().max(100).optional().or(z.literal("")),
  copyrightText: z.string().max(300).optional().or(z.literal("")),
  bottomLinks: z.array(footerLinkSchema).optional(),
});

const safeInternalNavPathSchema = z
  .string()
  .trim()
  .min(1, "URL path is required")
  .max(300, "URL path is too long")
  .refine(
    (val) =>
      val.startsWith("/") &&
      !val.startsWith("//") &&
      !/\s/.test(val) &&
      !/[\u0000-\u001f\u007f]/.test(val),
    "URL must be a valid internal path starting with /"
  );

const optionalSafeInternalNavPathSchema = safeInternalNavPathSchema
  .optional()
  .or(z.literal(""));

const safeBadgeColorSchema = z
  .string()
  .trim()
  .max(60)
  .refine(
    (val) => val === "" || /^bg-[a-z0-9-]+(?:\/\d+)?$/.test(val),
    "Invalid badge color class"
  )
  .optional();

const navbarSubItemBaseSchema = z.object({
  label: z.string().trim().min(1, "Submenu label is required").max(100, "Label is too long"),
  href: safeInternalNavPathSchema,
  isVisible: z.boolean().optional(),
  sortOrder: z.number().finite().min(-1000).max(10000).optional(),
  badge: z.string().trim().max(30, "Badge text is too long").optional().or(z.literal("")),
  badgeColor: safeBadgeColorSchema,
  categorySlug: z.string().trim().max(150).optional().or(z.literal("")),
});

export const navbarNestedGroupConfigSchema = z.object({
  group: z.string().trim().max(100, "Nested group title is too long"),
  groupHref: optionalSafeInternalNavPathSchema,
  isVisible: z.boolean().optional(),
  sortOrder: z.number().finite().min(-1000).max(10000).optional(),
  items: z.array(navbarSubItemBaseSchema).max(40, "Maximum 40 links per nested group"),
});

export const navbarSubItemConfigSchema = navbarSubItemBaseSchema.extend({
  subGroups: z.array(navbarNestedGroupConfigSchema).max(4, "Maximum 4 nested groups per link").optional(),
});

export const navbarGroupConfigSchema = z.object({
  group: z.string().trim().max(100, "Group title is too long"),
  groupHref: optionalSafeInternalNavPathSchema,
  isVisible: z.boolean().optional(),
  sortOrder: z.number().finite().min(-1000).max(10000).optional(),
  items: z.array(navbarSubItemConfigSchema).max(60, "Maximum 60 links per group"),
  subGroups: z.array(navbarNestedGroupConfigSchema).max(4, "Maximum 4 nested groups per column").optional(),
});

export const navbarSlotConfigSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1, "Slot ID is required")
      .max(100, "Slot ID is too long")
      .regex(/^[a-z0-9-]+$/i, "Slot ID may only contain letters, numbers, and hyphens"),
    isVisible: z.boolean().optional(),
    sortOrder: z.number().finite().min(-1000).max(10000).optional(),
    isCustom: z.boolean().optional(),
    label: z.string().trim().max(60, "Label is too long").optional().or(z.literal("")),
    href: optionalSafeInternalNavPathSchema,
    categorySlug: z.string().trim().max(150).optional().or(z.literal("")),
    categoryId: z.string().trim().max(100).optional().or(z.literal("")),
    hasDropdown: z.boolean().optional(),
    megaMenuGroups: z.array(navbarGroupConfigSchema).max(8, "Maximum 8 submenu groups").optional(),
  })
  .superRefine((slot, ctx) => {
    if (slot.isCustom) {
      if (!slot.label || slot.label.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["label"],
          message: "Custom navbar slot requires a label",
        });
      }
      if (!slot.href || slot.href.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["href"],
          message: "Custom navbar slot requires an internal URL starting with /",
        });
      }
    }
  });

export const navbarConfigSchema = z
  .object({
    items: z.array(navbarSlotConfigSchema).max(30, "Maximum 30 navbar slots allowed"),
  })
  .superRefine((cfg, ctx) => {
    const seen = new Set<string>();
    cfg.items.forEach((slot, idx) => {
      const key = slot.id.trim().toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["items", idx, "id"],
          message: `Duplicate navbar slot ID "${slot.id}"`,
        });
      }
      seen.add(key);
    });
  });

export const policyPageSchema = z.object({
  slug: z.string().min(1, "Slug is required"),
  title: z.string().min(1, "Title is required"),
  subtitle: z.string().optional().or(z.literal("")),
  badge: z.string().optional().or(z.literal("")),
  lastUpdated: z.string().optional().or(z.literal("")),
  summaryAlertTitle: z.string().optional().or(z.literal("")),
  summaryAlertText: z.string().optional().or(z.literal("")),
  summaryAlertType: z.enum(["info", "warning", "success", "brand"]).optional(),
  contentHtml: z.string(),
  paymentDetails: z.record(z.string(), z.any()).optional(),
  isActive: z.boolean().optional(),
});

export const updateSettingSchema = z.object({
  taxRate: z.number().min(0).max(100).optional(),
  freeShippingThreshold: z.number().min(0).optional(),
  shippingCost: z.number().min(0).optional(),
  enabledGateways: z.array(z.string()).optional(),
  codPartialPaymentEnabled: z.boolean().optional(),
  codPartialPaymentType: z.enum(["percentage", "fixed"]).optional(),
  codPartialPaymentValue: z.number().min(0).optional(),
  codHandlingFeeEnabled: z.boolean().optional(),
  codHandlingFeeThreshold: z.number().min(0).optional(),
  codHandlingFeeTier1Amount: z.number().min(0).optional(),
  codHandlingFeeTier2Amount: z.number().min(0).optional(),
  storeOriginPincode: z.string().optional(),
  storeOriginCity: z.string().optional(),
  storeOriginState: z.string().optional(),
  storeOriginAddress: z.string().optional(),
  storeOriginPhone: z.string().optional(),
  packagePresets: z.array(packagePresetSchema).optional(),
  gstin: z.string().optional(),
  legalBusinessName: z.string().optional(),
  pan: z.string().optional(),
  gstPricingMode: z.enum(["inclusive", "exclusive"]).optional(),
  allowB2bGstin: z.boolean().optional(),
  supportPhone: z.string().optional(),
  supportEmail: z.string().optional(),
  whatsappNumber: z.string().optional(),
  whatsappChatEnabled: z.boolean().optional(),
  whatsappDefaultMessage: z.string().max(500).optional().or(z.literal("")),
  facebookUrl: z.string().optional(),
  instagramUrl: z.string().optional(),
  youtubeUrl: z.string().optional(),
  twitterUrl: z.string().optional(),
  returnWindowDays: z.number().min(0).max(365).optional(),
  exchangeShippingFee: z.number().min(0).max(10000).optional(),
  popularSearches: z.array(z.string()).optional(),
  snapmintMinOrderValue: z.number().min(0).optional(),
  brandsMetaTitle: z.string().max(200).optional().or(z.literal("")),
  brandsMetaDescription: z.string().max(500).optional().or(z.literal("")),
  brandsMetaKeywords: z.string().max(500).optional().or(z.literal("")),
  brandsHeroTitle: z.string().max(300).optional().or(z.literal("")),
  brandsHeroDescription: z.string().max(2500).optional().or(z.literal("")),
  guidesMetaTitle: z.string().max(200).optional().or(z.literal("")),
  guidesMetaDescription: z.string().max(500).optional().or(z.literal("")),
  guidesMetaKeywords: z.string().max(500).optional().or(z.literal("")),
  guidesHeroTitle: z.string().max(200).optional().or(z.literal("")),
  guidesHeroDescription: z.string().max(1000).optional().or(z.literal("")),
  footerConfig: footerConfigSchema.optional(),
  navbarConfig: navbarConfigSchema.optional(),
  policyPages: z.array(policyPageSchema).optional(),
  googleRating: z.number().min(1).max(5).optional(),
  googleReviewCount: z.union([z.string(), z.number()]).optional(),
  googleLastSyncedAt: z.union([z.date(), z.string()]).optional(),
  upiMerchantVpa: z.string().optional().or(z.literal("")),
  upiMerchantName: z.string().optional().or(z.literal("")),
  upiMcc: z.string().optional().or(z.literal("")),
  googlePayMerchantId: z.string().optional().or(z.literal("")),
  googlePayEnvironment: z.enum(["TEST", "PRODUCTION"]).optional(),
  autoBestsellerEnabled: z.boolean().optional(),
  autoBestsellerMinOrders: z.number().int().min(1).max(10000).optional(),
  autoBestsellerTopN: z.number().int().min(1).max(20).optional(),
  gaMeasurementId: z.string().trim().max(64).optional().or(z.literal("")),
  gtmId: z.string().trim().max(64).optional().or(z.literal("")),
  fbPixelId: z.string().trim().max(64).optional().or(z.literal("")),
  googleSiteVerification: z.string().trim().max(128).optional().or(z.literal("")),
});

export type UpdateSettingInput = z.infer<typeof updateSettingSchema>;
