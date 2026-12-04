import { defineConfig } from "vite";

// O site é estático e abre de qualquer pasta (base relativa); a página fica em app/.
export default defineConfig({
  root: "app",
  base: "./",
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022" },
  worker: { format: "es" },
});
