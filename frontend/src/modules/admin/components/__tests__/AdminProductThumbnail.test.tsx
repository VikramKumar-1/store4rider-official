import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import {
  AdminProductThumbnail,
  buildAdminThumbnailCandidates,
} from "../AdminProductThumbnail";

vi.mock("next/image", () => ({
  default: ({ src, alt, fill: _fill, unoptimized: _unoptimized, ...props }: any) => (
    <img src={src} alt={alt} {...props} />
  ),
}));

describe("AdminProductThumbnail", () => {
  it("prefers CloudFront WebP before original S3 catalog URL and secondary images", () => {
    const product = {
      name: "K&N bike air filter",
      images: [
        { url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/b/m/bm-3117.jpg" },
        { url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/b/m/bm-3117-alt.png" },
      ],
    };

    const candidates = buildAdminThumbnailCandidates(product);
    expect(candidates).toEqual([
      "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/b/m/bm-3117.webp",
      "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/b/m/bm-3117.jpg",
      "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/b/m/bm-3117-alt.webp",
      "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/b/m/bm-3117-alt.png",
    ]);
  });

  it("leaves newly uploaded non-catalog S3 WebP URLs untouched", () => {
    const product = {
      name: "Solace Ramble 2.0 Jacket",
      images: [
        { url: "https://store4riders.s3.ap-south-2.amazonaws.com/products/solace-ramble-20.webp" },
      ],
    };

    const candidates = buildAdminThumbnailCandidates(product);
    expect(candidates).toEqual([
      "https://store4riders.s3.ap-south-2.amazonaws.com/products/solace-ramble-20.webp",
    ]);
  });

  it("cycles through CDN WebP -> original -> variant image -> placeholder icon on errors", () => {
    const product = {
      name: "NGK Spark Plug",
      images: [
        { url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/n/g/ngk.jpg" },
      ],
      variants: [
        {
          sku: "NGK-VAR",
          imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/products/ngk-variant.webp",
        },
      ],
    };

    const { container } = render(<AdminProductThumbnail product={product} />);
    const img = () => container.querySelector("img");

    expect(img()?.getAttribute("src")).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/n/g/ngk.webp"
    );

    fireEvent.error(img()!);
    expect(img()?.getAttribute("src")).toBe(
      "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/n/g/ngk.jpg"
    );

    fireEvent.error(img()!);
    expect(img()?.getAttribute("src")).toBe(
      "https://store4riders.s3.ap-south-2.amazonaws.com/products/ngk-variant.webp"
    );

    fireEvent.error(img()!);
    expect(img()).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("skips /no-image.svg and utility graphics when valid photos exist", () => {
    const product = {
      name: "Helmet With Size Chart",
      thumbnail: "/no-image.svg",
      images: [
        { url: "https://store4riders.s3.ap-south-2.amazonaws.com/products/size-chart.webp", altText: "Size Chart" },
        { url: "https://store4riders.s3.ap-south-2.amazonaws.com/products/helmet-front.webp", altText: "Helmet" },
      ],
    };

    const candidates = buildAdminThumbnailCandidates(product);
    expect(candidates[0]).toBe(
      "https://store4riders.s3.ap-south-2.amazonaws.com/products/helmet-front.webp"
    );
    expect(candidates).not.toContain("/no-image.svg");
  });
});
