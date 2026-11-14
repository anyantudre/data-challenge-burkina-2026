import type { NextConfig } from "next";

// Optional same-origin proxy: set NEXT_PUBLIC_API_URL=/api to route browser calls
// through Next (avoids CORS when the front does not run on an origin the API allows).
const API_PROXY_TARGET = (process.env.API_PROXY_TARGET || "http://localhost:8000").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_PROXY_TARGET}/:path*` }];
  },
};

export default nextConfig;
