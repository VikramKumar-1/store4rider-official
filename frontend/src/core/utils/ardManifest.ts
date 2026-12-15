export interface ArdManifestEntry {
  identifier: string;
  displayName: string;
  type: string;
  url: string;
  description: string;
  representativeQueries: string[];
}

export interface ArdManifest {
  specVersion: "1.0";
  host: {
    identifier: string;
    displayName: string;
    documentationUrl: string;
    logoUrl: string;
  };
  entries: ArdManifestEntry[];
}

/**
 * Resolves the canonical storefront origin from environment configuration.
 */
export function resolveArdSiteUrl(): string {
  const raw = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://www.store4riders.com"
  )
    .trim()
    .replace(/\/+$/, "");

  try {
    return new URL(raw).origin;
  } catch {
    return "https://www.store4riders.com";
  }
}

/**
 * Builds an Agentic Resource Discovery (ARD) manifest conforming to ARD v0.91 / AI Catalog 1.0.
 */
export function buildArdManifest(siteUrl: string): ArdManifest {
  const normalizedBase = siteUrl.replace(/\/+$/, "");
  let publisherDomain = "www.store4riders.com";
  try {
    publisherDomain = new URL(normalizedBase).hostname || "www.store4riders.com";
  } catch {
    publisherDomain = "www.store4riders.com";
  }

  return {
    specVersion: "1.0",
    host: {
      identifier: publisherDomain,
      displayName: "Store4Riders",
      documentationUrl: `${normalizedBase}/llms.txt`,
      logoUrl: `${normalizedBase}/Store4riders-Logo.webp`,
    },
    entries: [
      {
        identifier: `urn:air:${publisherDomain}:docs:llms`,
        displayName: "Store4Riders AI Storefront Guide",
        type: "text/markdown",
        url: `${normalizedBase}/llms.txt`,
        description:
          "Concise Markdown guide to Store4Riders motorcycle helmets, riding jackets, pants, gloves, boots, featured brands, policies, and customer support.",
        representativeQueries: [
          "What motorcycle riding gear categories and brands does Store4Riders sell?",
          "Where can I find Store4Riders shipping, COD, and size exchange policies?",
        ],
      },
      {
        identifier: `urn:air:${publisherDomain}:docs:llms-full`,
        displayName: "Store4Riders Full Catalog & Policy Reference",
        type: "text/markdown",
        url: `${normalizedBase}/llms-full.txt`,
        description:
          "Extended Markdown reference detailing Store4Riders product taxonomy, ECE/DOT/CE safety certifications, brand lines, and support contacts.",
        representativeQueries: [
          "Show full Store4Riders motorcycle helmet and protective apparel catalog details",
          "What safety certifications and warranty policies apply to Store4Riders gear?",
        ],
      },
      {
        identifier: `urn:air:${publisherDomain}:catalog:sitemap`,
        displayName: "Store4Riders XML Sitemap",
        type: "application/xml",
        url: `${normalizedBase}/sitemap.xml`,
        description:
          "Canonical XML sitemap indexing public Store4Riders product pages, category pages, brand collections, and riding gear guides.",
        representativeQueries: [
          "List all public Store4Riders product, brand, and category URLs",
          "Discover Store4Riders motorcycle gear pages for search indexing",
        ],
      },
    ],
  };
}
