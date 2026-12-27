import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Next handles this marker internally; Vitest needs a harmless server-side stub.
      "server-only": fileURLToPath(new URL("./tests/mocks/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // Integration fixtures share one local PostgreSQL database. Their teardown temporarily
    // changes table triggers, so parallel test files can deadlock on PostgreSQL table locks.
    fileParallelism: false,
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: [
        "prisma/seed-safety.ts",
        "src/entities/order/api/get-order.ts",
        "src/entities/order/model/selectors.ts",
        "src/entities/order/model/types.ts",
        "src/entities/procurement/model/types.ts",
        "src/entities/procurement/model/demo-offers.ts",
        "src/entities/procurement/model/export-draft.ts",
        "src/shared/lib/format.ts",
      ],
      exclude: ["**/*.json"],
      reporter: ["text", "html"],
    }
  }
});
