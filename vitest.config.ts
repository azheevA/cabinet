import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) }
  },
  test: {
    environment: "node",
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
