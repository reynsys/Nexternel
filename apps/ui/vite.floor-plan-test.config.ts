// Builds only the floor plan speed test page (floor-plan-test.html) for the demo copy. Never part of a release.
// Use: npx vite build --config vite.floor-plan-test.config.ts --outDir <folder>
import { defineConfig } from "vite";

export default defineConfig({
  base: "/floor-plan-test/",
  publicDir: false,
  build: { emptyOutDir: true, rollupOptions: { input: "floor-plan-test.html" } },
});
