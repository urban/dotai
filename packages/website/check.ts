import assert from "node:assert/strict";
import { NodeFileSystem, NodeRuntime } from "@effect/platform-node";
import cli from "@urban/dotai/package.json" with { type: "json" };
import { load } from "cheerio";
import { Effect, FileSystem } from "effect";

const commandGroups = {
  registry: ["discover", "register", "list", "update", "unregister"],
  skills: ["add", "list", "refresh", "remove"],
  repos: ["init", "add", "list", "update", "link", "unlink", "delete"],
  context: ["add", "sync", "remove", "status"],
};
const pageHref = (file: string) => "/" + file.slice(0, -"index.html".length);

const check = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const files = new Set(yield* fs.readDirectory("packages/website/dist", { recursive: true }));
  const docs = Array.from(files)
    .filter((file) => file.startsWith("docs/") && file.endsWith("index.html"))
    .map(pageHref)
    .toSorted();
  const read = (path: string) => fs.readFileString(`packages/website/dist/${path}`);
  const overview = yield* read("llms.txt");
  const pages = new Map<string, Set<string>>();
  const links: Array<{ from: string; target: URL }> = [];
  for (const file of files) {
    if (!file.endsWith("index.html")) {
      continue;
    }
    const href = pageHref(file);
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
    const github = "https://github.com/urban/dotai";
    assert.deepEqual(
      $("header a")
        .toArray()
        .map((link) => [$(link).attr("href"), $(link).text().trim()]),
      [
        ["/", "dotai"],
        ["/docs/", "Docs"],
        [`${github}/blob/main/docs/releases/${cli.version}.md`, `v${cli.version}`],
        [github, ""],
      ],
      href,
    );
    assert.equal($(`header a[href="${github}"][aria-label="GitHub"] svg`).length, 1, href);
    assert.match($("footer").text(), /© \d{4} Urban Faubion/u, href);
    assert.equal($('footer:not([hidden]) a[href="/llms.txt"]').text(), "llms.txt", href);
    assert.deepEqual(
      $('footer [aria-label="Theme"][hidden] input[type="radio"]')
        .toArray()
        .map((input) => $(input).attr("aria-label")),
      ["System", "Light", "Dark"],
      href,
    );
    if (href === "/") {
      assert.equal($('main a[href="/docs/installation/"]').text().trim(), "Get started");
      assert.equal($('main a[href="/docs/reference/"]').text().trim(), "Command reference");
      assert.equal($("header [aria-current]").length, 0);
    }
    if (href.startsWith("/docs/")) {
      assert.equal($('header a[aria-current="location"][href="/docs/"]').length, 1, href);
      const menus = $('nav[aria-label="Documentation"]');
      assert.equal(menus.length, 2, href);
      menus.each((_, menu) => {
        const groups = $(menu).children("details[open]");
        assert.equal($(menu).find("details details").length, 0, href);
        assert.deepEqual(
          groups
            .children("summary")
            .toArray()
            .map((heading) => $(heading).text()),
          [
            "Getting started",
            "Guides",
            "Reference",
            ...Object.keys(commandGroups).map((group) => `dotai ${group}`),
          ],
          href,
        );
        const entries = groups.children("a");
        assert.deepEqual(
          entries
            .toArray()
            .map((link) => $(link).attr("href") ?? "")
            .toSorted(),
          docs,
          href,
        );
        const current = entries.filter('[aria-current="page"]');
        assert.equal(current.length, 1, href);
        assert.equal(current.attr("href"), href);
        assert.equal(current.attr("aria-label") ?? current.text(), $("main h1").text(), href);
      });
      if (href.startsWith("/docs/guides/")) {
        assert.ok(
          $("article a")
            .toArray()
            .some((link) =>
              /^\/docs\/reference\/[^/]+\/[^/]+\/$/u.test($(link).attr("href") ?? ""),
            ),
          `Missing command link on ${href}`,
        );
      }
      const md = `${href}index.md`;
      assert.ok(overview.includes(`](${md})`), `Missing ${md} in llms.txt`);
      assert.ok(
        (yield* read(md.slice(1))).startsWith(`# ${$("main h1").text()}\n`),
        `Mismatched ${md}`,
      );
    }
  }
  const reference = load(yield* read("docs/reference/index.html"));
  for (const [group, commands] of Object.entries(commandGroups)) {
    for (const command of commands) {
      const href = `/docs/reference/${group}/${command}/`;
      const title = `dotai ${group} ${command}`;
      assert.equal(reference(`article a[href="${href}"]`).text(), title);
      const $ = load(yield* read(href.slice(1) + "index.html"));
      assert.equal($("main h1").text(), title);
      assert.ok($("article #examples").nextAll("figure").text().includes(title), href);
      assert.ok($("article").text().includes("--help, -h"), href);
      assert.ok(!$("article").text().includes("--wizard"), href);
    }
  }
  const add = load(yield* read("docs/reference/skills/add/index.html"));
  assert.equal(
    add("article pre code").first().text().trim(),
    "dotai skills add [flags] [<name...>]",
  );
  assert.ok(add("#inherited-flags").next().text().includes("--global"));
  assert.ok(add("#local-flags").next().text().includes("--copy"));
  assert.ok(add("article").text().includes("dotai skills add beta --copy --non-interactive"));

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
