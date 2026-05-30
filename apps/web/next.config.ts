import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@cw/config", "@cw/types"],
  outputFileTracingRoot: require("path").join(__dirname, "../../"),
};

export default nextConfig;
