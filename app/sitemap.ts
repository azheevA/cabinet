import type { MetadataRoute } from "next";

const siteUrl = "https://buyer-cabinet-five.vercel.app";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: siteUrl,
      changeFrequency: "monthly",
      priority: 1,
    },
  ];
}
