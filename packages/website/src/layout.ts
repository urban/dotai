import cli from "@urban/dotai/package.json" with { type: "json" };
import { DateTime } from "effect";
import { escapeHtml } from "./content.js";

export type Assets = {
  readonly script: string;
  readonly stylesheet: string;
  readonly homeStylesheet: string;
};
type Section = "home" | "docs";
const github = "https://github.com/urban/dotai";
const githubMark = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .7a11.6 11.6 0 0 0-3.67 22.6c.58.1.79-.25.79-.56v-2.17c-3.24.7-3.92-1.37-3.92-1.37-.52-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.17.08 1.79 1.19 1.79 1.19 1.04 1.78 2.72 1.27 3.38.97.11-.75.41-1.27.74-1.56-2.58-.3-5.29-1.29-5.29-5.74 0-1.27.45-2.3 1.2-3.12-.12-.29-.52-1.47.11-3.07 0 0 .98-.31 3.2 1.19a11.2 11.2 0 0 1 5.8 0c2.22-1.5 3.2-1.19 3.2-1.19.63 1.6.23 2.78.11 3.07.75.82 1.2 1.85 1.2 3.12 0 4.46-2.72 5.44-5.31 5.73.42.36.79 1.07.79 2.16v3.19c0 .31.21.67.8.56A11.6 11.6 0 0 0 12 .7Z"/></svg>`;
export const arrow = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13 13 3M4 3h9v9"/></svg>`;

const header = (section: Section) => `<header class="mast"><div class="frame">
 <a href="/" class="mark" aria-label="dotai home"><span>dot</span>ai</a>
 <a href="/docs/" class="docs"${section === "docs" ? ' aria-current="location"' : ""}>Docs</a>
 <div class="project">
  <a href="${github}/blob/main/docs/releases/${cli.version}.md" aria-label="v${cli.version} release notes">v${cli.version}</a>
  <a href="${github}" aria-label="GitHub">${githubMark}</a>
 </div>
 </div></header>`;

const themeOption = (name: "System" | "Light" | "Dark", icon: string) =>
  `<label title="${name}"><input type="radio" autocomplete="off" name="theme" value="${name.toLowerCase()}" aria-label="${name}">
   <svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></label>`;

const footer = `<footer><div class="frame">
 <small>© ${DateTime.getPartUtc(DateTime.nowUnsafe(), "year")} Urban Faubion</small>
 <a href="/llms.txt">llms.txt</a>
 <fieldset hidden aria-label="Theme">
  ${themeOption("System", '<rect x="2.5" y="3.5" width="19" height="13.5" rx="1.5"/><path d="M6.5 20.5h11"/>')}
  ${themeOption("Light", '<circle cx="12" cy="12" r="4.2"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>')}
  ${themeOption("Dark", '<path d="M21 15a10 10 0 0 1-12-12 9.5 9.5 0 1 0 12 12Z"/>')}
 </fieldset>
</div></footer>`;

export const layout = ({
  assets,
  section,
  title,
  description,
  body,
}: {
  assets: Assets;
  section: Section;
  title: string;
  description: string;
  body: string;
}) =>
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · dotai</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="stylesheet" href="${assets.stylesheet}">
${section === "home" ? `<link rel="stylesheet" href="${assets.homeStylesheet}">` : ""}
<script type="module" src="${assets.script}"></script></head>
<body><a class="skip" href="#main">Skip to content</a>
${header(section)}${body}
${footer}
</body></html>`;
