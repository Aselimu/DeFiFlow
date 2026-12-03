import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  async rewrites() {
    const set = process.env.DEFIFLOW_API_URL?.trim().replace(/\/+$/, "");
    // Rewrites are fixed at build time, so a missing address must stop the Vercel build.
    if (process.env.VERCEL && !set?.startsWith("https://"))
      throw Error("Set DEFIFLOW_API_URL to the https address of the API.");
    const api = set || "http://127.0.0.1:8000";
    return [{ source: "/api/:path*", destination: api + "/:path*" }];
  },
};
export default config;
