# dotai

`dotai` registers reusable skills once, activates them selectively in projects, and maintains copied, Git-tracked project context.

This repository is a Bun workspace with two packages:

- [`packages/core`](./packages/core) contains `@urban/dotai-core`, the reusable Effect services.
- [`packages/cli`](./packages/cli) contains the `@urban/dotai` package and `dotai` executable.

## What it does

- `registry` discovers and registers independent toolboxes in one per-user catalog outside agent discovery.
- `skills` activates registered names as live links or independent copies under `.agents/skills/`, locally or with explicit `--global` activation.
- `context` adds copied project guidance, updates selected stale entries, and removes explicitly selected memberships while maintaining root `AGENTS.md` routes.
- Status commands report source availability, ownership, and local drift. Reference repository management remains a separate `repos` workflow.

## Skill format

Each skill is a directory containing a `SKILL.md` file with YAML frontmatter:

```md
---
name: alpha
description: Example skill
metadata:
  internal: false
---
```

Registry discovery searches the source root, `skills/`, `skills/.curated/`, `skills/.experimental/`, `skills/.system/`, and `.agents/skills/`. Registered names use 1–64 lowercase letters, digits, and hyphens, without leading, trailing, or consecutive hyphens, and must match the skill directory. Names are unique within the user's registry.

Each toolbox is independent. Supporting scripts, references, and assets belong inside it; no other skill is loaded automatically. Registration rejects nonempty legacy `metadata.dependencies`. Direct-source context retains its own discovery rules and does not inherit that registry validation policy. Internal skills are hidden from ordinary addition choices but can be managed by exact name.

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

### Register a source, then activate names

```sh
dotai registry discover ./skills-source
dotai registry register ./skills-source alpha beta
dotai registry list
dotai skills add alpha
dotai skills add beta --copy
dotai skills list
dotai skills add alpha --target ../another-project
dotai skills add alpha --global
```

Registration alone enables nothing in a project or globally. The registry lives under `~/.dotai/`, outside agent discovery. `register` takes source-local names; `skills add` takes registered names and never treats an argument as a source locator. Registry and activation commands leave the original development checkout unchanged.

A local path registers a live reference. Editing any resource in that source immediately affects projects linked to it, without running Dotai. Keep the development source available at its recorded location. A Git source, including `file://` acquisition, creates managed content with original source identity, requested ref, and verified commit provenance. Registering the same identity again is a no-op; use `registry update` to advance it.

Managed Git names can be adapted explicitly:

```sh
dotai registry register github:example/skills#main alpha --rename alpha=example-alpha
```

The adaptation changes only managed directory/frontmatter names and retains the original name and identity. Live local aliases are rejected; resolve a local collision by giving the development skill a distinct name.

Supported sources include local paths, `file://` URLs, `github:owner/repo[#ref]`, `gitlab:owner/repo[#ref]`, SSH, and supported Git repository URLs. Git must be available for Git-backed sources. Relative source and target paths resolve from the invocation directory; targets must already exist. The default activation target is the invocation directory, without searching upward for a repository root. `--target PATH` and `--global` are mutually exclusive; the registry itself has neither option.

### Advance or detach deliberately

```sh
dotai registry update alpha
dotai skills refresh beta
dotai skills remove alpha
dotai registry unregister alpha
```

Remove selected skills from every recorded project and global target while keeping
their registrations:

```bash
dotai skills remove alpha beta --all-targets
dotai skills remove --all-targets --all --non-interactive
```

Without names or `--all`, `--all-targets` opens an unchecked skill picker.
`--all` excludes internal skills; name those explicitly. `--all-targets` conflicts
with `--target` and `--global`. Dotai checks every affected target before removal;
edited copies, replaced paths, and unreachable targets block the batch. A later
write failure reports completed targets and leaves later targets unprocessed.
Source files and tracked context stay intact. Unregistering still refuses active
or uncertain ordinary links; remove those activations successfully before retrying.

`registry update` fetches selected managed Git registrations or validates and records an observation of a live local source. It never refreshes target copies or context. Local edits already reach linked projects; an observation is not a pin. Named/default Git refs retain their ref policy; verified commit pins remain pinned.

`skills add` defaults to `--link`. Links use stable, absolute registry references and are machine-specific. Editing through a link edits shared source content; agents may need to reload instructions. `--copy` captures the complete toolbox as an independent snapshot. Copies remain unchanged until `skills refresh`, which uses matching current registry content without fetching. To change an activation's mode, remove it and add it again with the desired mode.

Toolbox change detection includes every file byte, hidden resources, empty directories, executable status, and supported relative resource-link destinations. Timestamps and file ownership do not count. Internal links must resolve within the same toolbox; broken, looping, absolute, or escaping resource links are rejected. A new Git commit with identical delivered content is not a content update. Fingerprints detect changes and drift; they do not authenticate a source.

Refresh and removal protect edited copies and unmanaged or replaced paths. Preserve edits outside the managed destination before retrying. A missing owned copy can be recreated by refresh after checks. Clean copies remain listable/removable after unregistering or when moved to another machine; refresh still needs the matching source identity registered there.

Unregistering blocks known active or uncertain ordinary links. Detach those activations first. Copies and context snapshots survive unregistering and do not block it. Dotai checks recorded consumers, not every filesystem: manually created links and copied manifests are outside automatic discovery. Counts describe known references, not guaranteed agent reloads or universal dangling-link prevention.

### Selection and exits

Registry register/update/unregister and skills add/refresh/remove open unchecked pickers when names are omitted. Exact names authorize the requested operation without another confirmation. Pickers show full descriptions, source labels, and backing/mode/state. Leaving a skill unchecked never removes it during registration or addition.

On selection commands, `--all` chooses eligible visible skills and cannot be combined with names; it excludes internal skills. On discover/list, `--all` includes internal entries. Exact internal names remain usable. `--copy` and `--link` are mutually exclusive. `--non-interactive` disables registry/skills pickers: supply exact names or `--all` when choices exist. Non-TTY input never opens a prompt. No eligible choices or an explicitly empty selection is a successful no-op.

Registry/skills exit statuses are `0` for success/unchanged, `1` for operational, integrity, or ownership conflicts, `2` for argument errors, unknown explicit names, or unavailable selection input, and `130` for cancellation before mutation. Removing/unregistering a genuinely absent name is a harmless no-op; an unmanaged path at that name is still a conflict. Failures after earlier independent successes remain nonzero.

Managed Git cache edits are protected. After backing them up, an explicitly named update may discard only those managed bytes:

```sh
dotai registry update example-alpha --discard-local-changes --non-interactive
```

This option rejects `--all`, picker selection, and live local entries. It never discards development-source edits or target copies. Registry/skills have no `--force`, `--yes`, migration, or recovery command.

## Tracked project context

Context owns copied toolboxes under `.agents/context/project-skills/`, a separate ownership manifest, and the marked routing section in root `AGENTS.md`. It is project-only; ordinary activation and context membership are independent.

```sh
dotai context add --registry
dotai context sync --registry
dotai context remove
dotai context status
```

Add/sync require exactly one explicit catalog, either `--registry` or `--source SOURCE`. Direct-source acquisition remains supported:

```sh
dotai context add ../my-project --source github:example/agent-skills#main
dotai context sync ../my-project --source github:example/agent-skills#main
```

`add` offers new memberships only. `sync` offers only already-added entries whose matching catalog content needs an update; it neither adds new entries nor removes skipped ones. Selecting one stale entry preserves every skipped copy, route, and recorded provenance, and skipped updates remain eligible next time. Existing internal entries can still be updated. A different origin reusing a name is a conflict. Retired or unavailable registrations leave installed context intact.

`remove` selects owned memberships explicitly and needs no source/registry. Context pickers start unchecked; mutations require preview and confirmation with No as the default. Empty selections, no updates, declining, and quitting leave context unchanged. Context has no `--global`, `--non-interactive`, or noninteractive selection API. If choices exist, use a terminal for selection, preview, and confirmation. Its cancellation/confirmation behavior is separate from registry/skills.

`status` separates local snapshot health from source updates, retirement, unavailability, and identity conflicts, and reports routing, unmanaged paths, and Git tracking/ignore advisories. It never fetches, activates, or rewrites content. Direct Git provenance is reported as unverified rather than claiming the remote was checked. Registry mode reads current registered content without fetching originals. Missing sources do not invalidate otherwise readable local snapshots; corrupt ownership/routing is not treated as empty state.

### Review and recover context with Git

Project context owns these tracked paths in the target:

```text
AGENTS.md                                      # only the marked dotai context section
.agents/context/project-skills.json           # v2 ownership and per-entry provenance
.agents/context/project-skills/<name>/         # complete copied skill toolboxes
```

Unrelated `AGENTS.md` content, unmanaged files, and ordinary `.agents/skills/` activations remain outside context ownership. Local changes or missing owned toolboxes block conflicting mutations; context sync is not a repair operation.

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

## Breaking changes and manual recreation

The retired `skills discover`, `install`, `update`, and `uninstall` commands fail as unknown commands. Registration and activation are separate steps; `skills add` accepts registered names only. There are no compatibility aliases or migration tools. Automatic dependency loading is removed.

Older ordinary skill lockfiles are rejected rather than adopted as new links or copies. Back up local edits, inspect the old manifest and destinations, and manually clear only the old owned activation paths and legacy lockfile after preserving needed content. Leave unmanaged files and original sources alone. Then register the desired source and activate names explicitly.

Context supports only v2. V1, unknown, and corrupt manifests stop with recreation guidance and are never automatically converted or overwritten. Preserve edits and a Git/other backup; inspect the old ownership manifest and managed route section. Explicitly clear only the old owned context toolboxes, old manifest, and marked route section, preserving unrelated `AGENTS.md` content and unmanaged paths. Recreate desired membership with `context add --registry` or `context add --source SOURCE`, using normal preview/confirmation. There is no compatibility reader, converter, or legacy fingerprint bridge.

## Independent targets and Git worktrees

Each checkout/worktree is an independent target. Add these root patterns to your own `.gitignore` when using ordinary activations:

```gitignore
/.agents/skills/
/dotai-lock.json
```

Dotai does not edit ignores, stage/untrack files, or automate Git worktrees. Ignore rules do not untrack files already committed; resolve that tracking deliberately. Do not ignore all of `.agents/`: context toolboxes, `.agents/context/project-skills.json`, and `AGENTS.md` routes are tracked project guidance.

A fresh worktree with these paths untracked does not inherit ordinary selections or an ID. Run `skills add` there (or use `--target`) to create its distinct target ID and choose activations from the same user registry. Linked source edits reach every linked worktree, but selections and copied snapshots remain independent. Keep live development sources stable if consuming worktrees will outlive temporary directories. Tracked context comes from the checked-out revision independently.

Before deleting a worktree, detach all ordinary activations and confirm cleanup succeeds:

```sh
dotai skills list --all --target ~/work/storefront-feature
dotai skills remove --all --target ~/work/storefront-feature
```

Also remove internal activations shown by `list --all` using their exact names, because selection `--all` excludes them. Preserve/reconcile edited copies that block removal, and verify no active usage remains before running:

```sh
git worktree remove ~/work/storefront-feature
```

Detachment clears only that target's usage; registrations, other targets, and tracked context remain independent. An empty local manifest may remain until directory deletion. Preserve context through normal Git work before removing the directory.

Two existing directories with the same target ID are a conflict. `add` or `list` may announce a verified move only when the former location is absent and identity, manifest, and actual links agree; list is otherwise read-only. There is no automatic sibling discovery, inheritance, prune exemption, hook, or public forget-target command.

Deleting a directory first leaves its known link references uncertain and can block unregistering. With all Dotai writers stopped, back up the complete current `~/.dotai/skills-state.json`, independently verify the target was permanently deleted, and remove only its obsolete target-usage record while preserving registrations and other targets. Re-run `registry list --all` and relevant `skills list --all` checks before retrying. Never edit registration IDs or active link destinations to bypass conflicts.

## Safe writes and manual recovery

Supported storage is macOS/Linux local disks. Windows, network drives, and cloud-synchronized managed storage are outside scope. Dotai requires local staging, same-filesystem safe rename, symlinks, and exclusive lock-directory creation; unsupported capabilities fail with affected paths rather than falling back to cross-device copy/delete.

Registry/skills writers use one per-user lock for the selected batch and wait at most five seconds for contention. Long batches block other writers. A stale-looking lock is never broken automatically; remove it manually only after independently verifying no Dotai writer remains active.

Selected toolboxes are staged and validated before publication. Previous managed content is retained until content, ownership, and central state are verified. Each skill completes independently; a later failure stops further skills and exits nonzero without undoing earlier completions. These are individual safe replacements, not a transaction across all files or a crash/power-loss guarantee. An abrupt kill can be silent, and later checks may not detect every partial state. There is no automatic completion/rollback, transaction journal, or new recovery command.

For a caught failure, follow its reported paths and retained-content locations:

1. Stop Dotai writers, verify none is active, preserve edits, and back up the current central state, affected ownership manifest, and affected paths.
2. Inspect only the affected skill's actual paths, owned link targets, retained bytes, and current records. Restore verified prior content or finish matching ownership/usage edits only when ownership is unambiguous; otherwise preserve conflicting material and resolve the conflict first.
3. Preserve unrelated updates. Never restore an entire old central-state backup over newer registrations or target changes. Retain uncertain staging/backups rather than deleting them blindly.
4. Re-run existing registry/skills list checks before retrying the selected command. Context uses its separate Git/manual recovery workflow above.

Live source edits are immediate external changes; Dotai does not provide a last-known-good fallback for them. Readers and already-running agents may observe different versions during publication or need an instruction reload.

## Reference repositories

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

## Files it manages

- shared registrations and ordinary target usage: `~/.dotai/skills-state.json`
- stable registered skill references: `~/.dotai/skills/` (outside agent discovery)
- private managed Git revisions/staging: under `~/.dotai/`
- local skills: `.agents/skills/`
- local reference repo links: `.dotai/repos/`
- local project context ownership manifest: `.agents/context/project-skills.json`
- local project context skills: `.agents/context/project-skills/`
- local project context routing: managed section in `AGENTS.md`
- local ordinary activation manifest: `dotai-lock.json`
- global skills: `~/.agents/skills/`
- global managed reference repos: `~/.dotai/repos/`
- global reference repo link registry: `~/.dotai/repo-links.json`
- global ordinary activation manifest: `~/.agents/.dotai-lock.json`

## Reusable core and other adapters

[`@urban/dotai-core`](./packages/core/README.md) exposes `Registry`, `Skills`,
`ProjectContext` and `Repos` Effect services through explicit public exports.
Core owns application rules, source/Git acquisition, persistence, ownership and
filesystem safety. The CLI owns arguments, prompts, output, exit codes,
environment discovery, Bun provisioning and runtime lifecycle.

An adapter supplies `CoreConfig` (absolute invocation/home directories and host
platform), provides `FileSystem`, `Path`, `Crypto` and `ChildProcessSpawner`, then
composes `CoreLayer`. It runs operations within its own runtime, keeps context
preparation/preview/application in one scope, and maps cancellation and typed
errors at its own boundary. The [core package documentation](./packages/core/README.md)
contains a complete composition example and the supported input/result/error models.
Public imports do not start the CLI or provision a runtime.

A future MCP adapter can call these same services. It should not call command
handlers, import private source, or recreate storage/mutation rules. No MCP
implementation is included.

## Package distribution and releases

CLI and core ship TypeScript source for Bun/TypeScript-aware consumers. Bun 1.4
or later runs the installed CLI. Both packages start at 0.1.0 and share a fixed
version group; CLI depends on the exact matching core version.
`bun pm pack` resolves workspace/catalog dependencies in the release manifests.
The CLI also pins `@effect/platform-node-shared` alongside `@effect/platform-bun`
to keep the installed Effect 4.2.0 APIs compatible outside the workspace.

Before preparing a release:

```sh
bun run check
# Optional: retain the verified release artifacts without publishing.
bun run release:pack
```

`check` includes distribution verification. The separate command is useful while
working on packages: it packs both artifacts, installs a standalone core consumer
and standalone CLI into temporary projects, typechecks and calls only public
core APIs, rejects private exports, and exercises the installed CLI with isolated
home/project directories. Dependencies come from Bun's local cache (`bun install`
warms it); no package is published. Only the unpublished core version is
substituted with its verified local tarball. The tests also verify Changesets
receives those tarballs, using a local npm probe with Git tags disabled.

The first release starts from the current implementation, with package changelogs
and [0.1.0 release notes](./docs/releases/0.1.0.md). It is already prepared and does
not need a changeset or version bump.

### Queue changes and prepare versions

For changes intended for the next package release:

```sh
bun run changeset
# Preview the queued version bumps.
bun run changeset status
```

Select the affected package(s), choose a patch/minor/major bump, and write a
user-facing summary. Commit the generated `.changeset/*.md` file with the change.
CLI and core share a fixed version group, so selecting either package versions
both together. Documentation and tooling changes that do not affect the published
packages can omit a changeset.

On pushes to `main`, `.github/workflows/version.yml` creates or updates a
`chore: version packages` release PR on `changeset-release/main`. It consumes the
queued changesets, updates both package versions and changelogs, refreshes
`bun.lock`, and runs `bun run check` before pushing the result. This in-workflow
validation also covers PRs created with the built-in GitHub token, which do not
trigger the separate CI workflow. With no queued changesets, it does nothing.
The workflow can also be run manually on `main`.

When ready to release, add `docs/releases/<version>.md` to that PR, review the
generated versions and changelogs, and merge it. Push a matching version tag from
the reviewed `main` commit using the procedure below. Merging the release PR
prepares the version; pushing the tag publishes it.

For local preparation instead, `bun run release:version` applies queued
changesets and refreshes `bun.lock` in one command. Add the release notes and
commit the resulting files before tagging.

### GitHub and npm setup

The GitHub Actions release workflow publishes both packages publicly to npm, then
creates the matching GitHub release with the verified package archives attached.
Before the first release:

1. Confirm the publishing npm account can publish `@urban/dotai` and `@urban/dotai-core`.
2. Add a granular npm token as the repository's `NPM_TOKEN` Actions secret. It must
   permit publishing both packages, including their first publication, and support
   unattended publishing under the account's 2FA policy. See
   [npm access tokens](https://docs.npmjs.com/about-access-tokens) and
   [GitHub's npm publishing guide](https://docs.github.com/en/actions/tutorials/publish-packages/publish-nodejs-packages).
3. In **Settings → Actions → General → Workflow permissions**, enable **Allow
   GitHub Actions to create and approve pull requests** for the automated release
   PR. The version workflow uses the built-in GitHub token; it needs no npm secret.
   See the [Changesets Action setup](https://github.com/changesets/action/tree/v2.1.2#requirements).
4. Merge the release preparation into `main` and confirm CI passes. CI runs
   `bun run check` for pull requests and pushes to `main` and `next`.

To release the reviewed commit from a clean `main` checkout:

```sh
git switch main
git pull --ff-only origin main
bun install --frozen-lockfile
bun run check
git tag -a v0.1.0 -m "dotai 0.1.0"
git push origin v0.1.0
```

Pushing the tag starts `.github/workflows/release.yml`. It rejects tags that do
not match both package versions or lack `docs/releases/<version>.md`, runs all
checks, packs the artifacts, publishes core before CLI, and creates the GitHub
release. The workflow uses the repository's built-in GitHub token for the release;
no separate GitHub token is required. It creates no per-package Git tags.

For later releases, merge the Changesets release PR (or commit local
`release:version` output) with the matching release notes, then repeat the tag
procedure with the new version. Both package versions, changelogs, release notes,
and `bun.lock` must be committed together before tagging.

`release:pack` retains the verified Bun tarballs and a Changesets v1
`publish-plan.json` in `dist/release/`. The plan publishes core before CLI and
includes each archive's SHA-256 integrity. `release:publish` publishes those
already verified artifacts with `changeset publish --from-pack-dir dist/release
--no-git-tag`; the workflow runs `check` and `release:pack` first. This matters
because Changesets' default npm packaging does not
resolve Bun catalog/workspace references. The artifact route publishes the exact
Bun-packed manifests checked by the isolated smoke workflows.

Distribution verification exercises the actual Changesets artifact handoff with
a local npm process probe and Git tags disabled; it performs no registry writes.
The real publish command writes to npm. Release tags and GitHub releases are
owned by the GitHub workflow. Core and CLI remain on the same release train.

## Development

```sh
bun install
bun run check
```

The process/Git-heavy test suites use at most four workers to bound concurrent
filesystem contention; every test retains the existing timeout.

Runtime notes:

- the linked `dotai` CLI expects Bun at runtime
- `node` remains part of the tooling contract for this repository, but the CLI entrypoint itself is Bun-based
