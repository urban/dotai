import { arrow, layout } from "./layout.js";

type Assets = import("./layout.js").Assets;

const description = "Register skills once with the dotai\u00a0CLI and reuse them across projects.";

export const renderHome = (assets: Assets) =>
  layout({
    assets,
    section: "home",
    title: "One library for agent skills",
    description,
    body: `
<main class="home frame" id="main" tabindex="-1">
  <div>
    <h1>One library for<br> agent skills.</h1>
    <p>${description}</p>
    <div class="cta">
      <a class="primary" href="/docs/installation/">Get started ${arrow}</a>
      <a href="/docs/reference/">Command reference</a>
    </div>
  </div>
  <img src="/skill-library.svg" width="680" height="600" alt="">
</main>`,
  });
