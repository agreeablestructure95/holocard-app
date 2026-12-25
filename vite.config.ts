import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  base: "./", // works on GitHub Pages and inside the Android app
  worker: { format: "es" },
  test: { env: { VITE_LIVE_SERVER: "https://live.test" }, exclude: ["server/node_modules/**", "node_modules/**"] },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      workbox: { globPatterns: ["**/*.{js,css,html,svg,png,webp,woff2}"], globIgnores: ["**/*cyrillic*", "**/*vietnamese*", "**/*greek*", "**/*math*"], maximumFileSizeToCacheInBytes: 3e6 },
      manifest: {
        name: "HoloCard", short_name: "HoloCard", description: "Business cards that stand up in AR.",
        display: "standalone", start_url: "./", scope: "./", background_color: "#181616", theme_color: "#181616",
        icons: [{ src: "icon-192.png", sizes: "192x192", type: "image/png" }, { src: "icon-512.png", sizes: "512x512", type: "image/png" }, { src: "icon-mask.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
      },
    }),
  ],
});
