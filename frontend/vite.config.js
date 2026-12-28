import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// 5201 هو العنوان المكتوب في CLIENT_URL و ALLOWED_ORIGINS في الباك
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5201, strictPort: true },
});
