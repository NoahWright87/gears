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
        main: resolve(__dirname, "index.html"),
        play: resolve(__dirname, "play/index.html"),
        designer: resolve(__dirname, "designer/index.html"),
      },
    },
  },
});
