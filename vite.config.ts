import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const rawBase = env.SANDBOX_BASE_URL?.trim();
  const apiKey = env.API_KEY?.trim();

  let parsedBase: URL | null = null;
  if (rawBase) {
    try {
      parsedBase = new URL(rawBase);
    } catch {
      console.warn(
        `[vite] SANDBOX_BASE_URL tidak valid: "${rawBase}". Periksa kembali isi .env.`,
      );
    }
  }

  if (!parsedBase) {
    const message =
      "[vite] SANDBOX_BASE_URL wajib diisi di .env. Salin .env.example menjadi .env lalu sesuaikan nilainya.";
    if (command === "serve") throw new Error(message);
    console.warn(`${message} Proxy /api dinonaktifkan untuk build.`);
  }

  if (!apiKey) {
    console.warn(
      "[vite] API_KEY kosong. Salin .env.example ke .env dan isi API key sandbox.",
    );
  }

  const basePath = parsedBase?.pathname.replace(/\/+$/, "") ?? "";

  return {
    plugins: [react()],

    server: {
      ...(parsedBase
        ? {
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
          }
        : {}),
    },
  };
});
