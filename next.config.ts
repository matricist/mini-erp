import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "postgres", "libxml2-wasm"],
  outputFileTracingIncludes: { "/**": ["./supabase/migrations/*.sql", "./schemas/**/*.xsd", "./samples/*.xlsx"] },
  // Journals come as files. A host may set a lower limit of its own.
  experimental: { serverActions: { bodySizeLimit: "50mb" }, proxyClientMaxBodySize: "50mb" },
};
export default config;
