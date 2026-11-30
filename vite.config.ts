import { defineConfig } from "vite";

// set by `tauri dev` when it serves to a phone or another device
const host = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.TAURI_DEV_HOST;

export default defineConfig({
  // keep Rust errors visible
  clearScreen: false,
  // public/ holds only the demo fixtures: they stay out of a build
  build: { copyPublicDir: false },
  // vitest: the .mjs files in tests/ are node --test files.
  test: { include: ["tests/**/*.test.ts"] },
  // tauri expects a fixed port: fail if it is taken
  server: {
    port: 5190,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 5191 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
