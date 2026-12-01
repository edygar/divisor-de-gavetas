import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import solid from "@solidjs/vite-plugin";
import { VitePWA } from "vite-plugin-pwa";
import { viteSingleFile } from "vite-plugin-singlefile";

const licenses = [
  { name: "LiberationSans-LICENSE.txt", path: new URL("./src/data/LiberationSans-LICENSE.txt", import.meta.url) },
];

function portableDownload(): Plugin {
  const filename = "editor-divisorias-modulares.html";
  const portablePath = new URL("./.portable/index.html", import.meta.url);
  return {
    name: "portable-download",
    transformIndexHtml() {
      return [
        { tag: "link", attrs: { rel: "icon", href: "./icon-192.png", type: "image/png" }, injectTo: "head" },
        { tag: "link", attrs: { rel: "apple-touch-icon", href: "./icon-192.png" }, injectTo: "head" },
      ];
    },
    configureServer(server) {
      server.middlewares.use(`/${filename}`, (_request, response) => {
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(readFileSync(portablePath));
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: filename, source: readFileSync(portablePath) });
      for (const { name, path } of licenses) this.emitFile({ type: "asset", fileName: name, source: readFileSync(path) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const portable = mode === "portable";
  return {
    base: "./",
    publicDir: portable ? false : "public",
    build: { outDir: portable ? ".portable" : "dist" },
    plugins: [
      solid(),
      ...(portable ? [{
        name: "portable-font-licenses",
        transformIndexHtml: (html: string) => html.replace("</html>", `<!--\n${licenses.map(({ path }) => readFileSync(path, "utf8")).join("\n\n")}\n-->\n</html>`),
      }, viteSingleFile()] : [
        portableDownload(),
        VitePWA({
          registerType: "autoUpdate",
          injectRegister: "script",
          includeManifestIcons: false,
          manifest: {
            id: "./",
            name: "Modular · Editor de Divisórias",
            short_name: "Modular",
            lang: "pt-PT",
            description: "Editor de divisórias modulares para impressão 3D.",
            start_url: "./",
            scope: "./",
            display: "standalone",
            background_color: "#e9ebee",
            theme_color: "#f7f8f9",
            icons: [
              { src: "icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
              { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
              { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
            ],
          },
          workbox: {
            clientsClaim: true,
            skipWaiting: true,
            globPatterns: ["**/*.{html,js,css,png,woff2,txt}"],
            navigateFallback: "index.html",
            navigateFallbackDenylist: [/\/editor-divisorias-modulares\.html$/],
            runtimeCaching: [{
              urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/npm\/openscad-wasm-prebuilt@1\.2\.0\/dist\/openscad\.js$/,
              handler: "CacheFirst",
              options: { cacheName: "modular-openscad-1.2.0", cacheableResponse: { statuses: [200] } },
            }],
          },
        }),
      ]),
    ],
  };
});
