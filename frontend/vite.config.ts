/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Node provides this when Vite reads its config. API_PORT lets a second backend run beside the usual one.
declare const process: { env: Record<string, string | undefined> };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { "/api": `http://localhost:${process.env.API_PORT ?? 8000}` } },
  test: { environment: "jsdom" },
});
