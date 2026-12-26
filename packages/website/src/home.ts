import { github, layout } from "./layout.js";

type Assets = import("./layout.js").Assets;

const arrow = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>`;
const githubMark = `<svg class="github-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .7a11.6 11.6 0 0 0-3.67 22.6c.58.1.79-.25.79-.56v-2.17c-3.24.7-3.92-1.37-3.92-1.37-.52-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.17.08 1.79 1.19 1.79 1.19 1.04 1.78 2.72 1.27 3.38.97.11-.75.41-1.27.74-1.56-2.58-.3-5.29-1.29-5.29-5.74 0-1.27.45-2.3 1.2-3.12-.12-.29-.52-1.47.11-3.07 0 0 .98-.31 3.2 1.19a11.2 11.2 0 0 1 5.8 0c2.22-1.5 3.2-1.19 3.2-1.19.63 1.6.23 2.78.11 3.07.75.82 1.2 1.85 1.2 3.12 0 4.46-2.72 5.44-5.31 5.73.42.36.79 1.07.79 2.16v3.19c0 .31.21.67.8.56A11.6 11.6 0 0 0 12 .7Z"/></svg>`;

// Excerpts from the first-skill walkthrough, with the sample project named storefront.
const terminal = `
<figure class="terminal">
  <figcaption><span aria-hidden="true"></span>~/work/storefront</figcaption>
  <p><code>dotai registry register ../my-skills code-review</code>
  <samp><b>✓</b> code-review &nbsp; <b>Registered</b></samp></p>
  <p><code>dotai skills add code-review</code>
  <samp><b>✓</b> code-review &nbsp; <b>Linked</b></samp></p>
  <p><code>dotai skills list</code>
  <samp>&nbsp; code-review &nbsp; Linked &nbsp; <b>Current</b></samp></p>
  <span aria-hidden="true" class="cursor"></span>
</figure>`;

const projects = `
<div class="projects">
  <div class="library">
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path fill="var(--wash)" d="M6 64l44-23 44 23v7L50 94 6 71z"/>
      <path d="M6 64l44 23 44-23M50 87v7"/>
      <path fill="var(--wash)" d="M6 46l44-23 44 23v7L50 76 6 53z"/>
      <path d="M6 46l44 23 44-23M50 69v7"/>
      <path fill="var(--accent)" d="M6 28 50 5l44 23v7L50 58 6 35z"/>
      <path fill="var(--paper)" d="M6 28 50 5l44 23-44 23z"/>
      <path stroke-width="3" d="m44 21-15 2 5 8m22 4 15-2-5-8m-19 11 6-16"/>
    </svg>
    <strong>code-review</strong>
    Local library
  </div>
  <svg class="branches" viewBox="0 0 140 200" preserveAspectRatio="none" aria-hidden="true">
    <path vector-effect="non-scaling-stroke" d="M4 100h132M36 100C84 100 56 4 104 4h32M36 100c48 0 20 96 68 96h32"/>
    <path vector-effect="non-scaling-stroke" stroke-width="8" d="M4 100h0M136 4h0M136 100h0M136 196h0"/>
  </svg>
  <ul>
    <li>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 15l6-6M8 10l-3 3a4.25 4.25 0 0 0 6 6l3-3m-4-8 3-3a4.25 4.25 0 0 1 6 6l-3 3"/></svg>
      <div><strong>Storefront</strong> <span>Linked</span><p>Local edits appear immediately.</p></div>
    </li>
    <li>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2"/></svg>
      <div><strong>Payments</strong> <span>Copied</span><p>Refresh the copy when you’re ready.</p></div>
    </li>
    <li>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M6 8v8m12-7c0 6-12 2-12 7"/></svg>
      <div><strong>Team app</strong> <span>Tracked in Git</span><p>Sync, review and commit the change.</p></div>
    </li>
  </ul>
</div>`;

const guides: ReadonlyArray<readonly [command: string, path: string, title: string, text: string]> =
  [
    [
      "registry",
      "skill-library",
      "Build a library",
      "Register skills from local folders or Git repositories.",
    ],
    [
      "skills",
      "links-and-copies",
      "Choose project skills",
      "Link a skill for live edits or keep an independent copy.",
    ],
    [
      "context",
      "team-context",
      "Share team guidance",
      "Commit instructions with your code and point agents to them in AGENTS.md.",
    ],
    [
      "repos",
      "reference-repositories",
      "Keep references local",
      "Clone a repository once and link it into any project that needs a local reference.",
    ],
  ];

export const renderHome = (assets: Assets) =>
  layout({
    assets,
    section: "home",
    title: "One skill library for all your projects",
    description:
      "Use the dotai CLI to manage agent skills, share team guidance and reuse reference repositories across projects.",
    body: `
<main class="home" id="main" tabindex="-1">
  <div class="hero frame">
    <div>
      <h1>One skill library<br> for <span>all your projects.</span></h1>
      <p>dotai is a command-line tool for managing AI agent skills. Register a skill once, reuse it across projects and share it with your team through Git.</p>
      <div class="cta">
        <a class="primary" href="/docs/installation/">Get started ${arrow}</a>
        <a href="${github}">${githubMark} View on GitHub</a>
      </div>
    </div>
    ${terminal}
  </div>
  <section class="example">
    <div class="frame">
      <div>
        <h2>One edit, three projects.</h2>
        <p>Update your local <code>code-review</code> skill to flag missing tests. Choose when each project gets the change.</p>
        <a class="more" href="/docs/guides/updates/">Follow the update ${arrow}</a>
      </div>
      ${projects}
    </div>
  </section>
  <section class="guides frame">
    <h2>Explore the CLI</h2>
    <div>${guides
      .map(
        ([command, path, title, text]) => `
      <a href="/docs/guides/${path}/">
        <span>dotai ${command}</span>
        <h3>${title} ${arrow}</h3>
        <p>${text}</p>
      </a>`,
      )
      .join("")}
    </div>
  </section>
  <section class="start frame">
    <h2>Try it in a sample project.</h2>
    <div class="cta">
      <a class="primary" href="/docs/first-skill/">Create your first skill ${arrow}</a>
      <a href="/docs/reference/">Command reference</a>
    </div>
  </section>
</main>`,
  });
