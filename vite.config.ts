import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Vercel provides the production host at build time. It goes into the social preview tags.
process.env.VITE_SITE_HOST ??= process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "localhost";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "apple-touch-icon.png"],
      manifest: {
        id: "/",
        name: "Washi",
        short_name: "Washi",
        description: "Pictures and videos worth keeping, on boards marked with their own tape.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#e9edf4",
        theme_color: "#e9edf4",
        categories: ["lifestyle", "photo", "social"],
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        screenshots: [
          { src: "/screenshot-wide.png", sizes: "1280x800", type: "image/png", form_factor: "wide", label: "The Washi home page" },
          { src: "/screenshot-narrow.png", sizes: "780x1688", type: "image/png", form_factor: "narrow", label: "Washi on a phone" },
        ],
        shortcuts: [{ name: "Create a pin", url: "/create", icons: [{ src: "/icon-192.png", sizes: "192x192" }] }],
        share_target: { action: "/create", method: "GET", params: { title: "title", text: "text", url: "url" } },
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,woff2,svg,webp}"],
        navigateFallback: "/index.html",
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Pin pictures and avatars never change once uploaded. Videos stream from the network.
            urlPattern: ({ url, request }) =>
              request.destination === "image" && url.pathname.startsWith("/storage/v1/object/public/"),
            handler: "CacheFirst",
            options: {
              cacheName: "pictures",
              expiration: { maxEntries: 300, maxAgeSeconds: 30 * 24 * 60 * 60, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
});
