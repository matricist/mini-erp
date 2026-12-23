import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** The built page may load nothing from, and send nothing to, any other place. The browser enforces it. */
const POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";
const closed: Plugin = { name: "content-security-policy", apply: "build", transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: POLICY }, injectTo: "head-prepend" }] };

export default defineConfig({
  plugins: [react(), closed],
  // Relative addresses, so that the site also works in a folder of another one.
  base: "./",
  // The schema checker is large, but it is only loaded with the return.
  build: { target: "esnext", chunkSizeWarningLimit: 1200 },
  optimizeDeps: { exclude: ["libxml2-wasm"] },
});
