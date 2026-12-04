import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { veitThemeBoot } from "@veit/react-theme/vite";
import { defineConfig } from "vite";

// Dev: /v1/talk and /v1/health go to the voice server, the rest of /v1 to apps/api (like nginx on the Pi).
const proxy = {
  "/v1/talk": { target: "http://127.0.0.1:3020" },
  "/v1/health": { target: "http://127.0.0.1:3020" },
  "/v1": { target: "http://127.0.0.1:3022" },
};

export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
    // theme-color (Browserleiste) in beiden Darstellungen die kräftige Markenfarbe aus src/brand.css, damit die
    // hellen Systemsymbole darauf lesbar bleiben.
    veitThemeBoot({ themeColors: { light: "#6a3dd3", dark: "#6a3dd3" } }),
  ],
  resolve: {
    dedupe: ["react", "react-dom", "react-router-dom"],
  },
  server: { port: 5183, strictPort: true, proxy },
  preview: { port: 4183, strictPort: true, proxy },
});
