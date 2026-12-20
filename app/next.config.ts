import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A sync snapshot can contain years of tool output. Do not truncate it at 10 MiB.
  experimental: { proxyClientMaxBodySize: 256 * 1024 * 1024 },
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ["@agentclientprotocol/sdk"],
  turbopack: {},
  webpack: (config) => {
    config.cache = false;
    config.resolve.alias = {
      ...(config.resolve.alias ?? {}),
      ai: false,
    };
    return config;
  },
};

export default nextConfig;
