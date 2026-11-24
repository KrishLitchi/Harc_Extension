// Vitest config for the extension's dev specs. The extension has no node_modules of its own: run
// it with PS-Arc's vitest (specs use vitest globals, so they import nothing):
//
//   cd ../PSArc && node_modules/.bin/vitest run --config ../harness-advisor-arc/dev/vitest.config.mjs
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export default {
  root: join(dirname(fileURLToPath(import.meta.url)), ".."),
  test: {
    globals: true,
    environment: "happy-dom",
    include: ["dev/**/*.spec.mjs"],
  },
};
