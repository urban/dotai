import { callbackify } from "node:util";
import { NodeFileSystem } from "@effect/platform-node";
import { Effect, FileSystem } from "effect";
import { defineConfig } from "vite";
import { article, overview } from "./src/content.js";
import { decodeCommands, reference } from "./src/reference.js";
import { renderHome } from "./src/home.js";
import { renderDocs } from "./src/docs.js";

type Assets = import("./src/layout.js").Assets;

const sections = {
  "Getting started": ["index", "installation", "first-skill", "how-it-works"],
  Guides: [
    "guides/skill-library",
    "guides/links-and-copies",
    "guides/team-context",
    "guides/reference-repositories",
    "guides/updates",
    "guides/worktrees",
    "guides/troubleshooting",
  ],
  Reference: ["reference/configuration", "reference/files-and-storage"],
};

const files = (assets: Assets) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const articles = yield* Effect.forEach(
      Object.entries(sections).flatMap(([section, names]) =>
        names.map((name) => ({ section, name })),
      ),
      ({ section, name }) =>
        fs.readFileString(`content/${name}.md`).pipe(
          Effect.map((source) =>
            article({
              href: name === "index" ? "/docs/" : `/docs/${name}/`,
              section,
              source,
            }),
          ),
        ),
    );
    const groups = yield* fs
      .readFileString("build/commands.json")
      .pipe(Effect.flatMap(decodeCommands));
    const pages = [...articles, ...reference(groups)];
    const output = new Map<string, string>([
      ["/", renderHome(assets)],
      ["/llms.txt", overview(pages)],
    ]);
    for (const family of ["inter", "jetbrains-mono"]) {
      output.set(
        `/assets/${family}-LICENSE.txt`,
        yield* fs.readFileString(`node_modules/@fontsource-variable/${family}/LICENSE`),
      );
    }
    for (const page of pages) {
      if (output.has(page.href)) {
        throw new Error(`Duplicate route ${page.href}`);
      }
      const html = renderDocs({ assets, pages, current: page });
      output.set(page.href, html);
      output.set(`${page.href}index.md`, page.source);
    }
    return output;
  }).pipe(Effect.provide(NodeFileSystem.layer), Effect.runPromise);

export default defineConfig({
  appType: "mpa",
  build: {
    rolldownOptions: {
      input: { client: "src/client.ts", style: "src/style.css", home: "src/home.css" },
      output: { entryFileNames: "[name].js", assetFileNames: "assets/[name][extname]" },
    },
  },
  plugins: [
    {
      name: "dotai-pages",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const path = request.url?.split("?")[0] ?? "";
          if (!path.endsWith("/") && !path.endsWith(".md") && path !== "/llms.txt") {
            return next();
          }
          callbackify(files)(
            {
              script: "/src/client.ts",
              stylesheet: "/src/style.css",
              homeStylesheet: "/src/home.css",
            },
            (error, output) => {
              if (error !== null) {
                return next(error);
              }
              const page = output.get(path);
              if (page === undefined) {
                return next();
              }
              const type = path.endsWith("/")
                ? "html"
                : path.endsWith(".md")
                  ? "markdown"
                  : "plain";
              response.writeHead(200, { "Content-Type": `text/${type}; charset=utf-8` });
              response.end(page);
            },
          );
        });
      },
      generateBundle() {
        return files({
          script: "/client.js",
          stylesheet: "/assets/style.css",
          homeStylesheet: "/assets/home.css",
        }).then((output) => {
          for (const [path, source] of output) {
            const fileName = path.slice(1) + (path.endsWith("/") ? "index.html" : "");
            this.emitFile({ type: "asset", fileName, source });
          }
        });
      },
    },
  ],
});
