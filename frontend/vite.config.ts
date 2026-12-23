import { defineConfig, type Plugin } from "vite";
import { copyFileSync, mkdirSync } from "node:fs";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// Publish HTML entry pages for known routes on static hosts. The catch-all
// rewrite in Render remains useful for any future or unknown routes.
function staticRoutePages(): Plugin {
  const routes = ["login", "admin/login", "dashboard", "map", "sos", "dispatch", "demo", "vehicle-crash"];
  return {
    name: "static-route-pages",
    apply: "build",
    writeBundle({ dir }) {
      if (!dir) return;
      for (const route of routes) {
        const destination = path.join(dir, route);
        mkdirSync(destination, { recursive: true });
        copyFileSync(path.join(dir, "index.html"), path.join(destination, "index.html"));
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), staticRoutePages(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
