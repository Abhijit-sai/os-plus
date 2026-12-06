import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdfmake"],
  outputFileTracingIncludes: {
    "/orders/*/packing-slip/download": [
      "./node_modules/@fontsource/noto-sans-*/files/*-{400,600}-normal.woff",
      "./node_modules/@fontsource/noto-serif-gurmukhi/files/*-{400,600}-normal.woff",
    ],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb"
    }
  },
  reactStrictMode: true,
  turbopack: {
    root: process.cwd()
  }
};

export default nextConfig;
