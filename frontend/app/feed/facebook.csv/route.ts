import { NextResponse } from "next/server";
import { getApiBaseUrl } from "@/core/utils/urlRedirects";
import { getSiteUrl } from "@/core/utils/seo-schema";

export const dynamic = "force-dynamic";

export async function GET() {
  const apiBase = getApiBaseUrl();
  const siteOrigin = getSiteUrl();
  const feedUrl = `${apiBase}/feed/facebook.csv?origin=${encodeURIComponent(siteOrigin)}`;

  try {
    const res = await fetch(feedUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) {
      return new NextResponse("Failed to generate Facebook / Meta catalog feed", {
        status: res.status,
      });
    }

    const csv = await res.text();
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'inline; filename="facebook-catalog.csv"',
        "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600",
      },
    });
  } catch {
    return new NextResponse("Facebook / Meta catalog feed service unavailable", {
      status: 503,
    });
  }
}
