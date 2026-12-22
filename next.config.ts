import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "postgres", "libxml2-wasm"],
  outputFileTracingIncludes: { "/**": ["./supabase/migrations/*.sql", "./schemas/**/*.xsd"] },
};
export default config;
