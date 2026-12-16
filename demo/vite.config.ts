import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// base "./"：构建产物用相对路径引用资源，
// 这样既能部署在 GitHub Pages 的项目子路径
// （https://anna-sap.github.io/NotebookImmersiveAudioShop/），
// 也能直接用任意静态服务器打开 dist/。
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
});
