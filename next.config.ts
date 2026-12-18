import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@factory/droid-sdk", "pdfjs-dist", "xlsx"],
  turbopack: { root: import.meta.dirname },
};

export default nextConfig;
