# CLI reference

Detailed command behavior, ownership, storage, and recovery guidance for `dotai`.
For setup and a quick start, see the [README](../README.md).

The [CLI design guide](../DESIGN.md) documents the terminal conventions.
The [interactive design review](./cli-experience.html) compares the earlier
output with the proposal. Its images are snapshots. Run `dotai <group> <command> --help`
for current usage, arguments and flags.

## Reading reports

Reports start with scope, counts and status. Use `--verbose` to inspect the
evidence behind a status without changing the target.

| Command                          | Additional detail                                                                  |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| `dotai registry list --verbose`  | Registered sources, current and observed fingerprints and available Git commit IDs |
| `dotai skills list --verbose`    | Target and activation sources for links and copies                                 |
| `dotai context status --verbose` | Manifest, synchronization state, origins and installed or available versions       |

`--all` on the two list commands includes internal skills. It can be combined
with `--verbose`. Use `NO_COLOR=1` to turn off color. Help and reports go to
stdout. Syntax errors go to stderr with usage and a command-specific help hint.
Human-readable labels and spacing may change between releases.

In a terminal, `repos add` shows whether it is cloning or pulling. Registry
commands show source inspection and progress for each selected skill. Skill
changes use the same rows, with one row per affected target for
`skills remove --all-targets`. A red down arrow means queued, a yellow spinner
marks active work, and green and gray checks distinguish saved changes from
unchanged items. A queue can wait while Dotai checks the rest of the selection.

Context commands show separate progress for checking, preparing the preview
and applying confirmed changes. Progress stops for selection and confirmation.
Final reports use the same aligned `✓` rows for a single result and a batch.
Green means a confirmed change. Gray marks unchanged items, read-only findings
and pulls whose effect could not be verified. Multiple changes get a summary
with separate counts for changed and unchanged items. Redirecting stdout
omits progress frames and preserves the final report.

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

## Run the CLI

`dotai` runs on Node.js 24 or later. From a checkout, run

```sh
pnpm install --frozen-lockfile
pnpm run cli --help
```

To invoke the compiled entrypoint directly, run

```sh
pnpm build
node packages/cli/dist/cli.js --help
```

To use `dotai` from another directory, link the built package from the
repository root and keep pnpm’s global bin directory on your `PATH`.

```sh
pnpm add --global "link:$PWD/packages/cli"
dotai --help
```

After editing the source, run `pnpm build` to refresh the linked CLI.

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

After moving a project, run `dotai skills list` in its new directory before using
`--all-targets`. Dotai verifies the move, records the new location and announces
it once. If both locations exist, Dotai refuses the move. Inspect both projects
before retrying.

Checking choices for `skills refresh` or `skills remove` leaves the location
unchanged, including when you cancel or select nothing. A selected operation
can record and announce the move.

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

### Relocate a local skill source

If you move a registered local toolbox, update its recorded location explicitly:

```sh
dotai registry update code-review --path /new/source/code-review
```

The path must point to the directory containing `SKILL.md`, and both the directory
and frontmatter name must match the registered name. This requires one explicit
local name and cannot be combined with `--all` or `--discard-local-changes`.
Dotai validates the new source and preserves the registration identity and
existing links, even if the old source is missing. It does not move or edit either
source directory. Copies and tracked context still advance through their own
refresh or sync workflows.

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

Declining a preview or interrupting context selection or confirmation leaves
the project unchanged and exits with status `0`. This differs from interrupting
a registry or skills picker, which exits with status `130`.

### Review and recover context with Git

After confirmation and source preparation, `add`, `sync`, and `remove` share a
project lock even when they run from different homes. A competing command waits
up to five seconds for the lock. Dotai then rechecks the preview against the
project. If the lock stays busy or the preview is stale, run the command again
after the other writer finishes and review the new plan. Selection, preview,
and `status` do not acquire the lock.

If a crash leaves `.dotai-context.lock` at the project root, stop all context
writers and verify none is active before removing the stale lock. Inspect the
tracked paths below and preserve any reported staged or retained copies for
recovery before retrying.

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

Registry and skill changes share one lock per user. Dotai must acquire the
lock before five seconds elapse. If acquisition finishes too late, Dotai
releases its own lock and stops without publishing the batch. Retry after
the other writer finishes. A batch that acquired the lock in time can run
longer than five seconds and blocks other writers until it finishes.
Dotai never breaks a stale-looking lock automatically. Remove one manually
only after independently verifying that no Dotai writer remains active.

You can interrupt a writer while it waits for the lock or checks the selection.
Once Dotai starts publishing a skill or recording a project move, it keeps the
lock through that change's writes, verification and cleanup. An interruption
then stops the batch before the next skill. Check `dotai registry list` and
`dotai skills list` before retrying to see what took effect.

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

`repos list` reports managed checkouts as `Found` without contacting remotes.
`repos init`, `link` and `unlink` use gray checks for an existing store,
an existing link or an already absent link. The source path and any
`.gitignore` change appear below the link.

`repos update` checks up to four tracked branches in parallel, then pulls up
to two checkouts at a time using fast-forward only. The list stays in name
order. A red arrow marks a queued update, a yellow spinner marks work in
progress and a green check marks a changed checkout. Gray checks mean the
checkout was already current. A skipped checkout shows a reason and does
not stop the others. The final report labels each checkout and counts
updated, unchanged and skipped checkouts separately for multiple results.
Redirected output contains only the final report.

Repository commands report operational failures on stderr and exit with
status `1`, including failed clones and pulls with `repos add`. A completed
`repos update` exits with status `0` even if some checkouts were skipped.
Inspect the reported skips before relying on every checkout being current.

`repos delete` removes a managed global checkout after verifying that its Git working tree is
clean. Use `--force` to remove a dirty checkout or one whose Git status cannot be determined. The
command also cleans up registered project links that still target the checkout and warns about any
links that require manual removal.

`repos link`, `repos unlink` and `repos delete` take turns updating the shared
link registry, including when they run in different projects. After five seconds
of contention, the waiting command reports the lock and stops without changing
links. Retry when the other command finishes.

If a crash leaves `~/.dotai/repo-links.json.lock`, stop repository writers and
verify none is active before removing the stale lock. Inspect the affected
checkout and project links first. After a failed save, rerun `repos link NAME`
from the project to register an existing link, or `repos unlink NAME` to clear
an absent one. Check a partially completed deletion before retrying it.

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
