"use client";

import React, { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { Box } from "lucide-react";
import {
  getProductCandidateImages,
  getProductThumbnailUrl,
  normalizeExternalImageUrl,
  toCatalogCdnWebpUrl,
} from "@/core/utils/mediaUrlHelper";

interface AdminProductThumbnailProps {
  product: any;
  sizes?: string;
  iconSize?: number;
  className?: string;
}

/**
 * Builds a deduplicated fallback list that prefers CloudFront WebP variants
 * for legacy catalog/product shard URLs before falling back to the original URL
 * and any secondary product/variant/color images.
 */
export function buildAdminThumbnailCandidates(product: any): string[] {
  if (!product) return [];

  const rawList: Array<string | undefined | null> = [
    getProductThumbnailUrl(product, undefined, ""),
    ...getProductCandidateImages(product),
  ];

  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (url?: string | null) => {
    if (!url || url === "/no-image.svg" || seen.has(url)) return;
    seen.add(url);
    candidates.push(url);
  };

  for (const raw of rawList) {
    if (!raw || typeof raw !== "string") continue;
    const normalized = normalizeExternalImageUrl(raw);
    if (!normalized || normalized === "/no-image.svg") continue;
    const cdnWebp = toCatalogCdnWebpUrl(normalized);
    if (cdnWebp && cdnWebp !== normalized) {
      pushUnique(cdnWebp);
    }
    pushUnique(normalized);
  }

  return candidates;
}

export function AdminProductThumbnail({
  product,
  sizes = "40px",
  iconSize = 18,
  className = "object-contain",
}: AdminProductThumbnailProps) {
  const candidates = useMemo(() => buildAdminThumbnailCandidates(product), [product]);
  const candidateKey = candidates.join("|");
  const [candidateIndex, setCandidateIndex] = useState(0);

  useEffect(() => {
    setCandidateIndex(0);
  }, [candidateKey]);

  const currentSrc = candidates[candidateIndex];

  if (!currentSrc) {
    return (
      <div className="w-full h-full flex items-center justify-center text-slate-300">
        <Box size={iconSize} />
      </div>
    );
  }

  return (
    <Image
      src={currentSrc}
      alt={product?.name || "Product thumbnail"}
      fill
      unoptimized
      referrerPolicy="no-referrer"
      sizes={sizes}
      className={className}
      onError={() => {
        setCandidateIndex((prev) => prev + 1);
      }}
    />
  );
}

export default AdminProductThumbnail;
