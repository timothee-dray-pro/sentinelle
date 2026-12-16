import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const server = process.env.SENTINELLE_SERVER_URL ?? "http://127.0.0.1:4000";
const simulator = process.env.SENTINELLE_SIMULATOR_URL ?? "http://127.0.0.1:5001";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      // Declared before /api: in production nginx protects it with auth_request (analyst role).
      "/api/simulator": { target: simulator, rewrite: (path) => path.replace(/^\/api\/simulator/, "") },
      "/api": server,
      "/socket.io": { target: server, ws: true },
    },
  },
  build: {
    sourcemap: true,
    chunkSizeWarningLimit: 900,
  },
});
