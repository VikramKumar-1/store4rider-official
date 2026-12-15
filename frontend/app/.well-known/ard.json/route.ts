import { NextResponse } from "next/server";
import { buildArdManifest, resolveArdSiteUrl } from "@/core/utils/ardManifest";

export const dynamic = "force-static";
export const revalidate = 86400; // 24 hours

export async function GET() {
  const siteUrl = resolveArdSiteUrl();
  const manifest = buildArdManifest(siteUrl);

  return NextResponse.json(manifest, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=43200",
    },
  });
}
