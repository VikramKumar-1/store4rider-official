import { describe, it, expect } from "vitest";
import {
  isMetaSupportedImageUrl,
  prioritizeMetaSupportedImages,
  pickMetaSupportedImageUrl,
} from "../media";

describe("Meta/Instagram image format helpers", () => {
  it("recognizes only JPEG and PNG image extensions regardless of query strings", () => {
    expect(isMetaSupportedImageUrl("https://cdn.example.com/a/b.jpg")).toBe(true);
    expect(isMetaSupportedImageUrl("https://cdn.example.com/a/b.JPEG?v=2")).toBe(true);
    expect(isMetaSupportedImageUrl("https://cdn.example.com/a/b.png#top")).toBe(true);
    expect(isMetaSupportedImageUrl("https://cdn.example.com/a/b.webp?v=2")).toBe(false);
    expect(isMetaSupportedImageUrl("https://cdn.example.com/a/b.avif")).toBe(false);
    expect(isMetaSupportedImageUrl("https://cdn.example.com/a/b.gif")).toBe(false);
    expect(isMetaSupportedImageUrl("https://cdn.example.com/a/no-ext")).toBe(false);
    expect(isMetaSupportedImageUrl("/no-image.svg")).toBe(false);
  });

  it("stable-sorts JPEG/PNG URLs ahead of WebP while preserving fallback URLs", () => {
    const ordered = prioritizeMetaSupportedImages([
      "https://cdn.example.com/hero.webp?v=2",
      "https://s3.example.com/hero.jpg",
      "https://cdn.example.com/side.webp",
      "https://s3.example.com/detail.png",
    ]);
    expect(ordered).toEqual([
      "https://s3.example.com/hero.jpg",
      "https://s3.example.com/detail.png",
      "https://cdn.example.com/hero.webp?v=2",
      "https://cdn.example.com/side.webp",
    ]);
  });

  it("prefers same-filename JPG counterpart across CloudFront and S3 when preferred image is WebP", () => {
    const product = {
      images: [
        {
          url: "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/s/m/smk_typhoon_-_r5.webp",
          altText: "SMK Typhoon",
        },
        {
          url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/s/m/smk_typhoon_-_r5.jpg",
          altText: "SMK Typhoon",
        },
        {
          url: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/s/m/smk_typhoon_alt.jpg",
          altText: "SMK Typhoon alt",
        },
      ],
    };
    const picked = pickMetaSupportedImageUrl(
      product,
      "https://d2zuvpvc0pfkya.cloudfront.net/catalog/product/s/m/smk_typhoon_-_r5.webp?v=2",
      "https://www.store4riders.com/fallback.jpg"
    );
    expect(picked).toBe(
      "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/s/m/smk_typhoon_-_r5.jpg"
    );
  });

  it("skips utility JPGs and picks in-stock variant JPG when gallery has only WebP", () => {
    const product = {
      images: [
        { url: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/main.webp?v=2" },
        { url: "https://store4riders.s3.ap-south-2.amazonaws.com/uploads/size-chart.jpg", altText: "Size Chart" },
      ],
      variants: [
        { stock: 0, imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/o/o/oos.jpg" },
        { stock: 5, imageUrl: "https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/i/n/in-stock.jpg" },
      ],
    };
    expect(
      pickMetaSupportedImageUrl(product, "https://d2zuvpvc0pfkya.cloudfront.net/uploads/main.webp?v=2")
    ).toBe("https://store4riders.s3.ap-south-2.amazonaws.com/catalog/product/i/n/in-stock.jpg");
  });

  it("keeps the original WebP URL when no JPG or PNG exists anywhere on the product", () => {
    const webp = "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797646845890-Grey_Jacket_Right_11zon.webp?v=2";
    expect(pickMetaSupportedImageUrl({ images: [{ url: webp }] }, webp)).toBe(webp);
  });
});
