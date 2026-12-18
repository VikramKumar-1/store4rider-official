import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import manifest from "../manifest";

describe("Web App Manifest", () => {
  it("returns valid manifest metadata for /manifest.webmanifest", () => {
    const data = manifest();
    expect(data.name).toBe("Store4Riders");
    expect(data.short_name).toBe("Store4Riders");
    expect(data.start_url).toBe("/");
    expect(data.display).toBe("standalone");
    expect(Array.isArray(data.icons)).toBe(true);
    expect(data.icons?.length).toBeGreaterThan(0);
    expect(data.icons?.[0]?.src).toBe("/favicon.png");
  });

  it("provides valid JSON in public/manifest.json matching manifest.ts", () => {
    const publicManifestPath = path.resolve(process.cwd(), "public/manifest.json");
    const raw = fs.readFileSync(publicManifestPath, "utf-8");
    const parsed = JSON.parse(raw);
    expect(parsed).toEqual(manifest());
  });
});
