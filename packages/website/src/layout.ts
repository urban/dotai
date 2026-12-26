import { escapeHtml } from "./content.js";

export type Assets = {
  readonly script: string;
  readonly stylesheet: string;
  readonly homeStylesheet: string;
};
type Section = "home" | "docs";
const github = "https://github.com/urban/dotai";
const docsMark = `<svg viewBox="0 0 58 30" aria-hidden="true"><circle cx="5" cy="24" r="4" fill="var(--accent)"/><path fill="currentColor" d="M33 7h7v21h-7v-2a11 11 0 1 1 0-17zM27 12a5.5 5.5 0 1 0 .1 11A5.5 5.5 0 1 0 27 12M45 7h7v21h-7z" fill-rule="evenodd"/><circle cx="48.5" cy="3" r="3" fill="currentColor"/></svg>`;
const homeMark = `<svg viewBox="0 0 48 30" aria-hidden="true"><circle cx="3.5" cy="25" r="3.5" fill="var(--accent)"/><g stroke="currentColor" stroke-width="3.3" stroke-linecap="butt"><circle cx="21.5" cy="18.5" r="9"/><path d="M30.5 8v20M40 8v20"/></g><circle cx="40" cy="3" r="2.1" fill="currentColor"/></svg>`;
const mark = (section: Section) =>
  `<a href="/" class="mark" aria-label="dotai home">${section === "home" ? homeMark : docsMark}</a>`;
export const arrow = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13 13 3M4 3h9v9"/></svg>`;

const header = (section: Section) => `<header class="mast"><div class="frame">
 ${mark(section)}<a href="/docs/" class="docs"${section === "docs" ? ' aria-current="location"' : ""}>Docs</a>
 <a class="github" href="${github}">GitHub ${arrow}</a>
 <button hidden id="theme" aria-label="Toggle dark mode"><svg viewBox="0 0 24 24" aria-hidden="true">
 <path class="moon" d="M21 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10Z"/>
 <g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></g>
 </svg></button>
 </div></header>`;

const utilities = `<a href="/llms.txt">llms.txt</a><a href="${github}/releases">Releases</a>`;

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
<footer><div class="frame">${section === "home" ? utilities : `${mark(section)}<a href="/docs/">Docs</a>${utilities}<a href="${github}">GitHub</a>`}</div></footer>
</body></html>`;
