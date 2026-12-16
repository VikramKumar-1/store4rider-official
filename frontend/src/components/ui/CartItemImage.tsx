"use client";

import React, { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  buildImageFallbackCandidates,
  getCartItemImage,
} from "@/core/utils/mediaUrlHelper";

const FALLBACK_IMAGE = "/no-image.svg";

interface CartItemImageProps {
  item?: any;
  src?: string | null;
  fallbackUrls?: Array<string | undefined | null>;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
}

/**
 * Renders a cart/checkout/admin/compare product thumbnail with `no-referrer` protection
 * and automatic fallback across variant/product gallery candidates before `/no-image.svg`.
 */
export const CartItemImage: React.FC<CartItemImageProps> = ({
  item,
  src,
  fallbackUrls = [],
  alt,
  sizes,
  className = "object-contain p-1",
  priority = false,
}) => {
  const candidates = useMemo(() => {
    const primary = item ? getCartItemImage(item, FALLBACK_IMAGE) : src;
    const productImages = Array.isArray(item?.product?.images)
      ? item.product.images.map((img: any) => (typeof img === "string" ? img : img?.url))
      : [];
    const colorMapValues =
      item?.product?.colorImages && typeof item.product.colorImages === "object"
        ? Object.values(
            item.product.colorImages instanceof Map
              ? Object.fromEntries(item.product.colorImages)
              : item.product.colorImages
          ).filter((v): v is string => typeof v === "string")
        : [];
    return buildImageFallbackCandidates(
      [
        primary,
        item?.imageUrl,
        item?.thumbnail,
        item?.product?.thumbnail,
        ...fallbackUrls,
        ...productImages,
        ...colorMapValues,
      ],
      FALLBACK_IMAGE
    );
  }, [item, src, fallbackUrls]);

  const [candidateIdx, setCandidateIdx] = useState(0);
  const candidatesKey = candidates.join("|");

  useEffect(() => {
    setCandidateIdx(0);
  }, [candidatesKey]);

  const activeSrc = candidates[Math.min(candidateIdx, candidates.length - 1)] || FALLBACK_IMAGE;

  return (
    <Image
      src={activeSrc}
      alt={alt}
      fill
      unoptimized
      {...(priority ? { priority: true } : {})}
      referrerPolicy="no-referrer"
      sizes={sizes}
      className={className}
      onError={() => {
        setCandidateIdx((prev) => (prev + 1 < candidates.length ? prev + 1 : prev));
      }}
    />
  );
};
