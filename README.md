# dotai

CLI for managing reusable AI agent skills, project guidance, and reference repositories.

`dotai` gives you a personal skill library that you can use across projects. Register
skills from local directories or Git, activate them as live links or independent
copies, and share selected guidance with your team through Git-tracked context and
`AGENTS.md` routing. Clone reference repositories once and link them into the
projects where your agents need them.

## Install

Requires Bun 1.4 or later. Git is required for Git-backed sources and reference
repositories. Managed storage supports macOS and Linux local disks.

Clone, install, and link the CLI:

```sh
git clone https://github.com/urban/dotai.git
cd dotai
bun install
cd packages/cli
bun link
dotai --help
```

Keep Bun on your `PATH`: the CLI runs TypeScript source with Bun at runtime.
Once linked, you can run `dotai` from any project directory.

## Local Development

From the repository root:

```sh
bun install
bun run cli -- --help
bun run check
```

`bun run check` runs static analysis, formatting, linting, typechecks, tests, and
package distribution verification. The distribution check installs the packed
CLI and core into isolated temporary projects and verifies their public interfaces
without publishing. Node.js is also required by the development tooling; CI uses
Node.js 24.

Use `bun run test:watch` while working on tests. Run `bun run setup` to patch the
Effect tooling and install the repository's Git hooks.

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

This repository is a Bun workspace with two packages:

- [`@urban/dotai`](./packages/cli/README.md) provides the CLI, prompts, and terminal output.
- [`@urban/dotai-core`](./packages/core/README.md) provides reusable Effect services for the registry, skills, project context, and reference repositories.

Core exposes public services for building other adapters without invoking the CLI.
The [core README](./packages/core/README.md) includes composition examples and the
supported API. CLI and core share a coordinated Changesets release process; see
[Releasing dotai](./docs/releasing.md) for versioning and publication.
