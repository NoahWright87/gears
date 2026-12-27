import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Three static pages: the landing page at "/", the game at "/play/" and the
// designer at "/designer/".
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        play: resolve(import.meta.dirname, "play/index.html"),
        designer: resolve(import.meta.dirname, "designer/index.html"),
      },
    },
  },
});
