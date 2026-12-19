import { describe, it, expect } from "vitest";
import {
  cleanText,
  buildWebSiteSchema,
  buildOrganizationSchema,
  buildBreadcrumbSchema,
  buildProductSchema,
  buildProductOpenGraphTags,
  buildSocialMetadata,
  buildCollectionSchema,
  buildFAQSchema,
} from "../seo-schema";

describe("SEO Schema Utilities", () => {
  describe("cleanText", () => {
    it("should strip HTML tags and decode HTML entities", () => {
      const raw = "<p>Super <strong>fast</strong> &amp; safe helmet with &quot;ECE&quot; cert.</p>";
      expect(cleanText(raw)).toBe('Super fast & safe helmet with "ECE" cert.');
    });

    it("should return empty string for null, undefined, or empty input", () => {
      expect(cleanText(undefined)).toBe("");
      expect(cleanText("")).toBe("");
      expect(cleanText("   ")).toBe("");
    });

    it("should remove inline script and style tags completely", () => {
      const dangerous = "<script>alert('xss')</script><style>.hidden{display:none}</style>Clean Jacket";
      expect(cleanText(dangerous)).toBe("Clean Jacket");
    });
  });

  describe("buildWebSiteSchema", () => {
    it("should generate a valid Schema.org WebSite with SearchAction", () => {
      const schema = buildWebSiteSchema("https://store4riders.com/");
      expect(schema["@context"]).toBe("https://schema.org");
      expect(schema["@type"]).toBe("WebSite");
      expect(schema["@id"]).toBe("https://store4riders.com/#website");
      expect(schema.name).toBe("Store4Riders");
      expect(schema.potentialAction).toBeDefined();
      expect(schema.potentialAction["@type"]).toBe("SearchAction");
      expect(schema.potentialAction.target.urlTemplate).toBe("https://store4riders.com/search?q={search_term_string}");
    });
  });

  describe("buildOrganizationSchema", () => {
    it("should generate valid Organization schema with dynamic returnWindowDays from admin settings", () => {
      const schema = buildOrganizationSchema({
        siteUrl: "https://store4riders.com",
        legalName: "Store4Riders India",
        returnWindowDays: 2,
      });

      expect(schema["@context"]).toBe("https://schema.org");
      expect(schema["@type"]).toEqual(["Organization", "OnlineStore"]);
      expect(schema.name).toBe("Store4Riders India");
      expect(schema["@id"]).toBe("https://store4riders.com/#organization");

      // Merchant Return Policy check
      const policy = schema.hasMerchantReturnPolicy;
      expect(policy).toBeDefined();
      expect(policy.merchantReturnDays).toBe(2);
      expect(policy.refundType).toContain("https://schema.org/ExchangeRefund");
      expect(policy.refundType).toContain("https://schema.org/StoreCreditRefund");
    });

    it("should omit hasMerchantReturnPolicy in Organization schema when returnWindowDays is not configured", () => {
      const schema = buildOrganizationSchema({
        siteUrl: "https://store4riders.com",
        legalName: "Store4Riders India",
      });

      expect(schema.hasMerchantReturnPolicy).toBeUndefined();
    });
  });

  describe("buildBreadcrumbSchema", () => {
    it("should generate valid BreadcrumbList with positions starting from 1", () => {
      const items = [
        { name: "Home", url: "/" },
        { name: "Riding Gear", url: "/riding-gear" },
        { name: "Jackets", url: "/riding-gear/jackets" },
      ];

      const schema = buildBreadcrumbSchema(items, "https://store4riders.com");
      expect(schema["@type"]).toBe("BreadcrumbList");
      expect(schema.itemListElement).toHaveLength(3);
      expect(schema.itemListElement[0].position).toBe(1);
      expect(schema.itemListElement[0].item).toBe("https://store4riders.com/");
      expect(schema.itemListElement[2].position).toBe(3);
      expect(schema.itemListElement[2].name).toBe("Jackets");
    });
  });

  describe("buildProductSchema", () => {
    it("should generate valid Product schema with InStock offer and dynamic returnWindowDays", () => {
      const product = {
        name: "Alpinestars T-GP Plus R v3 Air Jacket",
        slug: "alpinestars-t-gp-plus-r-v3-air-jacket",
        sku: "ALP-TGP-001",
        basePrice: 18999,
        specialPrice: 16999,
        stockStatus: 1,
        brand: "Alpinestars",
        description: "<p>Premium CE certified riding jacket.</p>",
        images: [{ url: "https://cdn.store4riders.com/jacket.jpg", altText: "Jacket" }],
      };

      const schema = buildProductSchema(
        product as any,
        "https://store4riders.com",
        "Riding Gear > Jackets",
        { returnWindowDays: 2 }
      );

      expect(schema).not.toBeNull();
      expect(schema!["@context"]).toBe("https://schema.org");
      expect(schema!["@type"]).toBe("Product");
      expect(schema!.name).toBe(product.name);
      expect(schema!.sku).toBe("ALP-TGP-001");
      expect(schema!.brand.name).toBe("Alpinestars");
      expect(schema!.category).toBe("Riding Gear > Jackets");

      // Offer verification
      const offer = schema!.offers;
      expect(offer["@type"]).toBe("Offer");
      expect(offer.price).toBe(16999);
      expect(offer.priceCurrency).toBe("INR");
      expect(offer.availability).toBe("https://schema.org/InStock");
      expect(offer.hasMerchantReturnPolicy.merchantReturnDays).toBe(2);
      expect(offer.hasMerchantReturnPolicy.refundType).toContain("https://schema.org/ExchangeRefund");
      expect(offer.hasMerchantReturnPolicy.refundType).toContain("https://schema.org/StoreCreditRefund");
    });

    it("should handle OutOfStock product, fallback to basePrice, and omit return policy when returnWindowDays is unset", () => {
      const product = {
        name: "LS2 Stream II Helmet",
        slug: "ls2-stream-ii-helmet",
        sku: "LS2-STRM-02",
        basePrice: 5499,
        stockStatus: 0,
        images: [],
      };

      const schema = buildProductSchema(product as any, "https://store4riders.com");
      expect(schema).not.toBeNull();
      expect(schema!.offers.price).toBe(5499);
      expect(schema!.offers.availability).toBe("https://schema.org/OutOfStock");
      expect(schema!.offers.hasMerchantReturnPolicy).toBeUndefined();
      expect(schema!.image).toEqual(["https://store4riders.com/Store4riders-Logo.jpg"]);
    });

    it("should resolve price and stock from variants when configurable parent basePrice is 0", () => {
      const product = {
        name: "Forma Adventure Dry Boots High",
        slug: "forma-adventure-dry-boots-high",
        sku: "FORMA-ADV-HIGH",
        basePrice: 0,
        stockStatus: 0,
        brand: "Forma",
        variants: [
          { sku: "FORMA-ADV-42", price: 24999, stock: 3, status: "enabled" },
          { sku: "FORMA-ADV-43", price: 25999, stock: 0, status: "enabled" },
        ],
      };

      const schema = buildProductSchema(product as any, "https://www.store4riders.com");
      expect(schema).not.toBeNull();
      expect(schema!.productID).toBe("FORMA-ADV-HIGH");
      expect(schema!.offers.price).toBe(24999);
      expect(schema!.offers.availability).toBe("https://schema.org/InStock");
    });
  });

  describe("buildProductOpenGraphTags & buildSocialMetadata", () => {
    it("should omit openGraph.type in buildSocialMetadata when type is product so Next.js does not throw", () => {
      const social = buildSocialMetadata({
        title: "Axor Diva Womens Riding Jacket | Store4Riders",
        description: "Certified riding jacket",
        url: "/axor-diva-womens-riding-jacket",
        imageUrl: "https://cdn.store4riders.com/axor-diva.jpg",
        type: "product",
      });

      expect("type" in social.openGraph).toBe(false);
    });

    it("should generate Meta OpenGraph product tags including og:type product, sale price, and retailer_item_id", () => {
      const tags = buildProductOpenGraphTags({
        name: "Axor Diva Womens Riding Jacket",
        slug: "axor-diva-womens-riding-jacket",
        sku: "AXOR-DIVA-01",
        brand: "Axor",
        basePrice: 6500,
        specialPrice: 5999,
        stockStatus: 1,
      });

      const byProp = Object.fromEntries(tags.map((t) => [t.property, t.content]));
      expect(byProp["og:type"]).toBe("product");
      expect(byProp["product:brand"]).toBe("Axor");
      expect(byProp["product:availability"]).toBe("in stock");
      expect(byProp["product:condition"]).toBe("new");
      expect(byProp["product:retailer_item_id"]).toBe("AXOR-DIVA-01");
      expect(byProp["product:price:amount"]).toBe("6500.00");
      expect(byProp["product:price:currency"]).toBe("INR");
      expect(byProp["product:sale_price:amount"]).toBe("5999.00");
      expect(byProp["product:sale_price:currency"]).toBe("INR");
      expect(byProp["og:price:amount"]).toBe("5999.00");
    });

    it("should emit variant retailer_item_id and parent item_group_id for configurable products", () => {
      const tags = buildProductOpenGraphTags({
        name: "Axor Diva Womens Riding Jacket",
        slug: "axor-diva-womens-riding-jacket",
        sku: "ADWRJ",
        brand: "Axor Helmets",
        basePrice: 5912,
        variants: [
          { sku: "ADWRJ-M-Black/Red", price: 5912, stock: 0, status: "enabled" },
          { sku: "ADWRJ-S-Black/Red", price: 5912, stock: 4, status: "enabled" },
        ],
      });

      const byProp = Object.fromEntries(tags.map((t) => [t.property, t.content]));
      expect(byProp["og:type"]).toBe("product");
      expect(byProp["product:retailer_item_id"]).toBe("ADWRJ-S-Black/Red");
      expect(byProp["product:item_group_id"]).toBe("ADWRJ");
    });

    it("should match OpenGraph price and availability to the primary in-stock variant row", () => {
      const tags = buildProductOpenGraphTags({
        name: "Multi-Priced Riding Boots",
        slug: "multi-priced-riding-boots",
        sku: "BOOT-PARENT",
        brand: { name: "Forma Boots" },
        basePrice: 0,
        stockStatus: 1,
        variants: [
          { sku: "BOOT-41", price: 18000, stock: 0, status: "enabled" },
          { sku: "BOOT-42", price: 22000, specialPrice: 19999, stock: 3, status: "enabled" },
        ],
      });

      const byProp = Object.fromEntries(tags.map((t) => [t.property, t.content]));
      expect(byProp["product:brand"]).toBe("Forma Boots");
      expect(byProp["product:retailer_item_id"]).toBe("BOOT-42");
      expect(byProp["product:item_group_id"]).toBe("BOOT-PARENT");
      expect(byProp["product:availability"]).toBe("in stock");
      expect(byProp["product:price:amount"]).toBe("22000.00");
      expect(byProp["product:sale_price:amount"]).toBe("19999.00");
      expect(byProp["og:price:amount"]).toBe("19999.00");
    });

    it("should normalize legacy ap-south-1 S3 image URLs in product schema and social metadata", () => {
      const legacyImg =
        "https://store4riders-media.s3.ap-south-1.amazonaws.com/catalog/product/f/o/forma-adventure-boots---high-_2__6.jpg";
      const expectedImg =
        "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/f/o/forma-adventure-boots---high-_2__6.jpg";

      const schema = buildProductSchema({
        name: "Forma Adventure Dry Boots - High",
        slug: "forma-adventure-dry-boots-high",
        sku: "FARBH",
        basePrice: 26000,
        stockStatus: 1,
        images: [{ url: legacyImg }],
      });
      const social = buildSocialMetadata({
        title: "Forma Adventure Dry Boots - High",
        description: "Waterproof boots",
        imageUrl: legacyImg,
        type: "product",
      });

      expect(schema!.image).toEqual([expectedImg]);
      expect(social.openGraph.images[0].url).toBe(expectedImg);
      expect(social.twitter.images[0]).toBe(expectedImg);
    });
  });

  describe("buildFAQSchema", () => {
    it("should construct valid FAQPage schema from questions and answers", () => {
      const faqs = [
        { question: "What is your return policy?", answer: "We offer a 7-day size exchange or store credit." },
        { question: "Do you offer COD?", answer: "Yes, COD is available across most serviceable pincodes." },
      ];

      const schema = buildFAQSchema(faqs);
      expect(schema).not.toBeNull();
      expect(schema!["@type"]).toBe("FAQPage");
      expect(schema!.mainEntity).toHaveLength(2);
      expect(schema!.mainEntity[0]["@type"]).toBe("Question");
      expect(schema!.mainEntity[0].name).toBe("What is your return policy?");
      expect(schema!.mainEntity[0].acceptedAnswer.text).toBe("We offer a 7-day size exchange or store credit.");
    });
  });
});
