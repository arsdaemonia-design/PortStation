import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Only this computer can reach the dev server by default. Set PORTSTATION_LAN=1 to test
// from another device on a network you trust; Tauri sets TAURI_DEV_HOST for mobile.
const host = process.env.TAURI_DEV_HOST || (process.env.PORTSTATION_LAN === "1" ? "0.0.0.0" : "localhost");
const allowedHosts = host === "localhost" ? [] : (true as const);

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  // 1. prevent vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    host,
    port: 1420,
    strictPort: true,
    allowedHosts,
    watch: {
      // 3. tell vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
  preview: {
    host,
    port: 1420,
    strictPort: true,
    allowedHosts,
  },
});
