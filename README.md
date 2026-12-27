# dotai

CLI for managing reusable AI agent skills, project guidance, and reference repositories.

[Website](https://dotai.urbanfaubion.com/) · [Documentation](https://dotai.urbanfaubion.com/docs/)

`dotai` gives you a personal skill library that you can use across projects. Register
skills from local directories or Git, activate them as live links or independent
copies, and share selected guidance with your team through Git-tracked context and
`AGENTS.md` routing. Clone reference repositories once and link them into the
projects where your agents need them.

## Install

`dotai` runs on Node.js 24 or later. Use Git and pnpm to build and link the
CLI from a checkout. Git is also required for Git-backed sources and reference
repositories. Managed storage supports macOS and Linux local disks.

Run `pnpm bin -g` to find pnpm’s global bin directory. If it isn’t on your
`PATH`, run `pnpm setup` and open a new terminal. For scripts, make sure the
same directory is on the `PATH` your scripts inherit.

Clone the repository or start at `pnpm install` from an existing checkout.

```sh
git clone https://github.com/urban/dotai.git
cd dotai
pnpm install --frozen-lockfile
pnpm build
pnpm add --global "link:$PWD/packages/cli"
```

From any other directory, check that `command -v dotai` points to `dotai` in
the directory printed by `pnpm bin -g`.

```sh
command -v dotai
dotai --version
dotai --help
```

If an older installation still runs, use `type -a dotai` to locate it and
remove only the obsolete `dotai` link. Open a new terminal and check again.

pnpm links the command to the compiled JavaScript in this checkout. Keep the
checkout in place and run `pnpm build` after source changes. If you move the
checkout, rerun the link command from its new root.

## Local Development

Use the pnpm version pinned in `package.json`. The full gate and pre-commit
hook require [Maple Local](https://maple.dev/docs/local-mode/) on your `PATH`
and permission to listen on loopback. CI pins Maple 0.6.4. With Homebrew,
run `brew install Makisuo/tap/maple`. Ordinary CLI use requires no Maple setup.

From the repository root, run

```sh
pnpm install --frozen-lockfile
pnpm run cli --help
pnpm check
```

`pnpm check` runs the source guard, lint probes, formatting, type-aware
Cloudflare and Effect linting, the TypeScript build, TSRS type checks,
Vitest, website checks, trace checks and distribution verification. Run
`pnpm run check:diagnostics` to verify that the presets reject dropped Effects,
missing services, lost promises, unsafe assignments and loose equality in
source and test files. It also verifies that Oxlint rejects assertion-free
tests using imported `it.effect` and its `platformIt.effect` alias. Vitest
requires a runtime assertion in every test, including those registered
through `layer` callbacks that Oxlint misses. Keep standalone `expectTypeOf`
checks at module scope so TSRS verifies them without counting a runtime test.

Run `pnpm run check:static-analysis` to check package boundaries in authored
JavaScript and TypeScript, including tests, fixtures, scripts and configuration.
The guard reads static imports, re-exports, `import()` types and literal dynamic
imports. It normalizes relative paths without following symlinks. Computed
module names are outside this check.

Keep production imports within the package's `src/` or use declared
`dependencies`. Tests and tooling can also use their own `devDependencies`.
Use public workspace exports for package imports, including self-references.
Core source uses Effect contracts and leaves Node services to the CLI.
`pnpm run check:diagnostics` exercises rejected and corrected imports.

The distribution check installs the two tarballs in temporary projects and
exercises their public interfaces. It may fetch missing dependency metadata.
Review automatic fixes before committing. CI rejects uncommitted repairs.

Use `pnpm run test:watch` while working on tests. To enable the pre-commit
check, inspect any existing hooks and run `pnpm run hooks:install`. Lefthook
stages fixes on paths already staged and stops on conflicts with local edits.

### Documentation website

Run `pnpm website:dev` and open `/docs/` at the printed local URL. Refresh after
editing an article. Run `pnpm website:build` to generate the static site in
`packages/website/dist/`. Serve that directory at the site root with directory
indexes enabled. `pnpm check:website` rebuilds and checks internal links, anchors
and Markdown companions.

Write articles in [content](packages/website/content/) with one plain-text title,
an opening paragraph and distinct section headings. Add each article to the
ordered list in [vite.config.ts](packages/website/vite.config.ts). The same
source supplies HTML, a neighboring `index.md` and an entry in `/llms.txt`.

The root website commands rebuild the CLI and [extract command metadata](packages/cli/tools/command-reference.ts)
for `/docs/reference/`. Restart the dev server after changing CLI declarations.
Keep practical advice and any missing examples in [command notes](packages/website/src/command-notes.ts).

### Local traces

`pnpm run check:maple` runs the compiled CLI in disposable homes and projects.
It checks 36 cases in raw OTLP and repeats them against a fresh offline Maple
instance. It checks span timing and parentage, verifies each stored trace by ID,
reports span IDs and statuses, checks for leaked fixture data and removes the
temporary store.

| CLI operation                                             | Expected spans for one successful change                                                                                           |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `context status`                                          | `ProjectContext.status` with `ProjectContextState.read`                                                                            |
| `context add`, `sync`, `remove`                           | `ProjectContext.add`, `ProjectContext.sync` or `ProjectContext.remove` with `ProjectContextState.apply`                            |
| `repos init`                                              | `Repos.init` with `ReposDirectory.create`                                                                                          |
| `repos add`                                               | `Repos.add` with `Git.clone` for a new checkout or `Git.pull` for an existing one                                                  |
| `repos update`                                            | `Repos.update` with `RepositoryUpdates.run`                                                                                        |
| `repos link`, `unlink`, `delete`                          | `Repos.link`, `Repos.unlink` or `Repos.delete` with `RepoLinkRegistry.save` when the saved links change                            |
| `registry register`, `update`, `unregister`               | `Registry.register`, `Registry.update` or `Registry.unregister` with `RegistryStore.save`                                          |
| `skills list`                                             | `Skills.list` with `RegistryStore.save` when a verified project move is recorded                                                   |
| `skills add`, `refresh`, `remove`, `remove --all-targets` | `Skills.add`, `Skills.refresh`, `Skills.remove` or `Skills.removeAllTargets` with `ActivationTarget.save` and `RegistryStore.save` |

Context mutation spans start after confirmation and end after application.
The check runs the compiled command with a test selection and confirmation
service. Editing `AGENTS.md` after preview must block the change and produce
an `Error` on both spans. A fresh preview can then succeed.

Repository checks use only local Git remotes. A service failure produces an
`Error` span. The CLI reports the problem on stderr and exits with status 1.
A completed update batch can include skipped checkouts. The check verifies
a fast-forward, a refused dirty deletion and cleanup of a registered link.

Each save gets a child span. A refusal before a save has no save span.
For a moved project, the check simulates a denied filesystem rename during
`skills list`. Both `Skills.list` and `RegistryStore.save` must show `Error`.
A fresh process records and announces the move, then removal across targets
uses the new location.

The check also denies a project manifest write after copying a skill. It
expects an `Error` on both `Skills.add` and `ActivationTarget.save` and checks
that a restart preserves the unrecorded copy. It then backs up local edits,
recovers a missing copy and verifies that unregistering protects active links.

To inspect your own run, start an in-memory store on an unused loopback port.

```sh
MAPLE_TELEMETRY=off maple start --offline --in-memory --host 127.0.0.1 --port 14318
```

In another terminal, run

```sh
DOTAI_MAPLE_PORT=14318 pnpm run cli context status .
export MAPLE_TELEMETRY=off MAPLE_LOCAL_URL=http://127.0.0.1:14318
maple traces --local --service dotai --span-name ProjectContext.status
maple trace --local TRACE_ID
```

Replace `TRACE_ID` with a returned ID. Look for `ProjectContextState.read`
under `ProjectContext.status`. Both spans show `Unset` on success and `Error`
when the target is a file. Press Ctrl-C in the first terminal to stop Maple.

Tracing is off by default. Set `DOTAI_MAPLE_PORT` only for the invocation you
want to inspect. The CLI sends service metadata, operation names, timing, IDs
and status codes to `127.0.0.1`. It excludes paths, skill and repository names,
Git URLs, registry and target identifiers, span attributes, exception text,
links and ambient OpenTelemetry resource attributes. Unset the variable to
stop exporting. Normal terminal output can still contain project paths.

## Usage

The four command groups cover separate workflows:

| Command          | Purpose                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `dotai registry` | Discover, register, inspect, update, and unregister skills in your personal library.          |
| `dotai skills`   | Activate registered skills in a project or globally, refresh copies, and remove activations.  |
| `dotai context`  | Add, selectively update, inspect, and remove copied project guidance with `AGENTS.md` routes. |
| `dotai repos`    | Clone, update, link, unlink, and delete shared reference repositories.                        |

Run `dotai <command> --help` or `dotai <command> <subcommand> --help` for arguments
and options.

### Register and activate skills

A skill is a directory containing `SKILL.md`, with any supporting scripts,
references, or assets inside that directory. For example:

```text
my-skills/
  skills/
    code-review/
      SKILL.md
```

```markdown
---
name: code-review
description: Review code changes for correctness and missing tests.
---

Review the change and its surrounding code. Report actionable findings with file
references, and explain when no actionable findings remain.
```

From the project where you want to use it:

```sh
dotai registry discover ~/work/my-skills
dotai registry register ~/work/my-skills code-review
dotai skills add code-review
dotai skills list
```

Registration adds a skill to your per-user library without activating it anywhere.
`skills add` takes registered names and defaults to a live link under
`.agents/skills/`. Edits to a local source are immediately visible through linked
projects; an agent may need to reload its instructions.

Use `dotai registry list --verbose` to inspect sources and fingerprints or
`dotai skills list --verbose` to see where active skills come from. For tracked
guidance, `dotai context status --verbose` shows installed and available versions.
See [CLI design](./DESIGN.md) for the output and interaction conventions.

Choose how each project receives a skill:

```sh
# Use a live link in another existing project.
dotai skills add code-review --target ../another-project

# Keep an independent snapshot in an existing project.
dotai skills add code-review --copy --target ../stable-project

# Make the skill available globally.
dotai skills add code-review --global
```

Copies stay unchanged until `skills refresh`. For a managed Git source,
`registry update` fetches upstream changes; linked projects then reach that content,
while copies and tracked context require their own update:

```sh
dotai registry update code-review
dotai skills refresh code-review --target ../stable-project
```

Local registrations follow your editable source. If you move that source, point
the registration at its new toolbox directory:

```sh
dotai registry update code-review --path ~/new-skills/skills/code-review
```

Detach a project's activation with `dotai skills remove code-review`. Remove the
library entry with `dotai registry unregister code-review` after detaching known
live links. Copies and tracked context survive unregistering.

### Share tracked project context

Context copies selected skills into the project and maintains routes in the root
`AGENTS.md`. Commit these files so teammates can use the guidance without your
personal registry or source checkout.

```sh
dotai context add --registry
dotai context status
dotai context sync --registry
dotai context remove
```

`add` selects new memberships. `sync` offers updates only for skills already added;
skipping an update keeps the installed copy and route. `remove` explicitly selects
memberships to detach. Context mutations use an interactive picker, preview, and
confirmation.

To use a source directly, replace `--registry` with `--source SOURCE`. To work on
another existing project, pass its directory as a positional argument, for example
`dotai context add ../team-project --registry`.

Review and commit the generated `AGENTS.md` section and `.agents/context/` files.
Ordinary `.agents/skills/` activations and `dotai-lock.json` should stay untracked;
Dotai does not add ignore rules for you. Each Git worktree is a separate activation
target. Detach its skills before deleting it.

### Use reference repositories

Clone a repository into the shared store, then link it into the current project:

```sh
dotai repos add https://github.com/Effect-TS/effect.git effect
dotai repos link effect
dotai repos list
dotai repos update
```

Checkouts live under `~/.dotai/repos/`; project links live under `.dotai/repos/`.
`repos update` pulls fast-forward updates and reports repositories it cannot update
as skipped. `repos unlink effect` removes the current project's link. `repos delete
effect` deletes the shared checkout and cleans up registered links; dirty checkouts
require `--force`.

## Configuration

Dotai uses the invocation directory as the default project target, without
searching upward for a repository root. Relative source and target paths resolve
from that directory, and target directories must already exist.

Skills commands accept `--target PATH` or `--global`; these options are mutually
exclusive. Context commands use an optional positional target and remain
project-only. Sources can be local paths, `file://` URLs, GitHub/GitLab shorthand
such as `github:owner/repo#main`, SSH, or supported Git repository URLs.

Registry and skills mutations open unchecked pickers when names are omitted.
For scripts, supply exact names or `--all` with `--non-interactive`. Selection
`--all` excludes internal skills; specify those by name. Context mutations require
a terminal and do not support `--non-interactive`.

Registry data lives under `~/.dotai/`, outside agent skill discovery. Global
activations live under `~/.agents/skills/`. Dotai protects locally edited copies
and paths it does not own. See the [CLI reference](./docs/cli-reference.md) for the
full storage layout, selection rules, Git worktree guidance, and manual recovery
procedures.

## Packages

This repository is a pnpm workspace with two packages:

- [`@urban/dotai`](./packages/cli/README.md) provides the CLI, prompts, and terminal output.
- [`@urban/dotai-core`](./packages/core/README.md) provides reusable Effect services for the registry, skills, project context, and reference repositories.

Core exposes public services for building other adapters without invoking the CLI.
The [core README](./packages/core/README.md) includes composition examples and the
supported API. CLI and core share a coordinated Changesets release process; see
[Releasing dotai](./docs/releasing.md) for versioning and publication.
