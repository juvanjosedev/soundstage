import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

// Caminho do site dentro do domínio. No GitHub Pages é "/nome-do-repositorio/".
const base = process.env.BASE_PATH ?? "/";

/** Gera o manifest.json com os caminhos prefixados pelo `base`. */
function manifest(): Plugin {
  const build = () => {
    const data = JSON.parse(readFileSync(resolve(import.meta.dirname, "manifest.json"), "utf8"));
    data.action.icon = base + data.action.icon;
    data.action.popover = base + data.action.popover;
    data.background_url = base + data.background_url;
    data.icon = base + data.icon;
    return JSON.stringify(data, null, 2);
  };
  return {
    name: "obr-manifest",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split("?")[0] !== base + "manifest.json") return next();
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.end(build());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.json", source: build() });
    },
  };
}

export default defineConfig({
  base,
  plugins: [manifest()],
  server: { cors: true },
  build: {
    rollupOptions: {
      input: ["index.html", "background.html", "demo.html"].map((f) => resolve(import.meta.dirname, f)),
    },
  },
});
