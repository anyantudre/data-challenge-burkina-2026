import type { NextConfig } from "next";

// STATIC_EXPORT=1: static site in web/out (hosting without a Node server). The front then calls
// the API at its absolute NEXT_PUBLIC_API_URL; the same-origin proxy below does not exist there.
const STATIC_EXPORT = process.env.STATIC_EXPORT === "1";

// Optional same-origin proxy (development and `next start` only): set NEXT_PUBLIC_API_URL=/api to
// route browser calls through Next (avoids CORS when the front does not run on an origin the API allows).
const API_PROXY_TARGET = (process.env.API_PROXY_TARGET || "http://localhost:8000").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The dev badge would sit over the mobile bottom bar.
  devIndicators: false,
  // Icons are imported by name from the package root: only those used are compiled.
  experimental: { optimizePackageImports: ["@phosphor-icons/react"] },
  ...(STATIC_EXPORT
    ? {
        output: "export",
        // /fiche/BF6403/index.html: plain folders, served as is by any static host.
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : {
        async rewrites() {
          return [{ source: "/api/:path*", destination: `${API_PROXY_TARGET}/:path*` }];
        },
      }),
};

export default nextConfig;
