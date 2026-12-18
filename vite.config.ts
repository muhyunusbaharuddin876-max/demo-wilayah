import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const FALLBACK_SANDBOX = "https://sandbox-api.hispatial.id/v1";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const rawBase = env.SANDBOX_BASE_URL?.trim() || FALLBACK_SANDBOX;
  let parsedBase: URL;
  try {
    parsedBase = new URL(rawBase);
  } catch {
    console.warn(
      `[vite] SANDBOX_BASE_URL tidak valid (${rawBase}); memakai ${FALLBACK_SANDBOX}`,
    );
    parsedBase = new URL(FALLBACK_SANDBOX);
  }

  const basePath = parsedBase.pathname.replace(/\/+$/, "");
  const apiKey = env.API_KEY?.trim();
  if (!apiKey) {
    console.warn(
      "[vite] API_KEY kosong. Salin .env.example ke .env dan isi API key sandbox.",
    );
  }

  return {
    plugins: [react()],

    server: {
      proxy: {
        "/api": {
          target: parsedBase.origin,
          changeOrigin: true,
          secure: true,
          // Path base (mis. /v1) dari SANDBOX_BASE_URL dipertahankan:
          // /api/regions -> https://sandbox-api.hispatial.id/v1/regions
          rewrite: (path) => `${basePath}${path.replace(/^\/api/, "")}`,
          configure: (proxy) => {
            proxy.on("proxyReq", (proxyReq) => {
              if (apiKey) proxyReq.setHeader("X-API-Key", apiKey);
            });
            proxy.on("error", (error) => {
              console.error("[vite proxy /api]", error.message);
            });
          },
        },
      },
    },
  };
});
