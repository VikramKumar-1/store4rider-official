import type { Metadata } from "next";
import { cache, Suspense } from "react";
import { ProductsPageModule } from "@/modules/catalog/components/ProductsPageModule";
import ProductsLoading from "../products/loading";
import {
  buildBreadcrumbSchema,
  buildCollectionSchema,
  buildSocialMetadata,
  getRobotsMetadata,
} from "@/core/utils/seo-schema";
import { slimCatalogProductsPayload } from "@/modules/catalog/utils/catalogPayload";

export const revalidate = 60;

const rawApiBase = (
  process.env.API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:4000/api/v1"
).replace(/\/+$/, "");
const API_BASE = rawApiBase.includes("/v1")
  ? rawApiBase
  : rawApiBase.endsWith("/api")
  ? `${rawApiBase}/v1`
  : `${rawApiBase}/api/v1`;

const getSaleInitialData = cache(async () => {
  try {
    const res = await fetch(`${API_BASE}/products?onSale=true&page=1&limit=12`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return undefined;
    const json = await res.json();
    const raw = json?.data;
    if (!raw) return undefined;

    const items = Array.isArray(raw.items) ? raw.items : Array.isArray(raw) ? raw : [];
    const totalCount = raw.totalCount ?? items.length;
    return {
      items,
      totalCount,
      page: raw.page ?? 1,
      limit: raw.limit ?? 12,
      totalPages: raw.totalPages ?? Math.max(1, Math.ceil(totalCount / 12)),
    };
  } catch {
    return undefined;
  }
});

const saleTitle = "Sale & Special Offers | Store4Riders";
const saleDescription =
  "Exclusive deals and discounts on premium motorcycle helmets, jackets, boots, and riding gear at Store4Riders.";

export const metadata: Metadata = {
  title: saleTitle,
  description: saleDescription,
  alternates: {
    canonical: "/sale",
  },
  ...buildSocialMetadata({ title: saleTitle, description: saleDescription, url: "/sale" }),
  robots: getRobotsMetadata(),
};

export default async function SalePage() {
  const initialProductsData = await getSaleInitialData();
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://www.store4riders.com"
  ).replace(/\/+$/, "");

  const collectionSchema = buildCollectionSchema({
    title: "Sale & Special Offers",
    description: saleDescription,
    url: `${siteUrl}/sale`,
    siteUrl,
  });

  const breadcrumbSchema = buildBreadcrumbSchema(
    [
      { name: "Home", url: "/" },
      { name: "Sale & Offers", url: `${siteUrl}/sale` },
    ],
    siteUrl
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      <Suspense fallback={<ProductsLoading />}>
        <ProductsPageModule
          defaultOnSale
          initialProductsData={slimCatalogProductsPayload(initialProductsData)}
        />
      </Suspense>
    </>
  );
}

