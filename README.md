# dotai

`dotai` is a CLI for agent skill and project-context management. It helps you install reusable skills for an agent provider and synchronize a complete, Git-tracked set of skills that guide work in a project.

This repository is a Bun workspace with two packages:

- [`packages/cli`](./packages/cli) contains the published `@urban/dotai` package and `dotai` executable.
- [`packages/website`](./packages/website) contains the public marketing website.

It can discover skills from local directories or git-backed sources, install them into local or global `.agents/skills` directories, record provenance in a lock file, and later update or uninstall what was installed.

It can also synchronize selected skill toolboxes into `.agents/context/project-skills/`, record their ownership in `.agents/context/project-skills.json`, and maintain their routes in the target project's root `AGENTS.md`.

## What it does

- discovers skills from a source repo or directory
- installs selected skills plus dependency skills
- hides `internal` helper skills from normal operator prompts
- records install provenance in `dotai-lock.json`
- updates installed skills from their recorded sources
- supports local installs and `--global` installs
- synchronizes complete desired sets of tracked project skills
- reports project-context source, ownership, routing, and local drift without mutation

## Skill format

Each skill is a directory containing a `SKILL.md` file with YAML frontmatter:

```md
---
name: alpha
description: Example skill
metadata:
  dependencies:
    - helper
  internal: false
---
```

`dotai` searches the source root, `skills/`, `skills/.curated/`, `skills/.experimental/`, `skills/.system/`, and `.agents/skills/`.

## CLI

`dotai` runs on Bun. In a repo checkout:

```sh
bun install
bun run cli -- --help
```

You can also invoke the package entrypoint directly:

```sh
bun run packages/cli/src/cli.ts --help
```

When installed as a package, the binary name is `dotai`.

For local PATH testing with Bun's global link:

```sh
cd packages/cli
bun link
dotai --help
```

`bun link` creates a linked `dotai` binary that points at the CLI package entrypoint. If `dotai --help` fails while `bun run cli -- --help` works, verify that Bun is installed and available on your `PATH`.

Examples:

```sh
dotai skills list
dotai skills discover ./skills-source
dotai skills install ./skills-source alpha beta
dotai skills update
dotai skills uninstall alpha
dotai skills list --global
```

## Skills versus project context

`dotai skills` and `dotai context` have different ownership and lifecycle semantics:

- `dotai skills` incrementally installs, updates, and uninstalls provider-discovered skills under `.agents/skills/`. It records provenance and dependencies in `dotai-lock.json` and supports local or explicit `--global` targets.
- `dotai context` synchronizes the complete selected set of project guidance under `.agents/context/project-skills/`. It records tracked ownership separately and maintains a marked routing section in the target root `AGENTS.md`. It is project-only and has no `--global` mode.

Synchronize context for the current directory from an explicit local source:

```sh
dotai context sync --source ./skills-source
```

Or name an existing target directory and a Git-backed source:

```sh
dotai context sync ../my-project --source github:example/agent-skills#main
```

Every `context sync` requires `--source`; Dotai does not bundle or silently choose a catalog. Relative local source paths resolve from the directory where the command is invoked, not from the target directory. The source accepts the same local, `file://`, GitHub, GitLab, SSH, and Git URL families as skill acquisition.

The interactive selector represents the complete desired set. Managed skills that you leave unselected are scheduled for deletion; selecting nothing can therefore delete all managed project skills. Before writing, Dotai previews additions, replacements, retained retired skills, deletions, a source change when applicable, and all managed paths. It then asks for confirmation with No as the default. Declining or quitting makes no changes, and a confirmed no-op exits without another confirmation.

Inspect the current tracked state without changing it:

```sh
dotai context status
dotai context status ../my-project
```

`status` uses the registry's recorded source. It reports current and retired managed skills, missing or changed toolboxes, registry and routing health, relevant destination conflicts, source availability, ignored managed paths, and whether the project context appears synchronized. A missing registry is a valid empty state; an unavailable source does not make otherwise readable local tracked state invalid.

### Tracked context and recovery

Project context owns these tracked paths in the target:

```text
AGENTS.md                                      # only the marked dotai context section
.agents/context/project-skills.json           # ownership and source registry
.agents/context/project-skills/<name>/         # complete copied skill toolboxes
```

Unrelated files under `.agents/context/`, unmanaged project-skill directories, and `.agents/skills/` installations are outside that ownership and are not deleted by context synchronization.

Dotai does not create a transaction journal, promise rollback, or run Git restore commands. Review and commit the generated changes with Git. For dependable recovery, start from a committed state; after a synchronization you can inspect the paths with:

```sh
git status --short -- AGENTS.md .agents/context
git diff -- AGENTS.md .agents/context
```

If those paths were already tracked, normal Git recovery remains available, for example:

```sh
git restore -- AGENTS.md .agents/context
```

Git cannot restore newly created, untracked files, so review them before removing them manually or commit the desired baseline first.

Dotai does not add context paths to `.gitignore` or rewrite broad ignore rules. A broad `/.agents/` rule can hide managed project context. Prefer narrow ignores that leave context tracked:

```gitignore
/.agents/skills/
/.dotai/
```

For managed reference repositories:

```sh
dotai repos init
dotai repos add https://github.com/effect-ts/effect.git effect
dotai repos list
dotai repos update
dotai repos link effect
dotai repos unlink effect
dotai repos delete effect
dotai repos delete effect --force
```

`repos delete` removes a managed global checkout after verifying that its Git working tree is
clean. Use `--force` to remove a dirty checkout or one whose Git status cannot be determined. The
command also cleans up registered project links that still target the checkout and warns about any
links that require manual removal.

If `install`, `update`, or `uninstall` is run without a skill name, `dotai` prompts for a selection.

Supported source locators include:

- local paths
- `file://` URLs
- `github:owner/repo[#ref]`
- `gitlab:owner/repo[#ref]`
- SSH and git repository URLs

Git must be available for git-backed sources.

## Files it manages

- local skills: `.agents/skills/`
- local reference repo links: `.dotai/repos/`
- local project context registry: `.agents/context/project-skills.json`
- local project context skills: `.agents/context/project-skills/`
- local project context routing: managed section in `AGENTS.md`
- local lock file: `dotai-lock.json`
- global skills: `~/.agents/skills/`
- global managed reference repos: `~/.dotai/repos/`
- global reference repo link registry: `~/.dotai/repo-links.json`
- global lock file: `~/.agents/.dotai-lock.json`

## Development

```sh
bun install
bun run check
```

Run the marketing website locally:

```sh
bun run website
```

Create its production build:

```sh
bun run build
```

Runtime notes:

- the linked `dotai` CLI expects Bun at runtime
- `node` remains part of the tooling contract for this repository, but the CLI entrypoint itself is Bun-based
