import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the API runs on port 3000 and Vite forwards `/api` to it, so the browser sees one address,
// the same way CloudFront serves both in production. `API_PROXY_TARGET` points it at another API, such as a
// second backend started for browser tests.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: { "/api": process.env.API_PROXY_TARGET ?? "http://localhost:3000" },
  },
});
