import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Store4Riders",
    short_name: "Store4Riders",
    description:
      "Buy top quality motorcycle accessories, riding gear, helmets, jackets, boots and bike spares online in India.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#AB1509",
    icons: [
      {
        src: "/favicon.png",
        sizes: "any",
        type: "image/png",
      },
    ],
  };
}
