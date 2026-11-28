import path from "node:path";
import { defineConfig } from "vitest/config";

const root = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: {
      // Mirrors the "@/*" path alias in tsconfig.json so tests can import app modules.
      "@": path.resolve(root, "src"),
      // Next.js build-time guard with no runtime behaviour.
      "server-only": path.resolve(root, "test/server-only-stub.ts"),
    },
  },
});
