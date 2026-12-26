import assert from "node:assert/strict";
import { NodeFileSystem, NodeRuntime } from "@effect/platform-node";
import { load } from "cheerio";
import { Effect, FileSystem } from "effect";

const check = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const files = new Set(yield* fs.readDirectory("packages/website/dist", { recursive: true }));
  const read = (path: string) => fs.readFileString(`packages/website/dist/${path}`);
  const overview = yield* read("llms.txt");
  const pages = new Map<string, Set<string>>();
  const links: Array<{ from: string; target: URL }> = [];
  for (const file of files) {
    if (!file.endsWith("index.html")) {
      continue;
    }
    const href = "/" + file.slice(0, -"index.html".length);
    const $ = load(yield* read(file));
    assert.equal($("main h1").length, 1, href);
    const ids = $("[id]")
      .toArray()
      .map((element) => $(element).attr("id") ?? "");
    assert.equal(ids.length, new Set(ids).size, `Duplicate id on ${href}`);
    pages.set(href, new Set(ids));
    $("[href],[src]").each((_, element) => {
      const ref = $(element).attr("href") ?? $(element).attr("src") ?? "";
      const target = new URL(ref, `https://dotai.invalid${href}`);
      if (target.origin === "https://dotai.invalid") {
        links.push({ from: href, target });
      }
    });
    if (href.startsWith("/docs/")) {
      const md = `${href}index.md`;
      assert.ok(overview.includes(`](${md})`), `Missing ${md} in llms.txt`);
      assert.ok(
        (yield* read(md.slice(1))).startsWith(`# ${$("main h1").text()}\n`),
        `Mismatched ${md}`,
      );
    }
  }
  for (const path of [
    "/",
    "/docs/",
    "/docs/installation/",
    "/docs/first-skill/",
    "/docs/how-it-works/",
  ]) {
    assert.ok(pages.has(path), `Missing ${path}`);
  }
  for (const {
    from,
    target: { pathname, hash },
  } of links) {
    assert.ok(
      files.has(pathname.slice(1)) || pages.has(pathname),
      `Broken link ${pathname} from ${from}`,
    );
    if (hash !== "" && pages.has(pathname)) {
      assert.ok(
        pages.get(pathname)?.has(hash.slice(1)),
        `Missing anchor ${pathname}${hash} from ${from}`,
      );
    }
  }
});

NodeRuntime.runMain(check.pipe(Effect.provide(NodeFileSystem.layer)));
