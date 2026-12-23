import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Fail if 5173 is taken instead of switching ports, which would break CORS.
  server: { port: 5173, strictPort: true },
});
