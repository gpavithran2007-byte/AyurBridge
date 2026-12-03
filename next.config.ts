import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The workspace keeps a package lock one level above this Next.js app.
  // Set the shared root explicitly so Turbopack and output tracing agree on
  // the project boundary instead of discovering it differently.
  turbopack: {
    root: path.join(__dirname, ".."),
  },
  outputFileTracingRoot: path.join(__dirname, ".."),
};

export default nextConfig;
