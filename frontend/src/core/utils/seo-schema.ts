/**
 * Enterprise SEO Schema.org Utilities
 * Standardized, Google Rich Results compliant JSON-LD generator for Store4Riders.
 * Adheres to Google Search Central & Schema.org specifications (2024-2026).
 */

import {
  resolveActiveSpecialPrice,
  normalizeLegacyMediaUrl,
  prioritizeMetaSupportedImages,
} from "@store4riders/shared-utils";

export interface SchemaBreadcrumbItem {
  name: string;
  url: string;
}

export interface SchemaFaqItem {
  question: string;
  answer: string;
}

export interface SchemaShippingOption {
  freeShippingThreshold?: number;
  shippingCost?: number;
  currency?: string;
  returnWindowDays?: number;
  handlingDaysMin?: number;
  handlingDaysMax?: number;
  transitDaysMin?: number;
  transitDaysMax?: number;
}

function buildMerchantReturnPolicy(siteUrl: string, returnWindowDays?: number) {
  if (typeof returnWindowDays !== "number" || !Number.isFinite(returnWindowDays) || returnWindowDays < 0) {
    return undefined;
  }
  const normalizedSiteUrl = siteUrl.replace(/\/+$/, "");
  return {
    "@type": "MerchantReturnPolicy",
    name: "Exchange & Replacements Policy",
    merchantReturnLink: `${normalizedSiteUrl}/returns-replacements-store4riders`,
    applicableCountry: "IN",
    returnPolicyCategory:
      returnWindowDays > 0
        ? "https://schema.org/MerchantReturnFiniteReturnWindow"
        : "https://schema.org/MerchantReturnNotPermitted",
    ...(returnWindowDays > 0 ? { merchantReturnDays: returnWindowDays } : {}),
    returnMethod: "https://schema.org/ReturnByMail",
    returnFees: "https://schema.org/FreeReturn",
    refundType: [
      "https://schema.org/ExchangeRefund",
      "https://schema.org/StoreCreditRefund",
    ],
  };
}

/**
 * Resolves the active site origin from environment variables, falling back to
 * localhost in development and the production domain otherwise.
 */
export function getSiteUrl(): string {
  const configured = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    ""
  ).replace(/\/+$/, "");
  if (configured) return configured;
  return process.env.NODE_ENV === "development"
    ? "http://localhost:3000"
    : "https://www.store4riders.com";
}

/**
 * Strips HTML tags, entities, and whitespace for clean plain text descriptions.
 */
export function cleanText(input?: string): string {
  if (!input) return "";
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Builds Schema.org WebSite JSON-LD with Sitelinks Searchbox action.
 */
export function buildWebSiteSchema(siteUrl: string = "https://www.store4riders.com") {
  const normalizedUrl = siteUrl.replace(/\/+$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${normalizedUrl}/#website`,
    url: normalizedUrl,
    name: "Store4Riders",
    description: "Premium Motorcycle Riding Gear & Accessories Store in India",
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${normalizedUrl}/search?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

/**
 * Builds authoritative Schema.org Organization + OnlineStore JSON-LD.
 * Single source of truth for brand identity, merchant policies, and contact points.
 */
export function buildOrganizationSchema(params?: {
  siteUrl?: string;
  legalName?: string;
  phone?: string;
  email?: string;
  streetAddress?: string;
  locality?: string;
  region?: string;
  postalCode?: string;
  returnWindowDays?: number;
  socialLinks?: string[];
  aggregateRating?: {
    ratingValue: number;
    reviewCount: number;
  };
}) {
  const siteUrl = (params?.siteUrl || "https://www.store4riders.com").replace(/\/+$/, "");
  const legalName = params?.legalName || "Store4Riders";
  const email = params?.email || "contact@store4riders.com";
  const returnPolicy = buildMerchantReturnPolicy(siteUrl, params?.returnWindowDays);
  const socials = params?.socialLinks && params.socialLinks.length > 0
    ? params.socialLinks
    : [
        "https://www.facebook.com/store4riders/",
        "https://www.instagram.com/store4riders/",
        "https://www.youtube.com/channel/UCfXjs09-TOC1WJnutHUjphg",
      ];

  const orgSchema: Record<string, any> = {
    "@context": "https://schema.org",
    "@type": ["Organization", "OnlineStore"],
    "@id": `${siteUrl}/#organization`,
    name: legalName,
    url: siteUrl,
    logo: `${siteUrl}/Store4riders-Logo.jpg`,
    image: `${siteUrl}/Store4riders-Logo.jpg`,
    description: "India's premier destination for certified motorcycle riding helmets, jackets, boots, gloves, and riding accessories.",
    email: email,
    acceptedPaymentMethod: [
      "https://schema.org/PaymentCard",
      "Cash on Delivery",
      "Credit Card",
      "Debit Card",
      "UPI",
      "Net Banking",
      "EMI",
    ],
    address: {
      "@type": "PostalAddress",
      ...(params?.streetAddress?.trim() ? { streetAddress: params.streetAddress.trim() } : {}),
      addressLocality: params?.locality || "Pune",
      addressRegion: params?.region || "Maharashtra",
      postalCode: params?.postalCode || "411001",
      addressCountry: "IN",
    },
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      email: email,
      areaServed: "IN",
      availableLanguage: ["English", "Hindi"],
    },
    ...(returnPolicy ? { hasMerchantReturnPolicy: returnPolicy } : {}),
    sameAs: socials,
  };

  if (params?.phone) {
    orgSchema.telephone = params.phone;
    orgSchema.contactPoint.telephone = params.phone;
  }

  if (params?.aggregateRating && params.aggregateRating.reviewCount > 0) {
    orgSchema.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(params.aggregateRating.ratingValue.toFixed(1)),
      reviewCount: Math.round(params.aggregateRating.reviewCount),
      bestRating: 5,
      worstRating: 1,
    };
  }

  return orgSchema;
}

/**
 * Builds Schema.org BreadcrumbList JSON-LD with full canonical path preservation.
 */
export function buildBreadcrumbSchema(
  items: SchemaBreadcrumbItem[],
  siteUrl: string = "https://www.store4riders.com"
) {
  const normalizedSiteUrl = siteUrl.replace(/\/+$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => {
      const fullUrl = item.url.startsWith("http")
        ? item.url
        : `${normalizedSiteUrl}${item.url.startsWith("/") ? "" : "/"}${item.url}`;

      return {
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        item: fullUrl,
      };
    }),
  };
}

/**
 * Resolves effective pricing and stock availability for both simple and configurable products.
 */
export function resolveProductSeoPricingAndStock(product: any): {
  basePrice: number;
  specialPrice: number | null;
  effectivePrice: number;
  isInStock: boolean;
} {
  let basePrice = Number(product?.basePrice) || 0;
  const variants = Array.isArray(product?.variants) ? product.variants : [];

  if (basePrice <= 0 && variants.length > 0) {
    const variantPrices = variants
      .map((v: any) => Number(v?.price) || 0)
      .filter((p: number) => p > 0);
    if (variantPrices.length > 0) {
      basePrice = Math.min(...variantPrices);
    }
  }

  const parentDates = {
    specialPriceFromDate: product?.specialPriceFromDate,
    specialPriceToDate: product?.specialPriceToDate,
  };
  let specialPrice: number | null = null;
  const rawSpecial = resolveActiveSpecialPrice({
    basePrice: basePrice > 0 ? basePrice : undefined,
    specialPrice: product?.specialPrice,
    ...parentDates,
  });
  if (rawSpecial !== undefined && (basePrice <= 0 || rawSpecial < basePrice)) {
    specialPrice = rawSpecial;
  } else if (variants.length > 0) {
    const variantSpecials = variants
      .map((v: any) =>
        resolveActiveSpecialPrice(
          {
            basePrice: Number(v?.price) > 0 ? v.price : basePrice,
            specialPrice: v?.specialPrice,
            specialPriceFromDate: v?.specialPriceFromDate,
            specialPriceToDate: v?.specialPriceToDate,
          },
          undefined,
          parentDates
        ) ?? 0
      )
      .filter((p: number) => p > 0 && (basePrice <= 0 || p < basePrice));
    if (variantSpecials.length > 0) {
      specialPrice = Math.min(...variantSpecials);
    }
  }

  const effectivePrice = specialPrice && specialPrice > 0 ? specialPrice : basePrice;

  const hasVariantStock = variants.some(
    (v: any) => v && Number(v.stock) > 0
  );
  const isInStock =
    product?.allowBackorders === true ||
    product?.stockStatus === 1 ||
    product?.stockStatus === true ||
    (typeof product?.stockQuantity === "number" && product.stockQuantity > 0) ||
    (typeof product?.qty === "number" && product.qty > 0) ||
    hasVariantStock;

  return {
    basePrice: Number(basePrice.toFixed(2)),
    specialPrice: specialPrice ? Number(specialPrice.toFixed(2)) : null,
    effectivePrice: Number(effectivePrice.toFixed(2)),
    isInStock,
  };
}

/**
 * Builds 100% Google Rich Results & Meta Microdata compliant Schema.org Product JSON-LD.
 * Includes complete offers, seller, return policy, and shipping details.
 */
export function buildProductSchema(
  product: any,
  siteUrl: string = "https://www.store4riders.com",
  categoryName?: string,
  shippingOpts?: SchemaShippingOption
) {
  if (!product) return null;
  const normalizedSiteUrl = siteUrl.replace(/\/+$/, "");
  const productUrl = `${normalizedSiteUrl}/${product.slug}`;

  // Image extraction (rewriting decommissioned legacy S3 bucket URLs to active origin)
  const images: string[] = [];
  if (Array.isArray(product.images)) {
    product.images.forEach((img: any) => {
      const rawUrl = typeof img === "string" ? img : img?.url;
      const url = normalizeLegacyMediaUrl(rawUrl);
      if (url && !images.includes(url)) {
        images.push(url);
      }
    });
  }
  if (images.length === 0 && product.image) {
    const normalizedImage = normalizeLegacyMediaUrl(product.image);
    if (normalizedImage) images.push(normalizedImage);
  }

  const orderedImages = prioritizeMetaSupportedImages(images);

  const sku = product.sku || product._id || product.slug;
  const { effectivePrice: price, isInStock } = resolveProductSeoPricingAndStock(product);

  // Price valid range for Google Merchant listings structured data
  const validFrom = new Date().toISOString().split("T")[0];
  const priceValidUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    .toISOString()
    .split("T")[0];

  const productReturnPolicy = buildMerchantReturnPolicy(normalizedSiteUrl, shippingOpts?.returnWindowDays);

  const rawBrand =
    typeof product.brand === "object" && product.brand !== null
      ? product.brand.name
      : product.brand;
  const brandName = String(rawBrand || "Store4Riders").trim();

  const productSchema: Record<string, any> = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${productUrl}#product`,
    name: product.name,
    url: productUrl,
    image: orderedImages.length > 0 ? orderedImages : [`${normalizedSiteUrl}/Store4riders-Logo.jpg`],
    description: cleanText(product.metaDescription || product.shortDescription || product.description || product.name),
    sku: sku,
    productID: sku,
    mpn: product.hsnCode || sku,
    brand: {
      "@type": "Brand",
      name: brandName,
    },
    offers: {
      "@type": "Offer",
      "@id": `${productUrl}#offer`,
      url: productUrl,
      priceCurrency: "INR",
      price: price,
      validFrom: validFrom,
      priceValidUntil: priceValidUntil,
      itemCondition: "https://schema.org/NewCondition",
      availability: isInStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      seller: {
        "@type": "Organization",
        name: "Store4Riders",
        url: normalizedSiteUrl,
      },
      ...(productReturnPolicy ? { hasMerchantReturnPolicy: productReturnPolicy } : {}),
      shippingDetails: {
        "@type": "OfferShippingDetails",
        shippingRate: {
          "@type": "MonetaryAmount",
          value: (() => {
            const threshold = shippingOpts?.freeShippingThreshold != null ? Number(shippingOpts.freeShippingThreshold) : 0;
            const qualifiesFree = Boolean(product.isFreeShipping) || (threshold > 0 && price >= threshold);
            return qualifiesFree ? 0 : (shippingOpts?.shippingCost != null ? Number(shippingOpts.shippingCost) : 0);
          })(),
          currency: shippingOpts?.currency || "INR",
        },
        shippingDestination: [
          {
            "@type": "DefinedRegion",
            addressCountry: "IN",
          },
        ],
        deliveryTime: {
          "@type": "ShippingDeliveryTime",
          handlingTime: {
            "@type": "QuantitativeValue",
            minValue: shippingOpts?.handlingDaysMin ?? 0,
            maxValue: shippingOpts?.handlingDaysMax ?? 1,
            unitCode: "d",
          },
          transitTime: {
            "@type": "QuantitativeValue",
            minValue: shippingOpts?.transitDaysMin ?? 2,
            maxValue: shippingOpts?.transitDaysMax ?? 5,
            unitCode: "d",
          },
        },
      },
    },
  };

  if (categoryName || product.categorySlugs?.[0]) {
    productSchema.category = categoryName || product.categorySlugs[0].replace(/[-_]/g, " ");
  }

  // Google Rich Results Star Rating
  if (product.avgRating && product.reviewCount && product.reviewCount > 0) {
    productSchema.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(Number(product.avgRating).toFixed(1)),
      reviewCount: Math.round(product.reviewCount),
      bestRating: 5,
      worstRating: 1,
    };
  }

  return productSchema;
}

/**
 * Builds Schema.org CollectionPage JSON-LD.
 * Omit ItemList if empty to prevent Google Rich Results unparsable element errors.
 */
export function buildCollectionSchema(params: {
  title: string;
  description: string;
  url: string;
  siteUrl?: string;
  products?: any[];
}) {
  const siteUrl = (params.siteUrl || "https://www.store4riders.com").replace(/\/+$/, "");
  const collection: Record<string, any> = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: params.title,
    description: cleanText(params.description),
    url: params.url,
    isPartOf: {
      "@type": "WebSite",
      name: "Store4Riders",
      url: siteUrl,
    },
  };

  if (Array.isArray(params.products) && params.products.length > 0) {
    collection.mainEntity = {
      "@type": "ItemList",
      name: `${params.title} List`,
      description: cleanText(params.description),
      url: params.url,
      numberOfItems: params.products.length,
      itemListElement: params.products.map((p: any, idx: number) => {
        const pUrl = `${siteUrl}/${p.slug}`;
        const activeSpecial = resolveActiveSpecialPrice(p);
        const pPrice = Number(Number(activeSpecial || p.basePrice || 0).toFixed(2));
        const inStock = p.stockStatus === 1 || p.stockStatus === true;

        return {
          "@type": "ListItem",
          position: idx + 1,
          url: pUrl,
          item: {
            "@type": "Product",
            name: p.name,
            url: pUrl,
            ...(p.images?.[0]?.url
              ? { image: normalizeLegacyMediaUrl(p.images[0].url) }
              : {}),
            offers: {
              "@type": "Offer",
              priceCurrency: "INR",
              price: pPrice,
              availability: inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
              itemCondition: "https://schema.org/NewCondition",
            },
          },
        };
      }),
    };
  }

  return collection;
}

/**
 * Builds Schema.org FAQPage JSON-LD.
 * Surfaces Google Search Accordion Rich Results.
 */
export function buildFAQSchema(faqs?: SchemaFaqItem[]) {
  if (!Array.isArray(faqs) || faqs.length === 0) return null;

  const validItems = faqs
    .filter((f) => f && f.question && f.answer)
    .map((f) => ({
      "@type": "Question",
      name: cleanText(f.question),
      acceptedAnswer: {
        "@type": "Answer",
        text: cleanText(f.answer),
      },
    }));

  if (validItems.length === 0) return null;

  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: validItems,
  };
}

/**
 * SEO Crawling & Indexation Policy
 * Defaults to false (noindex, nofollow) during development / staging.
 * Set NEXT_PUBLIC_ALLOW_INDEXING=true in environment variables for production launch.
 */
export const isIndexingAllowed = process.env.NEXT_PUBLIC_ALLOW_INDEXING === "true";

export function getRobotsMetadata(customIndex: boolean = true) {
  if (!isIndexingAllowed || !customIndex) {
    return {
      index: false,
      follow: false,
      googleBot: {
        index: false,
        follow: false,
        noimageindex: true,
        "max-video-preview": -1,
        "max-image-preview": "none" as const,
        "max-snippet": -1,
      },
    };
  }

  return {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large" as const,
      "max-snippet": -1,
    },
  };
}

export const DEFAULT_OG_IMAGE = "/Store4riders-Logo.webp";

/**
 * DRY helper for consistent Open Graph + Twitter metadata across storefront routes.
 */
export function buildSocialMetadata(params: {
  title: string;
  description: string;
  url?: string;
  imageUrl?: string;
  imageAlt?: string;
  type?: "website" | "article" | "product";
}) {
  const image = normalizeLegacyMediaUrl(params.imageUrl) || DEFAULT_OG_IMAGE;
  const alt = (params.imageAlt || params.title || "Store4Riders").trim();

  const og: Record<string, any> = {
    title: params.title,
    description: params.description,
    ...(params.url ? { url: params.url } : {}),
    siteName: "Store4Riders",
    locale: "en_IN",
    images: [{ url: image, alt }],
  };

  // Next.js metadata.openGraph throws on non-standard og:type values like "product";
  // omit openGraph.type for products so buildProductOpenGraphTags emits <meta property="og:type" content="product" /> cleanly.
  if (params.type !== "product") {
    og.type = params.type || "website";
  }

  return {
    openGraph: og,
    twitter: {
      card: "summary_large_image" as const,
      title: params.title,
      description: params.description,
      images: [image],
    },
  };
}

/**
 * Generates Meta / Instagram OpenGraph product meta tag pairs (`property` + `content`)
 * required by `facebookexternalhit` and Meta Commerce Manager link scrapers.
 */
export function buildProductOpenGraphTags(
  product: any
): Array<{ property: string; content: string }> {
  if (!product) return [];

  const resolved = resolveProductSeoPricingAndStock(product);
  const parentSku = String(product.sku || product._id || product.slug || "").trim();
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const enabledVariants = variants.filter(
    (v: any) =>
      v &&
      v.sku &&
      (v.status !== "disabled" || Number(v.stock) > 0 || product.allowBackorders === true)
  );
  const primaryVariant =
    enabledVariants.find((v: any) => Number(v.stock) > 0) || enabledVariants[0];
  const retailerItemId = primaryVariant?.sku
    ? String(primaryVariant.sku).trim()
    : parentSku;

  // Align OpenGraph price & availability with the exact primaryVariant row emitted in facebook.csv
  let basePrice = resolved.basePrice;
  let specialPrice = resolved.specialPrice;
  let effectivePrice = resolved.effectivePrice;
  let isInStock = resolved.isInStock;

  if (primaryVariant) {
    const variantBase = Number(primaryVariant.price) || Number(product.basePrice) || 0;
    if (variantBase > 0) {
      const parentDates = {
        specialPriceFromDate: product?.specialPriceFromDate,
        specialPriceToDate: product?.specialPriceToDate,
      };
      const variantSpecial = resolveActiveSpecialPrice(
        {
          basePrice: variantBase,
          specialPrice: primaryVariant.specialPrice,
          specialPriceFromDate: primaryVariant.specialPriceFromDate,
          specialPriceToDate: primaryVariant.specialPriceToDate,
        },
        undefined,
        parentDates
      );
      const rootSpecial = resolveActiveSpecialPrice({
        basePrice: variantBase,
        specialPrice: product?.specialPrice,
        ...parentDates,
      });
      const activeSpecial = variantSpecial ?? rootSpecial ?? null;
      basePrice = Number(variantBase.toFixed(2));
      specialPrice = activeSpecial ? Number(activeSpecial.toFixed(2)) : null;
      effectivePrice = specialPrice && specialPrice > 0 ? specialPrice : basePrice;
    }
    isInStock = product?.allowBackorders === true || Number(primaryVariant.stock) > 0;
  }

  const rawBrand =
    typeof product.brand === "object" && product.brand !== null
      ? product.brand.name
      : product.brand;
  const brand = String(rawBrand || "Store4Riders").trim();
  const tags: Array<{ property: string; content: string }> = [
    { property: "og:type", content: "product" },
    { property: "product:brand", content: brand },
    { property: "product:availability", content: isInStock ? "in stock" : "out of stock" },
    { property: "product:condition", content: "new" },
  ];

  if (retailerItemId) {
    tags.push({ property: "product:retailer_item_id", content: retailerItemId });
  }
  if (enabledVariants.length > 0 && parentSku && parentSku !== retailerItemId) {
    tags.push({ property: "product:item_group_id", content: parentSku });
  }

  if (effectivePrice > 0) {
    const regularAmount = (basePrice > 0 ? basePrice : effectivePrice).toFixed(2);
    tags.push(
      { property: "product:price:amount", content: regularAmount },
      { property: "product:price:currency", content: "INR" },
      { property: "og:price:amount", content: effectivePrice.toFixed(2) },
      { property: "og:price:currency", content: "INR" }
    );
    if (specialPrice && specialPrice > 0 && specialPrice < basePrice) {
      tags.push(
        { property: "product:sale_price:amount", content: specialPrice.toFixed(2) },
        { property: "product:sale_price:currency", content: "INR" }
      );
    }
  }

  return tags;
}

