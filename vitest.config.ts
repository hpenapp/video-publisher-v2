import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          environment: "node",
          include: ["tests/unit/**/*.test.ts", "tests/integracion/**/*.test.ts"],
          setupFiles: ["tests/apoyo/guardia.ts"],
        },
      },
      {
        plugins: [react()],
        test: {
          name: "web",
          environment: "jsdom",
          testTimeout: 20_000,
          include: ["tests/web/**/*.test.{ts,tsx}"],
          setupFiles: ["tests/apoyo/guardia.ts", "tests/apoyo/web-setup.ts"],
        },
      },
    ],
  },
});
