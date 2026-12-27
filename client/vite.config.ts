import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const target = process.env.API_TARGET ?? "http://localhost:3001";

export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        allowedHosts: [".trycloudflare.com"],
        proxy: {
            "/socket.io": { target, ws: true, changeOrigin: true },
            "/media": { target, changeOrigin: true },
        },
    },
});
