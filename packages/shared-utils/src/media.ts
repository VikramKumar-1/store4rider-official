/**
 * Rewrites decommissioned legacy S3 bucket URLs (e.g. `store4riders-media.s3.ap-south-1.amazonaws.com`,
 * which returns 403 Forbidden) to the active `store4riders.s3.ap-south-2.amazonaws.com` bucket,
 * enforces HTTPS for Store4Riders S3/CloudFront origins, and encodes raw spaces in HTTP URLs.
 */
export function normalizeLegacyMediaUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let url = rawUrl.trim();
  if (!url) return "";

  // Virtual-hosted legacy bucket: https://store4riders-media.s3(.ap-south-1).amazonaws.com/...
  url = url.replace(
    /^https?:\/\/store4riders-media\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com(?=\/|$)/i,
    "https://store4riders.s3.ap-south-2.amazonaws.com"
  );

  // Path-style legacy bucket: https://s3(.ap-south-1).amazonaws.com/store4riders-media/...
  url = url.replace(
    /^https?:\/\/s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com\/store4riders-media(?=\/|$)/i,
    "https://store4riders.s3.ap-south-2.amazonaws.com"
  );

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
