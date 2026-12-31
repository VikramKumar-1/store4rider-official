import { cache } from "react";

/**
 * Request-deduplicated public settings loader shared by `app/layout.tsx` and `app/page.tsx`.
 * Uses Next.js Data Cache (5 min revalidate + `public-settings` tag) so SSR renders
 * never issue duplicate `/settings/public` HTTP calls.
 */
export const getSharedPublicSettings = cache(async (): Promise<any | null> => {
  const baseUrl = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
  const settingsUrl = baseUrl.includes("/v1")
    ? `${baseUrl}/settings/public`
    : `${baseUrl}/v1/settings/public`;
  try {
    const res = await fetch(settingsUrl, {
      next: { revalidate: 300, tags: ["public-settings"] },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const json = await res.json();
      return json?.data || null;
    }
  } catch {
    // Graceful fallback when API server is unavailable during static analysis or blips
  }
  return null;
});
