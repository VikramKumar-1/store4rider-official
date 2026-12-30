/**
 * Rewrites decommissioned legacy S3 bucket URLs (e.g. `store4riders-media.s3.ap-south-1.amazonaws.com`,
 * which returns 403 Forbidden) to the active `store4riders.s3.ap-south-2.amazonaws.com` bucket,
 * routes private active-bucket `/uploads/...` objects through CloudFront CDN,
 * enforces HTTPS for Store4Riders S3/CloudFront origins, and encodes raw spaces in HTTP URLs.
 * Presigned S3 URLs are never rewritten so browser PUT signatures remain valid.
 */
export function normalizeLegacyMediaUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let url = rawUrl.trim();
  if (!url) return "";

  const isPresignedUrl = /[?&](?:X-Amz-Signature|Signature)=/i.test(url);

  // Virtual-hosted legacy bucket: https://store4riders-media.s3(.ap-south-1).amazonaws.com/...
  if (!isPresignedUrl) {
    url = url.replace(
      /^https?:\/\/store4riders-media\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com(?=\/|$)/i,
      "https://store4riders.s3.ap-south-2.amazonaws.com"
    );

    // Path-style legacy bucket: https://s3(.ap-south-1).amazonaws.com/store4riders-media/...
    url = url.replace(
      /^https?:\/\/s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com\/store4riders-media(?=\/|$)/i,
      "https://store4riders.s3.ap-south-2.amazonaws.com"
    );

    // Route direct active-bucket /uploads/* reads through CloudFront (S3 bucket blocks public GET with 403)
    url = url.replace(
      /^https?:\/\/store4riders\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com(?=\/uploads\/.+)/i,
      "https://d2zuvpvc0pfkya.cloudfront.net"
    );
    url = url.replace(
      /^https?:\/\/s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com\/store4riders(?=\/uploads\/.+)/i,
      "https://d2zuvpvc0pfkya.cloudfront.net"
    );
  }

  // Upgrade http -> https on active Store4Riders media hosts
  url = url.replace(
    /^http:\/\/(store4riders\.s3[^/]*\.amazonaws\.com|d2zuvpvc0pfkya\.cloudfront\.net)(?=\/|$)/i,
    "https://$1"
  );

  // Encode raw whitespace inside http(s) URLs so crawlers/feeds never fail strict URL validation
  if (/^https?:\/\//i.test(url) && /\s/.test(url)) {
    url = url.replace(/ /g, "%20");
  }

  return url;
}

/**
 * Converts common third-party image viewer/share links (Google Images redirect,
 * Google Drive, Dropbox, Imgur single-image page) into direct downloadable image URLs.
 * Shared across frontend rendering and backend image mirroring.
 */
export function resolveDirectExternalImageUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let url = rawUrl.trim().replace(/^["']|["']$/g, "");
  if (!url) return "";

  // 1. Google Images redirect: extract actual imgurl parameter
  if (url.includes("google.") && url.includes("/imgres")) {
    try {
      const parsed = new URL(url);
      const imgurl = parsed.searchParams.get("imgurl");
      if (imgurl) {
        url = decodeURIComponent(imgurl);
      }
    } catch {
      // Keep as-is
    }
  }

  // 2. Google Drive share links -> direct high-speed image stream
  const gDriveMatch = url.match(
    /(?:drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=view&)?id=))([a-zA-Z0-9_-]+)/i
  );
  if (gDriveMatch && gDriveMatch[1]) {
    return `https://lh3.googleusercontent.com/d/${gDriveMatch[1]}`;
  }

  // 3. Dropbox share links -> direct raw file
  if (url.includes("dropbox.com")) {
    if (url.includes("?dl=0")) {
      url = url.replace("?dl=0", "?raw=1");
    } else if (!url.includes("?raw=1") && !url.includes("&raw=1")) {
      url = `${url}${url.includes("?") ? "&" : "?"}raw=1`;
    }
  }

  // 4. Imgur page links -> direct image
  const imgurMatch = url.match(/^https?:\/\/(?:www\.)?imgur\.com\/([a-zA-Z0-9]+)$/i);
  if (imgurMatch && imgurMatch[1] && !["a", "gallery"].includes(imgurMatch[1])) {
    return `https://i.imgur.com/${imgurMatch[1]}.jpg`;
  }

  return url;
}

const META_SUPPORTED_IMAGE_EXT_RE = /\.(?:jpe?g|png)$/i;
const META_UTILITY_IMAGE_RE =
  /(?:size[-_\s]?(?:chart|guide)|sizing[-_\s]?(?:chart|guide|info)|warranty|guarantee|safety[-_\s]?cert|certif(?:ication|icate)|ece[-_\s]?22[-_\.]?0[56]|(?:dot|isi)[-_\s]?mark)/i;

function extractImageUrlString(entry: unknown): string {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object" && typeof (entry as { url?: unknown }).url === "string") {
    return (entry as { url: string }).url;
  }
  return "";
}

function getImagePathname(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    return new URL(trimmed).pathname;
  } catch {
    return trimmed.split(/[?#]/)[0] || "";
  }
}

function getImageFilenameStem(rawUrl: string): string {
  const pathname = getImagePathname(rawUrl);
  const lastSegment = pathname.split("/").filter(Boolean).pop() || "";
  if (!lastSegment) return "";
  try {
    return decodeURIComponent(lastSegment).replace(/\.[a-z0-9]+$/i, "").toLowerCase();
  } catch {
    return lastSegment.replace(/\.[a-z0-9]+$/i, "").toLowerCase();
  }
}

function isUtilityImageCandidate(entry: unknown, url: string): boolean {
  const alt =
    entry && typeof entry === "object" && typeof (entry as { altText?: unknown }).altText === "string"
      ? (entry as { altText: string }).altText
      : "";
  return META_UTILITY_IMAGE_RE.test(`${url} ${alt}`);
}

/**
 * Returns true when an image URL uses a format officially supported by Meta Commerce Manager
 * and Instagram Shopping (JPEG or PNG; excludes WebP, AVIF, GIF, and extensionless URLs).
 */
export function isMetaSupportedImageUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === "/no-image.svg") return false;
  return META_SUPPORTED_IMAGE_EXT_RE.test(getImagePathname(trimmed));
}

/**
 * Stable-sorts image URLs so JPEG/PNG images appear before WebP or other formats
 * without dropping fallback URLs.
 */
export function prioritizeMetaSupportedImages(urls: string[]): string[] {
  const preferred: string[] = [];
  const others: string[] = [];
  for (const url of urls) {
    if (!url) continue;
    if (isMetaSupportedImageUrl(url)) {
      preferred.push(url);
    } else {
      others.push(url);
    }
  }
  return [...preferred, ...others];
}

/**
 * Selects the best Meta/Instagram-compatible (JPEG/PNG) image URL for a product.
 * Preserves `preferredUrl` unchanged when it is already JPEG/PNG. Otherwise searches
 * for a same-filename JPEG/PNG counterpart first, then non-utility gallery photos,
 * in-stock/other variant photos, and `colorImages`, falling back to `preferredUrl`
 * (or `fallback`) so callers never emit an empty image URL.
 */
export function pickMetaSupportedImageUrl(
  product: any,
  preferredUrl?: string | null,
  fallback: string = ""
): string {
  const normalizedPreferred = normalizeLegacyMediaUrl(preferredUrl);
  const safePreferred =
    normalizedPreferred && normalizedPreferred !== "/no-image.svg" ? normalizedPreferred : "";

  if (safePreferred && isMetaSupportedImageUrl(safePreferred)) {
    return safePreferred;
  }

  const preferredStem = safePreferred ? getImageFilenameStem(safePreferred) : "";
  const candidates: Array<{ url: string; utility: boolean }> = [];
  const seen = new Set<string>();
  const addCandidate = (entry: unknown) => {
    const raw = extractImageUrlString(entry);
    const normalized = normalizeLegacyMediaUrl(raw);
    if (!normalized || normalized === "/no-image.svg" || seen.has(normalized)) return;
    if (!isMetaSupportedImageUrl(normalized)) return;
    seen.add(normalized);
    candidates.push({ url: normalized, utility: isUtilityImageCandidate(entry, normalized) });
  };

  if (Array.isArray(product?.images)) {
    for (const img of product.images) addCandidate(img);
  }
  if (product?.thumbnail) addCandidate(product.thumbnail);
  if (product?.image) addCandidate(product.image);

  const variants = Array.isArray(product?.variants) ? product.variants : [];
  const orderedVariants = [...variants].sort((a: any, b: any) => {
    const aIn = Number(a?.stock) > 0 ? 1 : 0;
    const bIn = Number(b?.stock) > 0 ? 1 : 0;
    return bIn - aIn;
  });
  for (const variant of orderedVariants) {
    if (variant?.imageUrl) addCandidate(variant.imageUrl);
    if (Array.isArray(variant?.images)) {
      for (const img of variant.images) addCandidate(img);
    }
  }

  if (product?.colorImages) {
    const colorMap =
      product.colorImages instanceof Map
        ? Object.fromEntries(product.colorImages)
        : product.colorImages;
    for (const val of Object.values(colorMap)) {
      addCandidate(val);
    }
  }

  if (preferredStem) {
    const sameStemMatch = candidates.find(
      (c) => !c.utility && getImageFilenameStem(c.url) === preferredStem
    );
    if (sameStemMatch) return sameStemMatch.url;
  }

  const nonUtility = candidates.find((c) => !c.utility);
  if (nonUtility) return nonUtility.url;

  if (candidates.length > 0) return candidates[0].url;

  return safePreferred || fallback;
}
