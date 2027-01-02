import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import base from "../../vite.config";

/**
 * The app as `npm run build` makes it, but with React's profiling build and readable names, for
 * census.snappy.ts: which components draw again, and which functions take the time. Never for
 * the timings: it is slower than the real build.
 */
export default mergeConfig(base, {
  root: fileURLToPath(new URL("../..", import.meta.url)),
  resolve: { alias: { "react-dom/client": "react-dom/profiling" } },
  build: { outDir: "dist-profile", minify: false },
});
