import assert from "node:assert/strict";
import { load } from "cheerio";
import { Schema } from "effect";
import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt();
export const escapeHtml = markdown.utils.escapeHtml;

const decodeArticle = Schema.decodeUnknownSync(
  Schema.Struct({
    href: Schema.String.check(Schema.isPattern(/^\/docs\/(?:[a-z0-9-]+\/)*$/u)),
    section: Schema.NonEmptyString,
    command: Schema.optionalKey(
      Schema.Struct({ group: Schema.NonEmptyString, name: Schema.NonEmptyString }),
    ),
    title: Schema.NonEmptyString,
    description: Schema.NonEmptyString,
    headings: Schema.Array(
      Schema.Struct({ id: Schema.NonEmptyString, text: Schema.NonEmptyString }),
    ),
    source: Schema.NonEmptyString,
    html: Schema.NonEmptyString,
  }),
);
export type Article = ReturnType<typeof decodeArticle>;

export const article = (input: Pick<Article, "href" | "section" | "source" | "command">) => {
  const { href, source } = input;
  const $ = load(markdown.render(source), undefined, false);
  assert.ok(
    $("h1").length === 1 && $.root().children().first().is("h1"),
    `${href} must start with its only title`,
  );
  const title = $("h1").text();
  const description = $("h1").next("p").text();
  $("h1").remove();
  const headings = $("h2,h3")
    .toArray()
    .map((element) => {
      const text = $(element).text();
      const id = text
        .toLowerCase()
        .replaceAll(/[^a-z0-9]+/gu, "-")
        .replaceAll(/^-|-$/gu, "");
      $(element).attr("id", id);
      return { id, text };
    });
  return decodeArticle({
    ...input,
    title,
    description,
    headings,
    html: $.html(),
  });
};

export const overview = (pages: ReadonlyArray<Article>) =>
  [
    "# dotai",
    ...Object.entries(Object.groupBy(pages, (page) => page.section)).map(
      ([section, entries]) =>
        `## ${section}\n\n` +
        (entries ?? [])
          .map((page) => `- [${page.title}](${page.href}index.md) — ${page.description}`)
          .join("\n"),
    ),
  ].join("\n\n") + "\n";
