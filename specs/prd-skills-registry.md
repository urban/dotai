# PRD: Shared skill registry for `dotai registry`, `dotai skills`, and `dotai context`

Status: revised proposal for Urban's review. Confirmed scope: one per-user registry outside agent discovery, selective project activation with symlinks or copies, independent skills without dependency loading, and reuse of the registered catalog through `dotai context`. On November 11, 2026, Urban clarified that the primary use case is actively developing skills and keeping selected linked projects synchronized with that work. This revision proposes a top-level `dotai registry` namespace, live local registrations, and explicit registry-backed context selection. Exact command spelling and the remaining product choices below are recommendations for review. This is a specification, not an implementation plan or ticket set.

Prepared November 4, 2026; scope revised November 12, 2026. Urban confirmed on November 12 that registrations and project usage share one central state file, that context sync offers only already-added skills needing updates without removal on skip, and that Git worktrees use the documented independent-target workflow rather than Git-specific automation. **All terminal sessions below are simulated proposed behavior; these commands and outputs do not describe working functionality.** Example repositories, skills, revisions, and projects are illustrative.

## Review map

- [Recommendation and scope](#recommendation-and-scope)
- [Registry-backed project context](#registry-backed-project-context)
- [Current behavior and references](#current-behavior-and-references)
- [Command contract](#command-contract)
- [Simulated terminal sessions](#simulated-terminal-sessions)
- [Names, provenance, and renaming](#names-provenance-and-renaming)
- [Independent skills and shared updates](#independent-skills-and-shared-updates)
- [Storage and ownership](#storage-and-ownership)
- [Git worktrees: documented independent-target workflow](#git-worktrees-documented-independent-target-workflow)
- [Failure and recovery contract](#failure-and-recovery-contract)
- [Breaking change](#breaking-change)
- [Acceptance criteria](#acceptance-criteria)
- [Decisions requested for approval](#decisions-requested-for-approval)

## Recommendation and scope

### Primary use case: develop once, apply selectively

Urban maintains a personal library of skills under active development. Registration makes those skills available for selection without making them available to every coding session. Selected projects should be able to use live skills during development, take independent snapshots, or consume the same catalog as routed project context. Editing a local skill should reach its linked projects without a fetch, republish, or manual synchronization command. Snapshots should advance only when explicitly refreshed or synchronized.

The registry is shared by two sibling delivery workflows. It owns registration, source identity, and access to registered toolboxes; each consumer owns its project selection, delivery, and lifecycle.

1. `dotai registry register SOURCE [SOURCE_NAMES...]` registers selected independent toolboxes for the current OS user. A local source is a live reference to the existing development directory by default. A Git source is a managed materialization refreshed from recorded provenance.
2. `dotai skills add [NAMES...]` incrementally activates selected registered skills in a project using symlinks by default. With no names, it opens a multi-select registry picker. It does not acquire sources.
3. `dotai skills add NAMES... --copy` creates complete project snapshots. `dotai skills refresh` explicitly advances selected snapshots from current registered content.
4. Proposed `dotai context add [target] --registry` adds selected registered skills as copied, tracked project context with root `AGENTS.md` routes. `dotai context sync [target] --registry` offers only already-added skills that need an update and advances only the selected copies after preview and confirmation. Skipping an update never removes a skill.
5. `dotai registry update NAME --path TOOLBOX` explicitly relocates an existing local registration while preserving consumer continuity. Without `--path`, `dotai registry update [NAMES...]` fetches and publishes selected managed Git registrations. For live local registrations it validates current source content and records an observation; local edits already reach linked projects without this command. Neither kind of update rewrites project copies or context snapshots.
6. `dotai skills remove` detaches selected activations. `dotai registry unregister` removes selected registrations only after link-reference and integrity checks. Context membership is changed only through explicit add/remove actions, never by skipping a sync or through a registry command. This revision proposes `context add` and `context remove` as the separate membership commands; their spelling remains a recommendation.

“Central” means one registry for the current OS user on this machine, under `~/.dotai/`. Registration never creates entries under `~/.agents/skills/` or other agent discovery directories, never writes project files or `AGENTS.md` routes, and never enables skills globally. Optional `dotai skills add --global` is a separate explicit activation using the same registry. Keeping registry storage outside agent discovery is a product requirement, not just a configurable installation path.

Each skill is an independent toolbox. Commands never register, activate, update, refresh, or remove another skill on its behalf. Supporting scripts, references, and assets belong inside the toolbox and travel with it. There is no dependency graph, implicit registration, dependency ownership, or automatic helper loading.

Reference repository management remains independent. Not included: implementing commands, creating tickets, changing provider integrations, publishing a registry service, running skill scripts, automatically rewriting prose references, automatically editing development sources, or automatically changing tracked context in other projects.

## Registry-backed project context

### One catalog, distinct project behavior

The existing `dotai context` technique copies complete toolboxes into `.agents/context/project-skills/`, records ownership in `.agents/context/project-skills.json`, and maintains routes in the project's root `AGENTS.md`. Add the shared registry as an explicit catalog input to this workflow; do not duplicate registrations under a second context-specific central store.

| Workflow | Catalog input | Project result | How it advances |
| --- | --- | --- | --- |
| `skills add NAME` | Shared registry | Link under `.agents/skills/` | Live local edits immediately; managed Git content on registry update |
| `skills add NAME --copy` | Shared registry | Complete independent snapshot under `.agents/skills/` | Explicit `skills refresh NAME` |
| `context add --registry` | Same shared registry | New tracked copies under `.agents/context/project-skills/` plus `AGENTS.md` routes | Initial addition after preview and confirmation |
| `context sync --registry` | Same shared registry | Updates to selected existing context copies and their routes | Only already-added, out-of-date skills are offered; skipped skills stay unchanged |
| `context add/sync --source SOURCE` | Explicit local/Git catalog | Same copied context delivery | Add new entries or selectively update existing entries; sync never removes |

No selection in one workflow selects a skill in another. The same name may be deliberately used in both project namespaces, with independent ownership. Adding an ordinary skill does not add context routing; context synchronization does not create a provider-discovered skill or global activation.

### Context source selection and synchronization

Context add and sync each require exactly one explicit catalog input: `--registry` or `--source SOURCE`. Registry mode uses this user's registered catalog, potentially combining different original sources. Direct-source mode retains supported local/Git source acquisition, but adopts the same update-only sync semantics. Neither mode silently defaults to another catalog, registers new skills, or follows a missing registration back to its original source. Registry mode reads registered content without fetching originals.

**Sync is update-only.** Its picker contains only skills already owned in this project's context manifest whose current matching catalog content differs from their recorded snapshot. Compare complete delivered toolboxes and routed metadata, not only the upstream commit or `SKILL.md`. A new upstream revision with identical delivered content is not an update. Newly registered skills absent from project context and already-current project entries are excluded. With no eligible updates, report that context is current and exit without showing a picker or writing files. An empty project does not cause sync to offer additions.

Picker choices start unchecked and show current/project versus available versions or digests, full descriptions, source labels, and backing kind. Selecting a skill authorizes proposing its update, not declaring project membership. Submitting an empty selection is a no-op. Skipping an entry preserves its complete local toolbox, recorded snapshot/provenance, and `AGENTS.md` route, even when it remains behind the registry. Update previews contain only the selected replacements and related owned routing/metadata changes; no additions or membership removals. Repeated sync keeps offering skipped updates until they are applied or the source again matches the recorded snapshot.

Locally edited or missing owned toolboxes, invalid source content, mismatched identities, and malformed routes are reported as blocked diagnostics, not treated as permission to overwrite or remove. Distinguish local drift from an available upstream update. Entries without a usable matching source remain untouched and are reported separately from selectable updates; an unrelated unavailable entry does not force a valid selected update to be applied or deleted. Selected updates must pass all ownership, source, drift, and capture checks before target writes. Structural corruption that prevents reliable manifest/routing ownership remains a preflight failure. Sync is not a repair or source-retargeting command.

**Adding and removing are separate actions.** Recommend `dotai context add [target] (--registry | --source SOURCE)` for initial membership: show eligible catalog skills not already owned, start unchecked, and add only selected full toolboxes/routes after preview and confirmation. Existing context entries are preserved; adding an already-owned name does not refresh it. Internal registrations are omitted from ordinary addition choices. An already-added internal skill remains eligible for sync when out of date; visibility does not silently freeze installed context. Recommend `dotai context remove [target]` for explicit membership removal: show owned entries, start unchecked, and preview/confirm removal only of the selected toolboxes, ownership records, and routes. Removal requires no registry/source availability and retains context's ownership and local-edit checks. Empty selections and cancellation change nothing. Exact membership command spelling is proposed; the update-only sync behavior is confirmed.

Registry catalog display metadata such as category/draft must be supplied explicitly through its public interface where available; consumers must not infer it from private store paths. Copies and routes use registered materialized names and full decoded descriptions. Context exposes no implicit skill dependencies.

Resolve registrations through the public catalog/toolbox interface, capture stable validated complete content for selected additions/updates, and preserve context's manifest, route validation, unmanaged-collision checks, local-edit handling, and Git-based recovery. Do not recursively discover `~/.dotai/skills/` as an ordinary source. Preview and confirmation still precede tracked writes; cancellation or declining the preview leaves the project unchanged. There is no new context `--global`, `refresh`, or noninteractive selection API. Registry/skills exit rules do not silently replace existing context error/confirmation behavior; successful empty selections and no-update syncs are explicit no-ops.

### Provenance, retirement, and ownership

The context manifest needs a versioned source variant for the registered catalog, distinct from local/Git `--source`. Each copied entry records portable original source identity, registered name/adaptation, and snapshot digest/revision; a bare registration ID or same-name lookup cannot establish identity. The central registry and the project's context ownership manifest are separate authorities despite both using the word “registry.” The catalog input and original identity used for each entry must remain traceable. Switching catalog inputs is shown in the preview and never silently retargets an existing name to a different origin. Preserve unselected entries' provenance when another entry is added or updated from a different catalog; a manifest-wide source field cannot be rewritten in a way that reattributes skipped entries. The evolved context schema must support this per-entry provenance.

If a registration disappears, its existing context snapshot and route remain installed and are reported as retired/unavailable without requiring retention selection. If a different origin later reuses the name, synchronization reports an identity conflict rather than silently replacing the snapshot or treating the new source as the old skill. Re-registering the same identity/name can make it current again. Context status checks the recorded catalog input, reports stale/unavailable sources distinctly from valid local snapshots, and never fetches, activates, or rewrites content. A clone on another machine retains readable context even without that user's registry; updating it requires an available matching catalog.

Context snapshots do not keep registry registrations alive and do not block unregistering. Registry commands do not inspect context manifests for deletion authority or rewrite routes. Context alone mutates its owned snapshots, metadata, and routing during an explicitly requested add, selected update, or explicit removal; `skills` commands alone own ordinary activations. Neither consumer writes registry content or the development checkout. Source edits, registry updates, skills refresh, and context synchronization never silently invoke each other.

Context continues to use portable copies in this proposal. Live context symlinks would change its tracked, self-contained project contract and require a separate design; the live-development workflow here uses ordinary skill activation. This revision supersedes the [project-context PRD](prd-context-project-skills.md) for catalog input, provenance, and membership/selection semantics: complete-desired-set sync and deletion by deselection are replaced by separate membership actions and update-only sync. Existing ownership, preview/confirmation, and Git recovery rules otherwise remain authoritative.

## Current behavior and references

The current [README CLI examples](../README.md#cli) describe `list`, `discover SOURCE`, `install SOURCE [NAMES...]`, `update [NAME]`, and `uninstall [NAME]`. In the [command definitions](../packages/cli/src/cli/commands/skills.ts), `add` aliases `install`, `remove` aliases `uninstall`, and `--global` is shared. **Changing `add` to accept registered names is a breaking grammar change**, not an additional alias.

Useful existing ownership boundaries:

| Concern | Existing reference | Implication for this proposal |
| --- | --- | --- |
| Target paths | [TargetPaths](../packages/cli/src/skills/TargetPaths.ts) | Keep local `.agents/skills/` and global `~/.agents/skills/`; target root defaults to the working directory. |
| Install provenance | [Lockfile](../packages/cli/src/skills/Lockfile.ts), [LockfileStore](../packages/cli/src/skills/LockfileStore.ts) | Evolve target lockfile ownership explicitly; do not pretend old copies are already registry links. |
| Discovery and selection | [SkillCatalog](../packages/cli/src/skills/SkillCatalog.ts), [SkillSelection](../packages/cli/src/skills/SkillSelection.ts) | Preserve source discovery locations and hidden internal skills. |
| Retired dependency behavior | [DependencyPlanner](../packages/cli/src/skills/DependencyPlanner.ts) | Existing dependency resolution is intentionally removed from the new command workflows; do not carry its graph, implicit ownership, or pruning into the registry. |
| Source acquisition | [Source](../packages/cli/src/source/Source.ts), [SourceWorkspace](../packages/cli/src/source/SourceWorkspace.ts) | Store structured source provenance; retain the existing locator parser's supported forms. |
| Manifest parsing | [AgentSkillManifest](../packages/cli/src/source/AgentSkillManifest.ts) | Current decoding accepts string names; stricter name and directory validation would be new behavior. |
| Existing central storage | [Repos](../packages/cli/src/repos/Repos.ts), [RepoLinkRegistry](../packages/cli/src/repos/RepoLinkRegistry.ts) | `~/.dotai/repos/` and `~/.dotai/repo-links.json` establish a per-user convention, not a skill registry implementation to reuse wholesale. |
| Project guidance consumer | [README distinction](../README.md#skills-versus-project-context), [project-context PRD](prd-context-project-skills.md#summary) | Add the registry catalog and update-only sync, with separate membership actions, ownership, routing, and Git recovery. |
| Public behavior tests | [Install](../packages/cli/test/dotai-skills-install.test.ts), [update](../packages/cli/test/dotai-skills-update.test.ts), [list](../packages/cli/test/dotai-skills-list.test.ts), [uninstall](../packages/cli/test/dotai-skills-uninstall.test.ts) | Extend public behavior coverage later; some current fixtures intentionally allow directory/name differences and will need review. |

Sources continue to use supported local paths, file URLs, hosted GitHub/GitLab shortcuts and URLs, SSH forms, and supported Git URLs. This PRD does not broaden the existing parser: for example, a file URL currently goes through Git acquisition, and arbitrary HTTP pages or `git://` URLs are not newly promised. Relative local paths resolve against the invocation working directory, then are stored as absolute canonical paths. Preserve discovery at the source root, `skills/`, `skills/.curated/`, `skills/.experimental/`, `skills/.system/`, and `.agents/skills/`.

### External naming constraint

The official [Agent Skills specification: name field](https://agentskills.io/specification#name-field) requires a 1–64 character lowercase alphanumeric/hyphen name, without leading, trailing, or consecutive hyphens, matching its parent directory. Dotai should validate these constraints at registration. A materialized registry alias therefore needs a matching directory and frontmatter name. Live local registrations retain the source name and cannot adapt it without breaking immediate source synchronization. This paragraph describes the external constraint; **requiring unique registered names across one user's registry is Dotai policy**, not a requirement of that specification. Dotai's internal-skill metadata is a Dotai extension; this proposal does not claim it is standardized by that page. The previous dependency metadata is unsupported under the independent-skill contract below.

## Command contract

Uppercase placeholders denote values; square brackets mean optional arguments. Registered names, source-local names, and target names are explicitly distinguished. Names are exact and case-sensitive, never fuzzy matches or source locators. Duplicate positional names are deduplicated.

### Top-level ownership and hierarchy

Recommend `registry` as a top-level namespace alongside `skills` and `context`, rather than nesting shared acquisition under either consumer or adding an isolated root `register` verb with no home for registry list/update/unregister.

```text
dotai
  registry
    discover SOURCE
    register SOURCE [SOURCE_NAMES...]
    list
    update [NAMES...]
    unregister [NAMES...]
  skills
    list
    add [NAMES...]
    refresh [TARGET_NAMES...]
    remove [TARGET_NAMES...]
  context
    add [target] (--registry | --source SOURCE)
    sync [target] (--registry | --source SOURCE)
    remove [target]
    status [target]
```

Bare `dotai registry`, `dotai skills`, and `dotai context` print their respective help. Existing `dotai repos` remains a separate sibling. There are no `skills register`, `skills unregister`, `skills update`, or `skills list --registry` aliases in the proposed grammar.

### Registry commands

| Command | Arguments/options | Proposed behavior |
| --- | --- | --- |
| `dotai registry discover SOURCE` | Optional `--all` | Read-only source discovery; `--all` includes internal source skills. |
| `dotai registry register SOURCE [SOURCE_NAMES...]` | No names opens picker; optional `--all`, repeatable `--rename SOURCE_NAME=NAME`, `--non-interactive` | Register only selected independent toolboxes. Local paths use live references; Git sources use managed materializations. `--rename` is supported only for managed Git entries. |
| `dotai registry list` | Optional `--all` | Show registrations, backing mode, source availability, current versus last-observed revision, and managed-content integrity. `--all` includes internal entries. |
| `dotai registry update [NAMES...]` | No names opens picker; optional `--all`, `--discard-local-changes`, `--non-interactive`; `NAME --path TOOLBOX` requires one explicit local name and conflicts with `--all`/discard | Fetch/publish managed Git entries; validate/observe live local entries or explicitly relocate them while preserving identity and links. Never rewrites target snapshots. |
| `dotai registry unregister [NAMES...]` | No names opens picker; optional `--all`, `--non-interactive` | Remove selected registration records and owned store entries after reference/integrity checks. Never delete development source directories or target snapshots. |

Registry commands have no `--target`, `--global`, `--copy`, or `--link`; the registry is always per user. There is no registration-mode conversion command. To consume a skill as a snapshot, use the consumer's copy/sync operation rather than copying a local development source into a second editable registry cache.

### Skill activation commands

| Command | Arguments/options | Proposed behavior |
| --- | --- | --- |
| `dotai skills list` | Optional `--all`; target options | Show target activation, mode, source availability, drift, and unmanaged paths. `--all` includes internal entries. |
| `dotai skills add [NAMES...]` | No names opens registry picker; optional `--all`, `--copy` or `--link`, `--non-interactive`; target options | Incrementally activate only selected registered names. Default `--link`; never fetch. |
| `dotai skills refresh [TARGET_NAMES...]` | No names opens target-copy picker; optional `--all`, `--non-interactive`; target options | Refresh selected owned copies from current matching registrations without fetching. Reject linked/legacy names; recreate missing owned copies after checks. |
| `dotai skills remove [TARGET_NAMES...]` | No names opens target picker; optional `--all`, `--non-interactive`; target options or `--all-targets` | Remove only selected owned links or copies; keep registrations and context. `--all-targets` covers recorded project and global targets, conflicts with `--target`/`--global`, and preflights every affected target before writes. Unregister safeguards remain unchanged. |

Target options are `--target PATH` or `--global`, mutually exclusive. Default target is the invocation working directory; do not search upward for a repository root. Resolve relative target paths from that directory and require the target project to exist. `--global` activates in `~/.agents/skills/` using the same registry, rather than selecting another registry.

### Context commands

```text
dotai context add [target] (--registry | --source SOURCE)
dotai context sync [target] (--registry | --source SOURCE)
dotai context remove [target]
dotai context status [target]
```

Exactly one of `--registry` and `--source` is required for add/sync; both or neither are argument errors. Add selects new memberships; sync selects only existing entries needing updates; remove explicitly selects memberships to delete without a catalog argument. The proposed membership commands retain context's positional target, ownership checks, preview/confirmation, and Git recovery. None manages central registrations. See [registry-backed project context](#registry-backed-project-context) for its selection, snapshot, and provenance contract.

### Options and selection

All commands support `-h, --help`. `--all` selects every eligible visible skill on selection commands and is mutually exclusive with positional names; it never grants overwrite permission. On registry discover/list and skills list it includes hidden entries instead. Registration and activation pickers show names, full descriptions, source labels, and relevant backing/state/mode, sort names lexically, and start empty. Leaving an existing skill unselected never removes it during register/add. Exact explicit names may manage internal registrations; internal status never causes loading.

`--copy` and `--link` are mutually exclusive skills-add options. Each name may independently use a mode, but changing an existing activation's mode requires explicit removal and re-addition. Registry aliases are shown alongside their original source names. `--rename` is scoped to selected managed Git source skills, validates all mappings, and never modifies upstream; local live-source collisions require a distinct upstream name instead.

`--discard-local-changes` is limited to registry update of explicitly named managed Git entries. It is incompatible with `--all` and fails if any selected entry is live local. It permits replacing edited managed materializations only after all source and identity checks succeed, never development sources or project snapshots.

`--non-interactive` disables registry/skills pickers and conflict questions. Exact named operations already authorize the requested mutation without another confirmation. Missing selection or conflict input fails with guidance; it never implies consent to replace or rename. No prompts occur when stdin is not a TTY. Context's existing preview/confirmation contract is separate.

For registry/skills commands, no eligible choices or an explicitly submitted empty selection is a successful no-op. Cancelling before mutation exits 130. Invalid arguments, unknown explicit names, and unavailable selection input exit 2, except documented absent-name remove/unregister no-ops. Operational, integrity, and ownership conflicts exit 1. Success/unchanged exits 0; failures must set the process exit status. Neither removal nor unregistering offers a “break links” confirmation path.

No `--force`, `--yes`, custom registry location, JSON output, automatic source-retargeting, live-registration alias adaptation, or command for renaming a live registration is proposed. A changed source/ref/name requires deliberate detach/unregister/re-register or a distinct managed Git registration. There is no migration command or compatibility alias.

## Simulated terminal sessions

Every fenced `bash` block in this section is a **simulated transcript**, including output, cursor marks, and prompt responses. It is for reviewing the experience, not a shell script to paste. Projects in independent scenarios start with the state stated in the prose; revision labels such as `r1` are display abbreviations, not actual hashes.

### 1. Discover, then register from a source picker

Example source `github:acme/agent-skills#main` exposes independent skills `code-review`, `release-notes`, and an internal skill `review-core`. None declares dependencies.

```bash
$ dotai registry discover github:acme/agent-skills#main
Source: github:acme/agent-skills#main
Available skills:
  code-review    Review code changes
  release-notes  Draft release notes
1 internal skill hidden. Use --all to include it.
No registrations or target files changed.

$ dotai registry register github:acme/agent-skills#main
Source: github:acme/agent-skills#main (resolved commit 8c2e4a1...)
Select skills to register (Space to toggle, Enter to continue):
  [x] code-review    Review code changes
  [x] release-notes  Draft release notes
Selection: code-review, release-notes
Registered: code-review, release-notes
Registry: ~/.dotai/skills/
No skills activated. Next: dotai skills add

$ dotai registry register github:acme/agent-skills#main code-review
Already registered: code-review (same source identity)
No content refreshed. Use: dotai registry update code-review
```

For these managed Git entries, repeated registration is idempotent and does not become a disguised update. If a newer source revision is observed while discovering, report that `update` is required; do not alter the existing registration. Unselected skills, including `review-core`, remain unregistered.

### 2. Add from the central picker; reuse in another project

Start with scenario 1's registrations and empty project targets. `add` is incremental.

```bash
$ cd ~/work/checkout
$ dotai skills add
Target: ~/work/checkout/.agents/skills/ (links)
Select registered skills to add:
  [x] code-review    Review code changes
  [ ] release-notes  Draft release notes
Selection: code-review
Linked: code-review -> ~/.dotai/skills/code-review

$ dotai skills add code-review --target ~/work/dashboard
Target: ~/work/dashboard/.agents/skills/ (links)
Linked: code-review
Used registered content; no source fetch.

$ dotai skills list
Target: ~/work/checkout
NAME         MODE  STATE
code-review  link  current

$ dotai registry list --all
Registry: current user
NAME           BACKING      REVISION  SOURCE
code-review    managed Git  r1        github:acme/agent-skills#main
release-notes  managed Git  r1        github:acme/agent-skills#main

$ dotai skills add code-review
Already linked: code-review
No changes.
```

### 3. Explicit names, no-input behavior, and global activation

```bash
$ dotai skills add release-notes --global
Target: ~/.agents/skills/ (links)
Linked: release-notes
Registry unchanged.

$ dotai skills add --non-interactive
Error: choose registered names, or use --all; a picker is unavailable.
Example: dotai skills add code-review release-notes --non-interactive

$ echo $?
2

$ dotai skills add unknown-skill
Error: registered skill 'unknown-skill' not found.
Inspect: dotai registry list
To acquire a source: dotai registry register SOURCE
No target files changed.

$ dotai registry register ./my-skills code-review --global
Error: --global targets agent activation; register always uses the user registry.
No changes.

$ dotai skills add --target ~/work/checkout --global code-review
Error: --target and --global are mutually exclusive.
```

### 4. Copy into a project and refresh it explicitly

Start with registry `code-review` at r1 and an empty `~/work/docs` target. Later, their source advances.

```bash
$ dotai skills add code-review --copy --target ~/work/docs
Copied: code-review (r1)
Copies are snapshots. Registry updates will not change this target.

$ dotai registry update code-review
Fetching recorded source: github:acme/agent-skills#main
Updated: code-review r1 -> r2
Known linked targets: 2; they now use the published registry content.
Known copied targets: 1; snapshots unchanged.

$ dotai skills list --target ~/work/docs --all
Target: ~/work/docs
NAME         MODE  STATE
code-review  copy  update available

$ dotai skills refresh code-review --target ~/work/docs
Refreshed copy: code-review r1 -> r2
No source fetch. Registry unchanged.

$ dotai skills refresh release-notes --global
Error: 'release-notes' is a link. Update shared content with:
  dotai registry update release-notes
No changes.
```

Linked-target counts are known references, not a claim that Dotai has scanned every filesystem or every agent has reloaded instructions. Ordinary registry updates do not enter project directories to rewrite lockfiles.

To make an independent copy of an already-added linked skill, remove that target's activation and add the same name with `--copy`. This changes only the selected skill's mode. Updating a registration changes the shared registry content, so existing symlinks see the update automatically. Existing copies stay unchanged until `refresh` replaces them with the current registered content.

For a managed Git registration, if the shared registry/cache has local edits, preserve them outside managed paths before proceeding. Removal unlinks the target without deleting those shared bytes, but adding a copy requires a verified registry baseline. Back up shared edits and reconcile them with the original source, or explicitly restore source content through the [cache recovery flow](#8-cache-edits-are-shared-edits-with-explicit-recovery), before copying. These steps do not turn unverified shared edits into a clean snapshot.

```bash
$ dotai skills remove code-review --target ~/work/checkout --non-interactive
Removed link: code-review
Registry and other targets unchanged.

$ dotai skills add code-review --copy --target ~/work/checkout
Copied: code-review (r2)
Target now uses independent snapshots. Other targets unchanged.

$ dotai skills list --target ~/work/checkout --all
Target: ~/work/checkout
NAME         MODE  STATE
code-review  copy  current

$ dotai skills list --target ~/work/dashboard --all
Target: ~/work/dashboard
NAME         MODE  STATE
code-review  link  current
```

### 5. Reconcile a name conflict without replacing the first skill

Start with `code-review` registered from Acme. A second source exposes another `code-review`. This independent flow adds the second registration to `~/work/labs`.

```bash
$ dotai registry register github:otherco/toolbox#main code-review
Error: registry name 'code-review' belongs to github:acme/agent-skills#main.
Incoming: code-review from github:otherco/toolbox#main
Choose a unique name explicitly, for example:
  dotai registry register github:otherco/toolbox#main code-review --rename code-review=otherco-code-review --non-interactive
No registrations changed.

$ dotai registry register github:otherco/toolbox#main
Select skills to register:
  [x] code-review
Selection: code-review
Name conflict: code-review
Action (Rename incoming / Cancel): Rename incoming
Registered name: otherco-code-review
Materialized directory and SKILL.md name: otherco-code-review
Original source identity remains: code-review from github:otherco/toolbox#main
Literal prose, scripts, and external references will not be rewritten.
Register with this naming adaptation? (y/N): y
Registered: otherco-code-review (source name: code-review)

$ dotai skills add otherco-code-review --target ~/work/labs
Linked: otherco-code-review

$ dotai registry update otherco-code-review
Fetching: github:otherco/toolbox#main
Looking up source name: code-review
Updated: otherco-code-review r1 -> r2 (materialized name retained)
```

The explicit `--rename` command shown in the first error is the deterministic equivalent of the interactive answer. An invalid alias such as `OtherCo_Review` fails name validation; it is not sanitized automatically.

### 6. Self-contained skills; no automatic dependency loading

Independent source `./team-skills` initially declares `metadata.dependencies: [helper]` in `deploy-check`. Registration refuses this unsupported declaration rather than installing a partial skill or loading another skill automatically.

```bash
$ dotai registry register ./team-skills deploy-check
Error: 'deploy-check' declares unsupported metadata.dependencies.
Bundle supporting files inside the skill, or remove the declaration and manage
separate skills explicitly. Dotai does not load dependencies between skills.
No registrations changed.
```

The source author moves the required supporting code into `deploy-check/scripts/`, updates its instructions to use the relative resource path, and removes the dependency declaration. Dotai does not perform that source edit.

```bash
$ dotai registry register ./team-skills deploy-check
Registered: deploy-check (live local toolbox, including scripts/)

$ dotai skills add deploy-check --target ~/work/service
Linked: deploy-check

$ dotai skills remove deploy-check --target ~/work/service
Removed link: deploy-check
Registry unchanged.

$ dotai registry unregister deploy-check
Unregistered: deploy-check
```

A separately registered `helper` would remain unchanged throughout. Selecting multiple independent skills is supported, but selecting one never selects another.

### 7. Protect edited copies and unmanaged paths

Start with a copied `code-review` in `~/work/docs`; its local `SKILL.md` has been edited. Registry content has advanced. User backup commands below are illustrative manual actions, not actions Dotai performs automatically.

```bash
$ dotai skills refresh code-review --target ~/work/docs
Error: owned copy 'code-review' differs from its recorded snapshot.
Changed: .agents/skills/code-review/SKILL.md
No copies changed. Preserve your edits outside .agents/skills/, move the edited
directory aside, then rerun refresh to recreate the missing owned copy.

$ mkdir -p ~/skill-backups/docs
$ mv ~/work/docs/.agents/skills/code-review ~/skill-backups/docs/code-review-edited
$ dotai skills refresh code-review --target ~/work/docs
Recreated owned copy: code-review (current registered revision)

$ dotai skills add release-notes --target ~/work/docs
Error: .agents/skills/release-notes already exists and is not owned by this target lockfile.
No files adopted or overwritten. Move the directory aside before adding this name.
```

`remove` also refuses an edited owned copy; moving it aside lets `remove` clear the missing owned entry safely. Removing a link unlinks the managed symlink from the target, so it does not leave a dangling symlink. There is no copy overwrite flag. A missing owned copy can be recreated by `refresh` only if its registration identity is still available and its destination is unoccupied.

### 8. Cache edits are shared edits, with explicit recovery

This example uses a managed Git registration. Editing its linked skill edits the shared managed bytes and is treated as cache drift. Live local development edits are expected source changes and do not use this discard/recovery flow.

```bash
$ dotai registry update code-review
Error: registered content 'code-review' has local changes.
Linked projects may already see those edits. No registered content replaced.
Back up your edits, then explicitly authorize replacement from the recorded source:
  dotai registry update code-review --discard-local-changes

$ cp -R ~/.dotai/skills/code-review ~/skill-backups/code-review-cache-edited
$ dotai registry update code-review --discard-local-changes
Fetching recorded source: github:acme/agent-skills#main
Discarding edited registry bytes: code-review
Published: code-review (validated source content)
Linked targets now use this content. Project copies unchanged.
```

The flag covers only explicitly named registrations; the result must name every discarded entry. It never discards edits in unrelated registrations. Permissions may discourage managed Git cache edits, but digest checks remain necessary. Never apply this recovery operation to a live local registration.

### 9. Independent updates, failure, and pin behavior

Start with linked `code-review` at r2 and a separate registered `release-notes`. A new source revision changes only the selected skill's self-contained toolbox.

```bash
$ dotai registry update code-review
Error: source unavailable: github:acme/agent-skills#main (authentication failed)
Not updated: code-review
Previous published content remains available to existing links.

$ dotai registry update code-review --non-interactive
Fetching recorded source: github:acme/agent-skills#main
Updated: code-review r2 -> r3
Existing project and global links now use the published content.
No target paths or manifests changed. Project copies unchanged.

$ dotai registry register github:acme/release-skills#8c2e4a1b9d3f6a2c7e0b4d5f8a1c3e6b9d2f0a4c release-audit
Registered: release-audit (commit pin: 8c2e4a1...)

$ dotai registry update release-audit
Unchanged: release-audit (recorded commit pin retained)
```

`release-notes` is not updated even if it comes from the same source repository. Linked activations do not need to be detached for a valid content update. If an upstream revision introduces a nonempty dependency declaration, validation fails and the previous published skill remains available; `--discard-local-changes` cannot bypass source validation.

### 10. Remove activation, then unregister safely

Independent example: `code-review` is linked only in `~/work/checkout`; a copied snapshot also exists in `~/work/docs`.

```bash
$ dotai registry unregister code-review
Error: code-review has an active managed link.
  ~/work/checkout/.agents/skills/code-review
Remove activation first:
  dotai skills remove code-review --target ~/work/checkout
No registrations changed.

$ dotai skills remove code-review --target ~/work/checkout --non-interactive
Removed link: code-review
Registry unchanged.

$ dotai registry unregister code-review --non-interactive
Unregistered: code-review
Known copied snapshot retained: ~/work/docs
Its refresh is unavailable until the same source identity is registered again.

$ dotai skills remove code-review --target ~/work/docs --non-interactive
Removed unchanged copy: code-review
```

An unknown already-unregistered name is reported as absent, successful no-op for `unregister`; `remove` likewise treats an absent managed name as unchanged if there is no unmanaged destination at that name. Neither command deletes a same-name unmanaged path.

### 11. Moved projects and uncertain references

Independent example: the central state's target records remember `~/work/old-checkout` for a registration, but Dotai cannot read that path. No filesystem-wide discovery is implied.

```bash
$ dotai registry unregister code-review
Error: cannot verify recorded target ~/work/old-checkout (not found).
The project may have moved; its links may still be active elsewhere.
No registrations removed. Rerun add from the moved project to reconcile its identity.

$ dotai skills add code-review --target ~/archive/checkout
Found matching target identity formerly recorded at ~/work/old-checkout.
Verified existing managed links and manifest at ~/archive/checkout.
Updated known target location; content unchanged.

$ dotai skills remove code-review --target ~/archive/checkout
Removed link: code-review

$ dotai registry unregister code-review
Unregistered: code-review
```

A permanently deleted target requires administrative recovery of its central target record after the user verifies deletion; no ordinary `--force` escape hatch is proposed. This conservative limitation is a review decision, detailed under [references](#reference-tracking-and-portability).

### 12. Older installations are outside the new command contract

This breaking release does not inspect, convert, or preserve compatibility with older lockfiles. Users upgrading from the previous CLI must manually resolve any old installations that conflict with the new layout. The new CLI does not provide migration commands, deprecated aliases, or custom errors for retired commands. An old command such as `install` or `uninstall` fails as an unknown command.

### 13. Review selection and cancellation before a bulk operation

Independent example with three visible registrations and no local target activation. Pickers apply only the selected incremental operation.

```bash
$ dotai registry update
Select registered skills to update:
  [x] code-review
  [ ] otherco-code-review
  [ ] release-notes
Selection: code-review
Fetching recorded source: github:acme/agent-skills#main
Unchanged: code-review

$ dotai skills add --all --target ~/work/sandbox
Linked: code-review, otherco-code-review, release-notes

$ dotai skills remove --target ~/work/sandbox
Select target skills to remove:
  [ ] code-review
  [ ] otherco-code-review
  [ ] release-notes
^C
Cancelled. No activation changed.

$ echo $?
130

$ dotai skills remove --all --target ~/work/sandbox
Removed links: code-review, otherco-code-review, release-notes
Registry unchanged.
```

### 14. Develop a registered local skill across selected projects

Independent example: `~/work/my-skills/skills/code-review` is an editable toolbox. Project A uses it live; B takes a snapshot; C receives no activation.

```bash
$ dotai registry register ~/work/my-skills code-review
Registered: code-review (live local)
Source: ~/work/my-skills/skills/code-review
No skills activated. Edit the source to develop this skill.

$ dotai skills add code-review --target ~/work/project-a
Linked: code-review -> ~/.dotai/skills/code-review
Backing: live local source; future source edits are visible through this link.

$ dotai skills add code-review --copy --target ~/work/project-b
Copied: code-review (source digest r1)
Snapshot stays unchanged until explicit refresh.
```

Urban edits `SKILL.md` and a supporting script in the source checkout. No Dotai command is required for those bytes to be visible in project A. Project B stays at r1, and C has no skill. The source edit itself is not performed by this simulated transcript.

```bash
$ dotai registry list
NAME         BACKING     CURRENT  LAST OBSERVED
code-review  live local  r2       r1
Source changed since last validation; this is expected development activity.

$ dotai registry update code-review
Validated live local source: code-review (r2)
Observation recorded. No source content written or fetched.
Existing links already use the source bytes. Snapshots unchanged.

$ dotai skills refresh code-review --target ~/work/project-b
Refreshed copy: code-review r1 -> r2
No source fetch or source edits.
```

### 15. Add routed context, then update only selected stale copies

Start with scenario 14's registration at r2 and empty context in `~/work/project-d`. Initial addition is separate from sync.

```bash
$ dotai context sync ~/work/project-d --registry
No added context skills need updates. No project files changed.
To add project context: dotai context add ~/work/project-d --registry

$ dotai context add ~/work/project-d --registry
Catalog: current user's registered skills
Select new skills to add as project context:
  [ ] code-review  Review code changes (live local)
Selection: code-review
Preview:
  Copy complete toolbox: code-review (r2)
  Record context ownership and original source identity
  Add route in AGENTS.md to .agents/context/project-skills/code-review/SKILL.md
Apply additions? (y/N): y
Added project context: code-review
Ordinary skill activations and registry unchanged.
```

Urban also adds a registered `testing` skill to D using context add. Later both sources advance; an already-current `release-notes` is installed in D, and a newly registered `deploy-check` has never been added there. Only `code-review` and `testing` appear as sync choices.

```bash
$ dotai context sync ~/work/project-d --registry
Select added context skills to update (unchecked entries stay installed):
  [ ] code-review  r2 -> r3
  [ ] testing      t1 -> t2
Selection: code-review
Preview:
  Update code-review: r2 -> r3, including its owned route/provenance
  No skills added or removed
Apply updates? (y/N): y
Updated: code-review
Skipped update: testing (t1 retained; toolbox and route unchanged)

$ dotai context sync ~/work/project-d --registry
Select added context skills to update (unchecked entries stay installed):
  [ ] testing  t1 -> t2
Selection: none
No project files changed. testing remains installed at t1.
```

Project A's live link already reaches the local source changes. D changes only after selected updates are confirmed; B's ordinary copy remains independently controlled by skills refresh. A separate `dotai context remove ~/work/project-d` operation can explicitly select and preview removal of owned context; skipping sync never does so.

```bash
$ dotai registry unregister code-review
Error: code-review has an active managed link in ~/work/project-a.
Remove activation first. Context snapshots do not block unregistering.

$ dotai skills remove code-review --target ~/work/project-a
Removed link: code-review

$ dotai registry unregister code-review
Unregistered: code-review
Development source directory unchanged. Project snapshots retained.
```

D's context toolbox and route remain installed and are reported as retired/unavailable, not offered as an update or removed. B can still list/remove its clean ordinary copy offline. Updating either snapshot again requires a matching source identity in the explicitly selected catalog; a same-name registration from a different origin is an identity conflict.

## Names, provenance, and renaming

### Identity and uniqueness

A source skill's identity consists of its canonical source descriptor (including requested ref and selected source namespace), original declared name, and discovered relative skill path. A content revision is separate from identity: a moving branch can yield new bytes without becoming a different registered skill. Store the resolved Git commit alongside the requested ref; never replace the requested branch with that commit when recording update policy.

Normalize only proven equivalent locators, such as supported hosted shortcuts and their canonical clone URLs. Do not guess that separate forks, SSH and HTTPS credentials, different refs, or relocated local directories identify the same source. Local registration records the resolved original development directory and exposes that directory live. Until explicit relocation with `registry update NAME --path TOOLBOX`, moving/deleting it leaves an unavailable registration and broken source-backed links; it does not silently switch to cached bytes or another same-name directory. Registry commands never move or delete that source. Ordinary local content edits keep the same identity and become visible through links without `registry update`.

Registry names are unique across all registrations for this user, including internal skills. Source-local names can collide across repositories. Never choose the first discovered source, silently suffix names, substitute an unrelated registration, or overwrite one source with another. Reject duplicate source names exposed at different paths as ambiguous rather than relying on discovery precedence to select one.

One source identity has one registered name. Registering it again reuses that name. Attempting a second alias for the same identity fails with the existing name. Registering an existing identity does not republish managed Git content or change its recorded observation. Live local content may already have changed independently. A changed source path/name at the recorded identity is an update error requiring explicit reconciliation; do not infer an upstream rename from similar content.

### Materialized naming adaptation

For a managed Git registration using `--rename code-review=otherco-code-review`, Dotai preserves original source name/path/ref in provenance, writes a registry toolbox directory named `otherco-code-review`, and sets that materialized `SKILL.md` frontmatter `name` to `otherco-code-review`. The upstream source and its working tree remain untouched. Each update starts from pristine source bytes and reapplies the recorded adaptation, preserving unrelated frontmatter fields, body text, resources, and file modes.

Do not rewrite literal skill names in prose, scripts, tool configuration, sibling paths, or external consumers. A relative resource inside the toolbox remains relative; a hard-coded path involving the old name may break. Renaming is suitable only when the user accepts that limitation. An explicit `--rename` authorizes the stated metadata changes; interactive renaming explains them before acceptance. Dotai does not claim that a metadata rename proves semantic compatibility. If references require coordinated upstream changes, recommend distinct upstream names instead.

`--rename` is scoped to selected skills from the source passed to `register`. It changes only the materialized name field and directory; no cross-skill metadata is resolved or rewritten. Conflicting duplicate source names cannot be disambiguated by `--rename`; narrow the source locator to the intended skill.

Live local registrations do not support `--rename`: source directory, declared name, and registered name must agree, and Dotai must never rewrite the editable source. A local name conflict requires a deliberate source rename outside Dotai, or a distinct upstream name. Silently introducing an adapted copy would break live synchronization. There are no project-only aliases in this version. Project destination names, registry names, and materialized frontmatter names agree. To choose another name later, detach links, remove/refresh relevant copies deliberately, unregister, and register anew. Copied provenance retains original identity even if that registry name is later reused by a different source; a refresh must reject the identity mismatch.

## Independent skills and shared updates

### Independent-skill contract

- Every registry entry and target activation is explicitly selected by name, picker, or `--all`. There are no implicit entries, direct/dependency roles, dependency edges, or parent ownership counts.
- `metadata.dependencies` must be absent or an empty array when registering or updating a selected skill. Reject any other value with actionable guidance; do not silently ignore a declaration, resolve its locators, or fetch its contents. Apply this policy in the skills domain after shared frontmatter decoding so it does not change `dotai context` behavior. Empty legacy arrays may be preserved unchanged. The shared decoder must preserve enough information for this skills-specific rejection without adding dependency resolution or requiring `dotai context` to enforce the restriction.
- Discovery may report an unsupported declaration, but never follows it. A prose reference to another skill is ordinary content; Dotai neither loads it nor promises that it is available. Supporting files needed for a self-contained skill belong inside that toolbox.
- `add` uses only selected registry entries without fetching sources. One selected name may be linked while another is copied. A mode conflict exists only when attempting to change an already activated name's mode; remove that activation before adding it in the other mode.
- `refresh` replaces only selected owned copies from their matching registry identities. It does not refresh other names or require their selection. Missing copies can be recreated after the documented ownership, identity, and destination checks.
- `remove` deletes only selected target activations and their ownership records. It does not prune any other skill. `unregister` deletes only selected registrations after link-reference and integrity checks. Copies alone do not block unregistering; other registered skills never block it through declared dependencies.
- Internal status controls visibility only. Internal skills can be selected explicitly and managed independently; `--all` continues to exclude them for selection commands. Registering or adding an internal skill never changes its ownership category because no such categories exist.

### Live local development

A live local registration points at an existing canonical skill toolbox in a development checkout. Its stable entry under `~/.dotai/skills/NAME` is an owned reference to that source, not a copied cache. A project skill link resolves through that entry to the same source bytes. Supporting scripts, references, and assets remain in the toolbox and follow the same relationship.

Editing the source is the intended development activity. Those edits reach every linked project immediately at the filesystem level, including edits made through a project link. Commands explain that linked edits affect the shared development source. The user should ordinarily edit and version the development checkout. Dotai never writes, resets, fetches into, or deletes that checkout. Copies and context snapshots remain unchanged, and unrelated projects acquire no availability.

Registration and new consumption validate names, identity, manifests, independent-skill metadata, path containment, and supported resources. Registry list distinguishes expected source changes since last observation from invalid/missing local sources and managed Git cache corruption. `registry update` without `--path` on a live entry only validates and records a new observed digest; it does not gate visibility or make edits live. Its last-observed digest is diagnostic metadata, never an immutable revision that a current link claims to use.

There is no validation gate or atomic publication around the user's own file edits: linked agents can see incomplete or temporarily invalid development content. Dotai must not claim a last-known-good fallback for a live source. Copy/refresh/context add or sync compare complete source-before, staged-copy, and source-after inventories and fingerprints, rechecking root identity and link containment. All three must agree within at most three capture attempts or the command fails before target writes. These checks detect observed changes and do not promise an instantaneous snapshot. Consumers use a registry-owned snapshot operation rather than implement separate capture rules. Rechecking cannot promise a global instantaneous snapshot or prevent edits after capture. Moving a local toolbox is explicitly reconciled with `registry update NAME --path TOOLBOX`; renaming or other identity changes still require explicit reconciliation. Never infer identity from similar content.

### Explicit local relocation

`dotai registry update NAME --path /new/source/NAME` declares that an existing local registration now lives at this actual toolbox directory containing `SKILL.md`. Exactly one explicit name is required; reject `--all`, picker selection, multiple names, `--discard-local-changes`, and managed Git registrations. Validate the canonical destination, directory/name agreement, declared name, independent-skill metadata, complete toolbox and source containment before publication. Content may differ; record the validated destination's observed digest. Neither source toolbox is moved, edited, or deleted by Dotai.

Preserve the registered name, registration ID, registry ID, stable registry entry, and all known usage. Verify the existing reference against recorded ownership without reading the former toolbox, which may already be absent. Revalidate destination identity/content and registry generation under the writer lock, publish the stable reference, save central authority, then verify. Filesystem and JSON replacements are separate; failures stop with affected paths and scoped manual recovery guidance. Never adopt an unexpected reference or inconsistent ownership.

Keep full prior local source identities scoped to this registration across repeated moves. The registry alone owns continuity matching. Ordinary copies and registry-backed context captured before moves can later refresh/sync from the current source with existing stable-capture, ownership, local-edit, preview and confirmation protections. Relocation writes no project manifests, provenance, copied content, routes or context manifests. Identical content with unchanged relevant metadata offers no context update and causes no metadata-only project churn. Unselected snapshots remain unchanged. Direct-source context stays on its recorded source.

Names or digests alone cannot prove continuity. Unregistering drops this registration's relocation history; an unrelated source reusing the name cannot reconnect old snapshots. Preserve exact same-origin re-registration behavior. Context remains portable and readable without its originating registry; report that explicit reassociation is required before updating when continuity cannot be established. No reassociation CLI is added.

### Updating selected registrations

`dotai registry update NAMES...` operates only on selected entries. `--all` selects all visible entries; internal registrations can be named explicitly. Validate all selected entries before mutating registry state. A failed local validation cannot roll back external edits that already occurred, but it leaves Dotai's observations, managed publications, and target snapshots unchanged.

For managed Git entries, fetch recorded source policies. A full commit pin remains pinned; a branch, tag, or omitted ref is re-resolved according to its recorded locator. Tags are not assumed immutable. Show old/new resolved commits and digests. A missing skill, invalid manifest, changed original name/path, unsupported dependency declaration, or unavailable pin is an error, never automatic unregistering or source retargeting. Publish complete validated toolboxes, reapplying any recorded managed naming adaptation.

For live local entries, validate and report the current source digest without source writes or publication. `--discard-local-changes` is invalid for any selection containing a live entry. Repeated registration is not an update operation; source edits remain immediately visible regardless of which command last observed them.

Each managed Git skill is an independent publication unit. Source acquisition may be shared for efficiency, but sharing a repository never authorizes refreshing an unselected sibling, changing its metadata, or registering newly discovered skills. Local observations are similarly limited to selected entries.

Publishing managed content changes all existing project/global links to that name. Copies remain snapshots until `skills refresh`; context remains a snapshot until an explicit context sync. Registry updates never enter project directories or rewrite consumer manifests. Report known ordinary linked-target counts without claiming that every agent has reloaded instructions. Reference tracking protects unregistering names with known links; there is no dependency graph or coordinated multi-skill update.

## Storage and ownership

### Proposed locations and responsibilities

| Location | Responsibility |
| --- | --- |
| `~/.dotai/skills/NAME/` | Stable consumer link destination: an owned source reference for live local entries, or a complete managed Git materialization, potentially through versioned storage. |
| `~/.dotai/skills-state.json` | One versioned central state: registration entries, known targets and their usage records, and one registry ID/generation. No persistent transaction journal or operation-recovery fields are required. Usage records never establish authority over target bytes. |
| Private storage under `~/.dotai/` | Validated captures, managed Git staging/revisions, integrity baselines, and mutation coordination. Exact layout is private to the registry. |
| `PROJECT/.agents/skills/NAME/` | Managed project symlink or complete copy. Preserve all toolbox resources, not only SKILL.md. |
| `PROJECT/dotai-lock.json` | Local, untracked target ownership manifest v2; no conversion from the old v1 lockfile. Each independently activated checkout/worktree has its own target ID. |
| `~/.agents/skills/NAME/`, `~/.agents/.dotai-lock.json` | Explicit agent-global activation and ownership using the same central registry. |
| `PROJECT/.agents/context/project-skills/`, `project-skills.json`, root `AGENTS.md` routes | Context-owned copied toolboxes, separate versioned provenance/ownership under `.agents/context/`, and routing. No live links in the context workflow. |

The registry owns records and stable entries, not the original local development checkout. Managed Git content is a materialization and is not the editable source. Never mutate original sources or retained reference repos. Registration changes no project files, routes, or global discovery paths. A temporary cache or captured snapshot never becomes the recorded original source. The registry exposes one public catalog and snapshot interface to both consumers; neither consumer relies on its filesystem layout.

### Central state schema sketch

The decision record's [Effect Schema implementation contract](decisions/registry-safety.md#appendix-effect-schema-implementation-contract) specifies field-level documentation stubs and v2-only context rules. Policies reflect Urban's approvals; routine field-level choices are specified implementation defaults, not claims that production code exists or that every internal field received separate explicit approval.

Registrations and usage are separate concerns within one authoritative file, not separate JSON files. The approved envelope has five fields: numeric `version: 2`; `registryId`, a UUID created once at initialization; `generation`, a UUID replaced on each successful state-changing save; `entries`, a required object keyed by registered skill name whose records include `registrationId` and discriminated backing data; and `targets`, a required object keyed by target UUID whose records include canonical target path and `skills` usage. Both maps are required even when empty. No-ops preserve generation. Missing required or unsupported fields fail validation rather than imply empty state. This central format does not convert old ordinary skill lockfiles. The linked contract specifies flattened registration/backing and target-usage defaults alongside the exact fingerprint representation. The domain owners remain separate; the central persistence boundary validates and saves their combined state together.

Approved schema direction: central state, ordinary activation manifests, and context manifests are each explicitly versioned and reuse shared source-identity definitions. Link and copy activations are distinct discriminated variants with mode-specific required fields. Context supports only the new v2 format. V1/unknown/corrupt manifests stop with manual recreation guidance and are never interpreted as empty or automatically overwritten. Current-format writes retain preview/confirmation, local-edit protection, and unselected provenance. Field-level schema defaults are specified in the linked contract; no context compatibility reader, converter, or legacy digest bridge is included. Valid central v1 records are read without rewriting and upgraded to central v2 on the next state-changing save, preserving IDs, generation until a change, entries, and target usage.

The approved five-field central envelope remains authoritative. The linked schema contract flattens discriminated backing/source data and target usage instead of retaining the earlier nested JSON sketch. Individual safe writes and manual recovery require no persistent operation-recovery fields or transaction journal.

A live-local entry retains its current canonical source path, relative skill path, original name, last observed digest, and registration-scoped previous source identities. Central v2 requires a previous-identity array, initially empty; v1 records acquire an empty array in memory. Reject malformed history, repeated identities, identities with another skill name, and ambiguous identity claims across registrations. It has no content pin, naming adaptation, or discard policy. Current content must be read from the source, not guessed from that observation. A managed-git entry retains requested ref and resolved content separately. Requested-ref variants are `default`, `named` (branch/tag), and `commit` (a full verified commit ID); preserve a display locator without credentials. Each entry is explicitly registered; there are no dependency or ownership-role fields. Store source/adapted digests separately for managed entries. Never serialize transient fetch credentials or temporary directories.

Each target key matches `targetId` in that target's ownership manifest. `path` is its canonical target location; `skills` records owned names, modes, and the registration IDs observed at activation. A linked usage must resolve to the matching current registration; a missing or mismatched linked registration is an integrity conflict. A copied usage may retain an old registration ID after unregistering because copies survive independently. It neither blocks unregistering nor establishes identity for refreshing a copy; the target manifest retains the copy's original source identity. These records locate known consumers; the target manifest plus filesystem evidence remains the authority for target mutations.

Registry-backed context extends its own manifest with a catalog-source variant and per-entry original identities/snapshot digests; it does not embed this central schema or duplicate its target tracking. Context snapshots are not ordinary skill activations and do not add blocking target references. Schema evolution must retain supported direct-source acquisition while applying the revised membership/update semantics, and reject unknown/corrupt formats. Only the new context v2 format is supported. Reject v1/unknown/corrupt manifests with actionable manual recreation guidance, without interpreting them as empty or overwriting them. No migration or digest bridge is provided. Supported direct-source acquisition remains a catalog option independent of old-format compatibility.

### Target manifest sketch

The v2 activation implementation contract is a target ID plus a skill-name map directly containing distinct link/copy variants. The slimmer schema avoids repeating the materialized name or wrapping each value in another activation object; see the linked field-level stubs.

The final codec should reuse the provenance domain model rather than duplicate normalization logic. Copy entries need original identity, materialized name, snapshot revision, and integrity baseline so removal and drift reporting work after unregistering. If frontmatter provenance metadata is needed to establish origin, define its exact field and compatibility impact before implementation; the target manifest remains the authority for Dotai ownership. Relating a copy to the currently available registry entry is an identity lookup, never a same-name guess. Re-registering the same source identity under the same materialized name can resume refresh even with a new registration ID; a different alias requires explicit removal/re-addition.

Link entries represent a live relationship and do not claim to pin bytes. Managed Git content revisions come from the current publication; live local content comes from the current source. A last-observed revision is diagnostic only and cannot be reported as pinned content after a registry update or external local edit. The target manifest records activation ownership, not a dependency graph, so ordinary shared updates do not invalidate other target records.

An entirely absent central state/store represents empty state. An absent target manifest means no owned target entries, so existing destination paths remain unmanaged. A missing central state file alongside existing managed storage is an integrity error; never interpret lost reference tracking as proof that no links exist. Initialize the central state with both `entries` and `targets`, even before the first activation. Missing required sections, malformed files, and unknown schema versions are errors; never treat them as empty and overwrite them. Deterministic serialization sorts names and target IDs. The approved [exact toolbox fingerprint format](decisions/registry-safety.md#exact-toolbox-fingerprint-format) uses `dotai-toolbox-v1`, unsigned UTF-8 path sorting, compact JSON-array/LF headers and length-framed raw file bytes. It covers all files/directories/hidden resources below the root, execute-bit status, and literal allowed link destinations. SHA-256 is stored as `{ format: "dotai-toolbox-v1", sha256: "<64 lowercase hex characters>" }`. Timestamps, ownership, and directory modes do not count; no Unicode/content normalization conceals changes. Digests detect changes/drift rather than authenticate sources; no legacy digest bridge is included. Stable capture, boundary validation, source identity/containment, and safe links follow the linked contract through their respective owning modules. Reject unsupported special files and unsafe/duplicate/unrepresentable paths. Distinguish the deliberately owned root reference of a live registration from internal links, revalidate new consumption, and preserve only safely contained internal relative resource links.

### Reference tracking and portability

Each successful activation records a target ID in the target manifest and its canonical location and skill usage in the central state's `targets` section. The target manifest plus filesystem evidence controls whether a path can be changed. Registry membership alone does not grant target ownership, and a central target record alone does not authorize deletion of target files.

Before unregistering, verify all recorded relevant link paths and manifests. Healthy active links block. A location that is missing, unreadable, or inconsistent is uncertain and blocks removal, rather than being silently pruned. A readable target proving a name was removed may reconcile its stale central usage record. Running `add` or `list` in a moved target can reconcile its location only when the matching target ID, manifest, and actual links agree and the former location is absent. Two extant locations with the same ID are a conflict, not an automatic move; report both for manual reconciliation. `list` is otherwise read-only; central target-location reconciliation must be announced and must never change skill content.

For the first release, there is no automatic filesystem scan and no public “forget all references” flag. A permanently deleted project with an uncertain record requires documented administrative recovery: back up the complete central state file, verify deletion independently, remove only the obsolete target usage record while preserving all registrations and other target records, and rerun validation. Perform recovery with no concurrent Dotai writers. Never hand-edit registration IDs or active link targets to bypass a conflict. A future scoped `forget-target` command could replace this recovery process; approving that extension is outside this proposal.

Dotai can protect known managed links; it cannot discover arbitrary manually created symlinks, manually copied target manifests, or links on disconnected filesystems. Explain that limit in unregister help, without promising universal dangling-link prevention. Manual links are outside tracked ownership.

Project links use absolute stable registry paths and are machine-specific. Keep both ordinary `.agents/skills/` activations and `dotai-lock.json` untracked using the documented ignore rules below; this feature does not automatically change `.gitignore` or Git tracking. Copies are self-contained toolboxes, although their original local path or private Git source may be unavailable elsewhere. Copy manifests contain portable provenance where possible but are local activation records; the central state, including registry IDs and target locations, is machine state. A deliberately relocated/copied project with its copy manifest can still list/remove unchanged copies offline; refreshing requires the same identity registered on the current machine. Do not confuse this manual portability with automatic inheritance into new worktrees. Team-wide tracked project guidance continues to belong to `dotai context`.

### Git worktrees: documented independent-target workflow

**Confirmed first-release decision: document the workflow without adding Git-worktree-specific mechanisms.** Each working directory, including a main checkout and each linked worktree, is an independent target under the normal canonical-path and target-ID rules. Git repository or branch membership grants no activation ownership. Dotai does not discover sibling worktrees, infer shared identities, inherit ordinary skill selections, install Git hooks, wrap Git worktree commands, or automatically reconcile removed worktrees. Git-aware identity storage and a public `forget-target` command remain deferred.

Users keep ordinary activations and their machine-specific ownership manifest untracked with these root `.gitignore` patterns:

```gitignore
/.agents/skills/
/dotai-lock.json
```

Ignoring only the skill directories is insufficient if the target-ID manifest is tracked and checked out into another worktree. Ignore rules do not untrack files already committed: existing tracking must be resolved deliberately by the user. Dotai neither edits `.gitignore`, stages/untracks files, nor automatically enforces these patterns. Do not ignore all of `.agents/`; `.agents/context/project-skills/`, `.agents/context/project-skills.json`, and the root `AGENTS.md` routes remain tracked project guidance.

A fresh worktree does not inherit ordinary activations or a target ID from Git when these paths are untracked. Run `dotai skills add` inside that worktree, or supply its explicit `--target`, to choose its skills. First activation creates its own manifest and target ID, records its canonical location in the central state's `targets` section, and uses the same shared registry. Linking the same local skill in two worktrees exposes source edits to both; their activation selections, copied snapshots, and ownership remain independent. Tracked context is present when included in the checked-out revision and does not create ordinary activation records or block unregistering.

If a user or worktree-creation tool manually copies local manifests or links, normal ownership/conflict rules apply. Two existing locations carrying the same target ID remain a conflict, not permission to adopt either location or silently mint a replacement ID. Do not automatically reuse a repository's main-checkout activation state. Keep live skill development sources in a stable checkout if consuming worktrees will outlive temporary source directories.

Before removing a worktree, explicitly detach every ordinary activation there and confirm cleanup succeeds. For a typical worktree with visible skills:

```bash
dotai skills list --all --target ~/work/storefront-feature
dotai skills remove --all --target ~/work/storefront-feature
git worktree remove ~/work/storefront-feature
```

If internal activations appear in `list --all`, remove them by exact name too: selection `--all` excludes internal skills. Preserve/reconcile any edited ordinary copies that prevent removal; do not proceed as though a failed cleanup succeeded. Detaching clears this worktree's usage records while leaving registrations and other worktrees unchanged. An empty local manifest may remain until the worktree is deleted; it must not retain active usage. Dotai never removes the worktree or deletes tracked context as part of skill cleanup. Context work should be committed or otherwise preserved through the user's normal Git workflow before deleting the directory.

If the directory is deleted first, an unreachable recorded link remains uncertain and can still block unregistering. Use the documented backed-up central-state administrative recovery after independently verifying deletion; no automatic Git-list/prune-based exemption or new cleanup command is included. Unregistering is blocked until every known linked target is detached or safely reconciled, including links in other worktrees. Copies and context snapshots alone do not block it.

## Failure and recovery contract

### Preflight and publication

These safe-write requirements govern Dotai-managed registry/skills mutations and stable snapshot capture. Urban approved a simpler safe-write/manual-recovery contract for this local personal tool, superseding the earlier automatic crash-recovery direction. There is no automatic completion/rollback, required persistent transaction journal/recovery engine, or operation-level process-crash recovery guarantee. Power-loss recovery is best effort/manual; disk failure has no guarantee. External local development edits remain immediate. Context retains preview, confirmation, write ordering, and Git/manual recovery and reuses applicable shared write mechanisms.

Before modifying managed content, resolve the requested selection, acquire needed sources, validate selected names/manifests, check all relevant managed/unmanaged destinations and drift baselines, and compute affected ownership. Any such preflight failure leaves live registration and activation state unchanged. Private staging/download files may have been created. No-op commands do not rewrite manifests or advance revision metadata gratuitously.

Use individual safe replacements with these observable properties; do not promise a transaction across content, ownership manifests, central state, and readers:

- Build and validate complete toolboxes before making them live. Do not truncate or overwrite an active SKILL.md/resource in place while fetching.
- Keep stable registry link destinations across content updates. Ordinary fetch/validation failures preserve the prior published skill. Publish each complete selected toolbox, including its own naming adaptation, independently.
- Coordinate all central-state mutations, including registration changes and target usage changes, through one persistence boundary and shared generation. Validate the combined next state and atomically replace the central JSON file under coordinated writer access; never persist registration and usage sections as independent authoritative writes. Coordinate target mutations separately, recheck generation/ownership before publication, and never lose another invocation's updates. Lock contention fails or waits for a bounded interval with a clear message.
- The approved coordination policy uses one per-user writer lock acquired once for the entire selected batch. Prepare/fetch/stage/validate before locking; acquire immediately when free or wait at most five seconds total under contention. Under lock reread generation, ownership, and destinations and reject stale plans before any live publication. Hold through independent per-skill publication/save/verification, stop on first failure, and release on finish/handled failure. Long batches block other writers; abrupt kills may leave stale locks requiring manual verification that no writer is active. Never break stale-looking locks automatically. External source edits remain possible. The linked record specifies lock-directory/owner-token and three-attempt capture defaults; these are implementation mechanisms under the approved coarse-lock policy.
- Retain previous managed content while replacing skill paths and saving lockfile ownership and central usage; verify success before cleanup. Do not label a failed ownership or central-state write as full success or delete an otherwise unrecorded active target link. Interruption between those individual writes may require manual reconciliation.
- If an I/O failure is caught after publication begins, stop further skills and report completed, failed, and verified-unchanged outcomes, distinguishing prior-version retention only when verified and manual recovery where required. Identify potentially inconsistent affected paths/ownership, available retained prior-content locations, and scoped inspection/repair steps before retry. Preserve user edits and unrelated central registry/target updates; never advise blindly restoring an entire central-state backup over later unrelated changes. Never print an unqualified “updated all” or an unsupported “nothing lost.” Exit 1 even when some independent skills completed; later failure does not undo completed skills.
- Document manual recovery after interruption. Ordinary integrity checks that find inconsistent or uncertain ownership/state report it and stop conflicting mutations with actionable guidance; retry must not treat broken metadata as empty. An abrupt process kill may print nothing, and the next invocation is not guaranteed to detect every partial state. Define retention, safe cleanup, and scoped manual instructions without requiring a persistent journal or a new repair/recovery command.

Readers may observe a new published version while already-open files/processes retain an older one. No guarantee is made that an agent reloads skill content, or that separate reads across multiple files/skills see one instantaneous snapshot. The linked contract specifies capability-based macOS/Linux local-filesystem support: destination-local staging, same-filesystem rename/replacement, symlinks, and exclusive private lock creation. Unsupported primitives fail clearly, without cross-device rename fallback or flush/power-loss guarantees. These individual safe writes do not establish a global transaction.

### Integrity and deletion

`list` reports missing links, wrong link destinations, edited copies, corrupt registry materializations, absent registrations, and orphaned/unmanaged paths distinctly. An absent registry entry never licenses deletion of an unmanaged directory. `remove` unlinks only a verified owned link itself, never follows it to delete registered bytes. A wrong-target/replaced symlink is a conflict. Missing owned paths can have ownership cleared by `remove` after ownership checks; unexpected paths cannot.

Default registry `update` refuses edited managed Git bytes in any selected registration. The explicitly named `--discard-local-changes` flow may replace those managed bytes only after source acquisition and all other checks succeed. Live local edits are expected development changes and are never discarded; selecting a live entry with this flag is an argument error. Never replace unselected siblings, even if they share a source checkout; their edits and revision metadata remain untouched. Backups are the user's responsibility before invoking the discard option. Never discard edits in original sources or project copies.

`refresh` and `remove` refuse changed copied bytes, including modified resources and unrecorded additions inside a managed toolbox. Moving the edited directory outside the managed destination preserves the work and creates a missing owned path that can be recreated/removed. The command must still refuse if something new occupies that path. `refresh` requires an available matching registry identity and validates that registry content before copying; `remove` of a clean copy requires no source fetch or live registration.

Unregistering removes registration authority and live materializations only when no known active or uncertain link needs them. For managed Git entries it also refuses edited materializations; back them up and use the explicit update discard flow before retrying. For live local entries unregistering removes only the owned source reference and registration metadata, never source bytes, even when they differ from the last observation. A genuinely missing registered materialization can have its registration cleared only after all link-reference and integrity checks pass; an unexpected replacement path is a conflict. Copied targets retain complete snapshots and provenance. Delayed private revision cleanup must never delete live content reachable from stable registered names. A subsequent absent-name unregister is harmless; an unknown name passed to update/add/refresh is an error.

### Representative interrupted-operation output

This is another **simulated transcript**, showing an operational failure rather than a preflight error. Safe-write defaults and scoped manual recovery follow the linked decision record; exact output paths and diagnostics depend on the observed failure.

```bash
$ dotai registry update --all
Preflight complete: 2 independent skills.
Published: code-review
Error publishing: release-notes (write failed).
Completed: code-review
Untouched: release-notes (previous published revision retained)
Run: dotai registry list --all
Retry the remaining skill: dotai registry update release-notes

$ echo $?
1
```

If preservation of the previous skill revision cannot be confirmed, output must instead say that manual recovery is required and identify affected paths/ownership, retained prior-content locations where available, and scoped inspection/repair steps before retry; it cannot print the “Untouched” claim above. These steps preserve user edits and unrelated later registry/target updates rather than blindly restore a whole central-state backup. No persistent recovery record or new recovery command is required. Abrupt termination may prevent any output. Approval of this PRD does not waive accurate caught-failure reporting or documented manual recovery.

## Breaking change

This is a breaking command release. Registry discovery/register/list/update/unregister belong under the new top-level `dotai registry` namespace. `dotai skills add` accepts registered names only and never guesses whether an argument is a source locator. Former source-oriented install is replaced by registry registration plus target activation. Former target-oriented skills update is replaced by registry source updates and skills copy refresh. There are no compatibility aliases under skills for registry operations.

Local registration changes from the earlier proposal's copied cache to a live reference. Linked local edits no longer require registry update; source availability is required for live use. Managed Git registration keeps published-cache semantics. Existing copies cannot be silently reinterpreted as either kind of link.

`dotai context sync` changes from complete-desired-set synchronization to selected updates of already-added, out-of-date entries. Skipped, current, retired, and unavailable entries are never implicitly removed. Initial additions and explicit removal use the proposed context add/remove commands. Add/sync accept exactly one of `--registry` and `--source SOURCE`; both inputs follow the same membership/update distinction. This specification supersedes the earlier [project-context PRD](prd-context-project-skills.md) for catalog input, provenance, and membership/selection semantics while retaining separate ownership, routed copies, preview/confirmation, and Git recovery.

Dependencies between skills and automatic dependency loading remain removed. Nonempty legacy `metadata.dependencies` declarations fail registry validation; source authors must make those skills self-contained or manage separate skills explicitly. Direct-source context does not inherit a new dependency policy from this registry extension.

There is no migration support for older ordinary skill lockfiles or deprecated command handling. Retired commands fail as unknown commands; users resolve conflicting old installations manually. Urban also approved a context clean break: only the new v2 context format is supported. V1/unknown/corrupt manifests are rejected with actionable manual recreation guidance, never interpreted as empty or auto-overwritten. There is no old-format reader, converter, or legacy digest bridge. Direct-source acquisition remains supported as a catalog input; current-format v2 context retains edit protection, per-entry provenance, preview/confirmation, and Git/manual recovery.

To recreate old context manually, preserve local edits and a Git/other backup, inspect the old ownership manifest and managed route section, and explicitly clear only old owned context toolboxes, the old manifest, and managed routes. Preserve unrelated AGENTS.md content and unmanaged paths. Recreate desired v2 context using the existing add workflow and normal preview/confirmation. This documents user work and adds no migration/cleanup command.

## Design boundaries for later planning

Architecture decisions for the safety gate are tracked in [Registry safety and shared CLI durability](decisions/registry-safety.md), associated with Task Manager ticket `qeai2a` under epic `25fz7z`. On November 12, 2026, Urban replaced the earlier automatic crash-recovery direction with individual safe writes and documented manual recovery for this local personal tool. One reusable owner supplies applicable safe-write mechanisms; domain policy stays separate. The record marks stronger prior decisions superseded and now specifies the complete safe-write, fingerprint, schema, symlink/capture, and filesystem design contract. It is ready for final safety-gate review/completion; Task Manager remains authoritative for ticket status. Module names, service signatures, and validator implementations are subsequent implementation work.

Keep source normalization/acquisition in its owning source module. Keep registry identity, uniqueness, backing variants, managed naming adaptations, source snapshot capture, target activation ownership, and filesystem publication as separately owned concerns with directional dependencies. Workflows compose these owners; CLI parsing and terminal rendering do not own policy. Reuse the manifest parser's public contract, extending its validation deliberately rather than reproducing rules in pickers and commands.

The registry owns catalog lookup, backing validation, current content access, stable snapshot capture, and source refresh. Both skills and context depend on that public interface; the registry never imports either consumer workflow. Skill target adapters own safe link/copy operations and activation manifests. Context owns explicit membership changes, selected-update planning, routed snapshot writes, its manifest, and Git recovery. Consumers must not reproduce registry naming, hashing, source normalization, live-source capture, or private storage conventions. Do not introduce a dependency planner, graph model, implicit ownership, or multi-skill publication group. Each workflow operates on the explicitly selected independent skills. Cross-package tests should assert public command/workflow behavior and opaque fixture inputs, not private registry paths or hashing implementations. Package-local persistence tests may verify storage details.

Registry and context share one public owner for toolbox canonicalization/digests. Reuse existing Effect crypto and applicable schema/filesystem services, including the crypto service already used by the current context digest. Do not duplicate algorithms/normalization in consumers, introduce another cryptographic implementation, or add pass-through abstractions that own no meaningful behavior.

Implementation planning must consume the linked record's specified replacement/write ordering, batch coordination, retention/cleanup and manual recovery, exact fingerprints, schema defaults, link/capture rules, and filesystem capabilities. Do not reintroduce the superseded automatic recovery engine, mandatory persistent journal, or old-context compatibility. Check exact APIs in source/tests and applicable read-only references while implementing the contract. No tickets, code modules, dependencies, or delivery estimates are created by this document.

## Acceptance criteria

These are proposed public-behavior criteria for later implementation, not claims that tests currently pass for the new feature.

1. `dotai registry`, `dotai skills`, and `dotai context` are sibling namespaces with the documented ownership and grammar. Shared acquisition is not nested under a consumer. Retired commands/aliases cannot execute the new grammar.
2. Registration records normalized original identity and changes no project or global activation. Local sources become live references; managed Git sources preserve requested ref policy, resolved revision, and complete published content. Original sources remain untouched.
3. Editing a registered local toolbox, including supporting resources, reaches only projects already linked to it without any Dotai command. Ordinary copies and context snapshots remain unchanged. Registry list distinguishes source changes from invalid/missing sources and managed-cache corruption; last observation is never reported as a pin.
4. Register/add pickers start empty and are incremental. Context sync shows only already-added entries needing a source update, starts unchecked, and preserves skipped copies, routes, and provenance. Current and never-added skills are excluded; no candidates or an empty selection is a no-op. Registry/skills exit rules and context preview/confirmation remain as documented.
5. Registry validation rejects invalid names/directory mismatches, ambiguous duplicates, unsupported dependency declarations, and conflicting identities. Internal entries do not load automatically. Re-registering an existing identity is a no-op.
6. Managed Git aliases adapt only managed directory/frontmatter names and preserve provenance. Live local aliases are rejected without source writes or hidden copies. One identity has one registered name.
7. Skills add defaults to a stable managed link; `--copy` captures a full snapshot. Explicit global activation uses the same registry. Each project's ordinary skill selection is independent of context selection.
8. Registry update fetches selected managed originals, preserves pins, and publishes only validated complete toolboxes. Live local update validates/records an observation without writing source bytes. Discard is limited to explicitly named managed Git entries; selection containing a live entry rejects it before mutation.
9. Skills refresh captures current matching registered content without fetching, refuses edited target copies and identity mismatches, and changes only selected copies. Matching source-before/staged/source-after inventories and fingerprints are required within at most three attempts, with root/containment rechecks; observed instability fails before target writes without promising an instantaneous snapshot. Clean copies remain listable/removable after unregistering.
10. Context add selects new registered skills through the public catalog interface. Context sync updates only selected already-added out-of-date entries, capturing complete toolboxes and updating only their owned provenance/routes after preview/confirmation. Two eligible updates can be handled independently: choosing one leaves the other installed at its previous snapshot and eligible on the next sync. Neither command activates ordinary skills or modifies registry/source bytes.
11. Exactly one of context add/sync `--registry` and `--source` is required. Both catalog modes use update-only sync. Blocked/unavailable entries are diagnosed separately and preserved; selected updates must pass source, drift, and ownership checks before writes. Context status distinguishes source updates, local drift, and unavailable sources. Explicit context remove requires neither a registry nor source and previews only selected deletions.
12. Context snapshots and routes remain installed and portable as retired when a registration is removed, without a retention prompt. Same-name replacement from a different origin is an identity conflict. Re-registering the same identity/name restores the ability to update from the registry. Context provenance survives a missing registry or a clone on another machine.
13. Registry/skills commands do not rewrite context copies, metadata, or routes. Context never adopts skill-activation ownership or central deletion authority. Consumer snapshots do not block unregistering; known active/uncertain ordinary links do.
14. Remove/unregister affect only selected owned paths and records. Unregistering a live entry never deletes its development source. Wrong/replaced links, unmanaged destinations, edited ordinary copies, malformed manifests, unknown schema versions, and uncertain target references produce actionable conflicts without silent adoption/deletion.
15. Failed registry fetch/validation preserves managed publications and observations; it cannot undo independent local source edits. Mid-publication failures report completed, verified prior-version-retained, and manual-recovery-required outcomes accurately and exit nonzero. Concurrent registry/skills writers cannot lose ownership. Previous managed content is retained until success is verified; documented manual recovery handles interruptions without automatic completion/rollback or an operation-level crash-recovery guarantee. Context retains its Git/manual recovery contract.
16. Moved targets reconcile only on verified identity/location evidence. Help explains managed-reference, live-source availability, agent-reload, and machine-specific-link limits. No unrelated reference repository is changed.
17. One central `~/.dotai/skills-state.json` stores required `entries` and `targets` sections under one version, registry ID, and generation. Central registration and usage changes are validated and atomically replaced together without lost concurrent updates. Missing sections or a missing file alongside managed storage fail integrity checks; project ownership manifests remain separate. Persistent operation-recovery fields and a transaction journal are not required; no second registration/usage authority is introduced.
18. The documented worktree workflow keeps `.agents/skills/` and `dotai-lock.json` untracked, initializes distinct ordinary target IDs on explicit activation in fresh worktrees, and clears only the chosen worktree's usage through explicit skill removal before directory deletion. Dotai does not modify Git ignore/tracking state or automate worktree setup/cleanup. Tracked context stays independent; duplicated target IDs and unreachable references retain normal conflict/recovery rules.

## Decisions requested for approval

The use cases and scope marked confirmed come from Urban's instructions. Product syntax choices below retain their stated review status; safety policies and implementation defaults are specified in the linked decision record. Updating this specification does not itself authorize implementation.

| Decision | Recommendation | Tradeoff |
| --- | --- | --- |
| Shared registry and selective delivery (confirmed) | One catalog supports ordinary skill activation and routed context | Central ownership with independent consumer selection and manifests. |
| Command hierarchy | Top-level `dotai registry` alongside `dotai skills` and `dotai context` | Gives shared discover/register/list/update/unregister one home; breaking grammar change. |
| Registry scope (confirmed) | One per-user registry under `~/.dotai/`, outside agent discovery; `--global` only for explicit skill activation | Skills stay unavailable to other sessions until selected; no custom roots/profiles initially. |
| Central state storage (confirmed November 12) | One `~/.dotai/skills-state.json` containing registration entries and target usage with shared version/generation | Central records are atomically replaced together; content/project manifests use separate safe writes and may need manual reconciliation after interruption. |
| Active development (confirmed); backing default proposed | Live references for local sources; managed materializations for Git sources | Local edits reach links immediately, including temporarily invalid edits; local checkout must remain available. |
| Symlink/copy delivery (confirmed); default proposed | Skills link by default; explicit `--copy` snapshots | Shared development versus deliberate snapshot refresh; links are machine-specific. |
| Context integration (confirmed); input syntax proposed | Context add/sync use `--registry`, mutually exclusive with `--source SOURCE` | Shared catalog with explicit project membership and update selection. |
| Context sync selection (confirmed November 12) | Only already-added out-of-date entries are selectable; skipped updates remain installed unchanged | Sync advances selected snapshots and never declares a complete desired set or removes memberships. |
| Context membership commands (proposed) | Separate `context add` and `context remove`, with preview/confirmation | Adding/removing guidance is explicit and separate from keeping selected copies current. |
| Context delivery | Continue copied toolboxes and tracked `AGENTS.md` routing; explicit sync to advance | Portable, reviewable project guidance; context is not live-synchronized during editing. |
| Name conflicts | Unique registered names; managed Git `--rename`; no live local aliases | Preserves name compliance and immediate source synchronization; local collisions require upstream naming changes. |
| Independent skills (confirmed) | No inter-skill dependencies or automatic helper loading | Each toolbox is self-contained; nonempty legacy declarations are rejected by the registry. |
| Edit protection | Accept live source edits; protect managed Git caches and ordinary project copies | Active development is supported without allowing source-discard operations. Context keeps its own reviewed synchronization rules. |
| Registry removal | Block known active/uncertain ordinary links; retain source directories and all snapshots | Conservative removal; deleted target references still need scoped administrative recovery initially. |
| Worktree workflow (confirmed November 12; option 2) | Independent targets; user-maintained ignores for ordinary activations and `dotai-lock.json`; explicit detach before worktree deletion | No Git-specific automation or new cleanup command. Duplicate IDs and stale references still require normal conflict/recovery handling. |
| Compatibility (context clean break approved November 12) | New ordinary activation format and context v2 only; manually recreate needed old context | No old-format readers/converters, legacy digest bridge, ordinary skill migration, or deprecated aliases. Direct-source acquisition and current-format update/edit protections remain. |
| Publication scope (simplified contract approved November 12) | Per-skill safe replacements and stable snapshot capture; retain prior content until verified success; manual recovery after interruption | No automatic completion/rollback, required persistent transaction journal, or operation-level crash-recovery guarantee; context retains Git/manual recovery. |


A separate implementation plan can apply the specified safety contract and derive work alongside the PRD's product decisions. This document itself approves no plan and authorizes no implementation.
