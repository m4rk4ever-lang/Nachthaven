/** Bouwt de solo-versie: één HTML-bestand dat zonder server werkt. `npm run build:solo` */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Harbour } from "../src/components/harbour";

const bundle = await build({
  entryPoints: ["solo/main.ts"],
  bundle: true,
  write: false,
  format: "iife",
  target: "es2022",
  charset: "utf8",
  alias: { "@": path.resolve("src"), "node:crypto": path.resolve("solo/random.ts") },
});
const font = await readFile("node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2", "base64");
const parts: Record<string, string> = {
  "/*FONT*/": `@font-face{font-family:Archivo;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900;font-stretch:62% 125%}`,
  "<!--HAVEN-->": renderToStaticMarkup(createElement(Harbour)),
  "/*SCRIPT*/": bundle.outputFiles[0]!.text.replaceAll("</script", "<\\/script"),
};
let html = await readFile("solo/template.html", "utf8");
for (const [marker, value] of Object.entries(parts)) html = html.replace(marker, () => value);
await mkdir("dist", { recursive: true });
await writeFile("dist/nachthaven.html", html);
console.log(`dist/nachthaven.html, ${Math.round(html.length / 1024)} kB`);
