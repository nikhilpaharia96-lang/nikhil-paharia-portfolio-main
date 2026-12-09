import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// PORT / BASE_PATH are still honoured when provided (e.g. by a hosting platform),
// but default sensibly so `npm run dev` / `npm run build` work standalone.
const port = Number(process.env.PORT) || 5173;
const base = process.env.BASE_PATH || "/";

export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist"),
    emptyOutDir: true,
    // The only chunk above this is the PDF generator (pdf-lib + embedded fonts). It is loaded on
    // demand by the admin quotation tool / booking flow, never on the public landing page.
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // Split the big, rarely-changing libraries out of the app bundle so browsers can cache
        // them across deploys and download them in parallel.
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "vendor-react";
          if (id.includes("node_modules/framer-motion/") || id.includes("node_modules/motion-")) return "vendor-motion";
          return undefined;
        },
      },
    },
  },
  server: { port, host: "0.0.0.0", allowedHosts: true },
  preview: { port, host: "0.0.0.0", allowedHosts: true },
});
