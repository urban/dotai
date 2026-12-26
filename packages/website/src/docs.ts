import { load } from "cheerio";
import { escapeHtml } from "./content.js";
import { layout } from "./layout.js";

type Article = import("./content.js").Article;
type Assets = import("./layout.js").Assets;

const copyIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1"/></svg>`;

const examples = (html: string) => {
  const $ = load(html, undefined, false);
  $("pre").each((_, element) => {
    const block = $(element);
    const language = block.children("code").attr("class")?.replace("language-", "") ?? "text";
    const label =
      language === "sh" ? "Terminal" : language === "text" ? "Syntax" : escapeHtml(language);
    block.attr("tabindex", "0").wrap("<figure></figure>").before(`<figcaption>${label}
  <button hidden class="copy" aria-label="Copy code">${copyIcon}</button></figcaption>`);
  });
  return $.html();
};

const turnPage = (page: Article | undefined, direction: "prev" | "next") =>
  page !== undefined
    ? `<a rel="${direction}" href="${page.href}"><small>${direction === "prev" ? "← Previous" : "Next →"}</small>${escapeHtml(page.title)}</a>`
    : "";

export const renderDocs = ({
  assets,
  pages,
  current,
}: {
  assets: Assets;
  pages: ReadonlyArray<Article>;
  current: Article;
}) => {
  const index = pages.indexOf(current);
  const links = (entries: ReadonlyArray<Article>) =>
    entries
      .map(
        (page) =>
          `<a href="${page.href}"${page === current ? ' aria-current="page"' : ""}${page.command === undefined ? "" : ` aria-label="${escapeHtml(page.title)}"`}>${escapeHtml(page.command?.name ?? page.title)}</a>`,
      )
      .join("");
  const menu = `<nav aria-label="Documentation">${Object.entries(
    Object.groupBy(pages, (page) => page.section),
  )
    .map(([section, entries]) => {
      if (current.command !== undefined && section !== current.section) {
        return `<details><summary>${escapeHtml(section)}</summary>${links(entries ?? [])}</details>`;
      }
      const groups = Object.groupBy(entries ?? [], (page) => page.command?.group ?? "");
      return (
        `<strong>${escapeHtml(section)}</strong>` +
        Object.entries(groups)
          .map(([group, items]) =>
            group === ""
              ? links(items ?? [])
              : `<details class="commands"${current.command?.group === group ? " open" : ""}><summary>dotai ${escapeHtml(group)}</summary>${links(items ?? [])}</details>`,
          )
          .join("")
      );
    })
    .join("")}</nav>`;
  const outline = `<nav aria-label="On this page">${current.headings
    .map(({ id, text }) => `<a href="#${escapeHtml(id)}">${escapeHtml(text)}</a>`)
    .join("")}</nav>`;
  return layout({
    assets,
    title: current.title,
    description: current.description,
    body: `
 <div class="frame manual">
 <div class="rail sidebar">${menu}</div>
 <div class="mobile">
 <details><summary>Browse docs</summary>${menu}</details>
 <details><summary>On this page</summary>${outline}</details>
 </div>
 <main id="main" tabindex="-1">
 <div class="category">${escapeHtml(current.section)}</div>
 <h1>${escapeHtml(current.title)}</h1>
 <div class="actions">
 <button hidden class="copy">${copyIcon} Copy Markdown</button>
 <a class="source" href="${current.href}index.md">View .md</a>
 </div>
 <article>${examples(current.html)}</article>
 <nav class="pager" aria-label="Adjacent pages">${turnPage(pages[index - 1], "prev")}${turnPage(pages[index + 1], "next")}</nav>
 </main>
 <aside class="rail outline" aria-label="Article outline"><strong>On this page</strong>${outline}</aside>
 </div>
 <div role="status"></div>`,
  });
};
