import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
    plugins: [react()],
    base: "./",
    resolve: {
        // Prefer TypeScript sources so a stray compiled .js copy can never shadow them.
        extensions: [".mts", ".ts", ".tsx", ".mjs", ".js", ".jsx", ".json"]
    },
    test: {
        environment: "node",
        include: ["tests/**/*.test.ts"]
    }
});
