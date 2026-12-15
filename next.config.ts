import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@factory/droid-sdk", "pdfjs-dist", "xlsx"],
};

export default nextConfig;
