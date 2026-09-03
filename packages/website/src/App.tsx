const githubUrl = "https://github.com/urban/dotai";

const capabilities = [
  {
    eyebrow: "Skills",
    title: "Install what an agent needs",
    body: "Discover skills, choose the useful ones, and install their dependencies into local or global .agents/skills directories.",
    detail: "discover · install · update · uninstall",
  },
  {
    eyebrow: "Context",
    title: "Synchronize the complete set",
    body: "Keep project guidance under .agents/context/project-skills and maintain its ownership registry and AGENTS.md routes together.",
    detail: "sync · status · drift reporting",
  },
  {
    eyebrow: "References",
    title: "Keep source close at hand",
    body: "Manage reference repository checkouts globally, then link the ones a project needs under its local .dotai/repos directory.",
    detail: "init · add · list · update · link",
  },
] as const;

const workflow = [
  {
    number: "01",
    title: "Point to a source",
    body: "Use a local directory, file URL, GitHub or GitLab shorthand, SSH source, or Git URL.",
  },
  {
    number: "02",
    title: "Choose deliberately",
    body: "Select skills interactively, or name exactly what should be installed from the command line.",
  },
  {
    number: "03",
    title: "Record provenance",
    body: "dotai stores source and dependency information in its lock file so later updates know where to look.",
  },
  {
    number: "04",
    title: "Review change",
    body: "Project-context synchronization previews additions, replacements, retained items, and deletions before writing.",
  },
] as const;

const sources = ["Local paths", "file:// URLs", "GitHub", "GitLab", "SSH", "Git URLs"] as const;

export const App = () => (
  <>
    <header className="site-header">
      <a className="brand" href="#top" aria-label="dotai home">
        <span className="brand-mark" aria-hidden="true">
          •
        </span>
        dotai
      </a>
      <nav className="site-nav" aria-label="Primary navigation">
        <a href="#capabilities">Capabilities</a>
        <a href="#workflow">Workflow</a>
        <a href="#start">Get started</a>
      </nav>
      <a className="header-link" href={githubUrl}>
        GitHub <span aria-hidden="true">↗</span>
      </a>
    </header>

    <main id="top">
      <section className="hero section-shell" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="kicker">
            <span className="status-dot" aria-hidden="true" /> Bun 1.4+ · Effect v4
          </p>
          <h1 id="hero-title">
            Give coding agents a <em>better working set.</em>
          </h1>
          <p className="hero-summary">
            dotai is a command-line tool for installing reusable agent skills and synchronizing
            complete project context from local or Git-backed sources.
          </p>
          <div className="hero-actions">
            <a className="button button-primary" href="#start">
              Get started <span aria-hidden="true">↓</span>
            </a>
            <a className="button button-secondary" href={`${githubUrl}#readme`}>
              Read the documentation
            </a>
          </div>
        </div>

        <div className="terminal-wrap" aria-label="Example dotai commands">
          <div className="terminal-bar">
            <div className="terminal-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <span>~/your-project</span>
            <span className="terminal-state">ready</span>
          </div>
          <div className="terminal-body">
            <p className="terminal-caption">Discover a source</p>
            <code>
              <span className="prompt">$</span> dotai skills discover ./skills-source
            </code>
            <p className="terminal-caption">Install a selected set</p>
            <code>
              <span className="prompt">$</span> dotai skills install ./skills-source alpha beta
            </code>
            <p className="terminal-caption">Synchronize project context</p>
            <code>
              <span className="prompt">$</span> dotai context sync --source ./skills-source
            </code>
            <div className="terminal-cursor" aria-hidden="true">
              <span className="prompt">$</span> <span />
            </div>
          </div>
        </div>
      </section>

      <section className="source-strip" aria-label="Supported source types">
        <span className="source-label">Source it from</span>
        <div className="source-list">
          {sources.map((source) => (
            <span key={source}>{source}</span>
          ))}
        </div>
      </section>

      <section
        className="section-shell capabilities"
        id="capabilities"
        aria-labelledby="capabilities-title"
      >
        <div className="section-heading">
          <p className="eyebrow">One CLI, distinct lifecycles</p>
          <h2 id="capabilities-title">Own the inputs to agent work.</h2>
          <p>
            Skills, tracked project context, and reference repositories stay separate, each with an
            interface shaped around what it manages.
          </p>
        </div>

        <div className="capability-grid">
          {capabilities.map((capability, index) => (
            <article className="capability-card" key={capability.eyebrow}>
              <div className="card-index" aria-hidden="true">
                0{index + 1}
              </div>
              <p className="card-eyebrow">{capability.eyebrow}</p>
              <h3>{capability.title}</h3>
              <p>{capability.body}</p>
              <div className="card-detail">{capability.detail}</div>
            </article>
          ))}
        </div>
      </section>

      <section className="workflow-section" id="workflow" aria-labelledby="workflow-title">
        <div className="section-shell workflow-shell">
          <div className="workflow-intro">
            <p className="eyebrow light">An inspectable workflow</p>
            <h2 id="workflow-title">From source to working context.</h2>
            <p>
              dotai keeps selection explicit and records the information it needs to update what was
              installed later.
            </p>
          </div>

          <ol className="workflow-list">
            {workflow.map((step) => (
              <li key={step.number}>
                <span className="step-number">{step.number}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section-shell safety" aria-labelledby="safety-title">
        <div className="safety-visual" aria-hidden="true">
          <div className="path-card path-card-main">
            <span>tracked context</span>
            <strong>.agents/context/</strong>
          </div>
          <div className="path-card path-card-top">
            <span>provenance</span>
            <strong>dotai-lock.json</strong>
          </div>
          <div className="path-card path-card-bottom">
            <span>routing</span>
            <strong>AGENTS.md</strong>
          </div>
          <div className="connector connector-one" />
          <div className="connector connector-two" />
        </div>

        <div className="safety-copy">
          <p className="eyebrow">Reviewable by design</p>
          <h2 id="safety-title">Project context stays visible in Git.</h2>
          <p>
            Synchronization owns only its marked routing section, registry, and managed toolbox
            directories. Unrelated files and ordinary skill installations remain outside that
            boundary.
          </p>
          <ul>
            <li>Preview planned changes before confirmation</li>
            <li>Decline or quit without writing</li>
            <li>Inspect source availability and local drift with status</li>
          </ul>
        </div>
      </section>

      <section className="start-section" id="start" aria-labelledby="start-title">
        <div className="section-shell start-shell">
          <div>
            <p className="eyebrow">Start from a checkout</p>
            <h2 id="start-title">See what dotai can manage.</h2>
            <p>Install dependencies with Bun, then open the CLI help from the monorepo root.</p>
          </div>
          <div className="install-command">
            <code>bun install</code>
            <code>bun run cli -- --help</code>
          </div>
          <a className="button button-dark" href={githubUrl}>
            View the repository <span aria-hidden="true">↗</span>
          </a>
        </div>
      </section>
    </main>

    <footer className="site-footer">
      <a className="brand brand-footer" href="#top">
        <span className="brand-mark" aria-hidden="true">
          •
        </span>
        dotai
      </a>
      <p>Skills and project context for coding agents.</p>
      <a href={githubUrl}>GitHub ↗</a>
    </footer>
  </>
);
