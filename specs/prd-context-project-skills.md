# PRD: Project Skills in `dotai context`

## Status

Draft for execution planning.

Implementation is blocked by TaskMaster Ticket `edu44v` (`Upgrade to latest Effect v4 RC`). Every implementation Ticket derived from this PRD must record `edu44v` as a dependency.

## Summary

Add a project-context synchronization capability to the existing `dotai` CLI:

```sh
dotai context sync [target] --source <source>
dotai context status [target]
```

A project maintainer selects the complete set of skills that should guide work in a target project. Dotai copies the selected skill toolboxes into tracked project state under `.agents/context/project-skills/`, records ownership in `.agents/context/project-skills.json`, and maintains a marked routing section in the target root `AGENTS.md`.

This capability is separate from `dotai skills`:

- `dotai skills` incrementally manages provider-discovered skills under `.agents/skills/`.
- `dotai context` synchronizes a complete set of project-routed instruction toolboxes under `.agents/context/project-skills/`.

The resulting files are ordinary Git-managed project files. Dotai does not provide transaction journals, rollback, or crash recovery for this capability. Users rely on Git when they need durable recovery.

## Problem

Teams want to select relevant skills from a source catalog and commit those skills as local project guidance. Existing `dotai skills` workflows do not satisfy this need because they:

- use incremental install, update, and uninstall semantics rather than complete desired-state synchronization;
- install into `.agents/skills/` for provider-native discovery;
- do not maintain project routing in `AGENTS.md`;
- do not preserve source-retired skills as tracked project snapshots;
- manage provenance and dependency relationships in `dotai-lock.json`, which has a different ownership model.

Maintainers currently have to copy skill directories manually, keep relative resources intact, author routing entries, and determine which files are still owned by the copied installation.

## Goals

1. Add a separate `dotai context` command namespace for project context.
2. Let a maintainer synchronize either the current directory or another existing project directory.
3. Acquire a source catalog through Dotai's supported explicit source locators.
4. Validate the complete source catalog before presenting a selection.
5. Let the maintainer choose the complete desired set of current and retainable retired project skills.
6. Preview additions, replacements, retained retired skills, and deletions before mutation.
7. Require explicit consent before changing tracked project state.
8. Copy each selected current skill as a complete local toolbox with relative paths intact.
9. Keep valid selected retired skills available when their canonical source entry disappears.
10. Maintain deterministic tracked ownership metadata and `AGENTS.md` routing.
11. Leave unmanaged paths and existing `dotai skills` installations untouched.
12. Make the result straightforward to review, commit, restore, and version through Git.

## Non-Goals

- Replacing or changing the existing `dotai skills` lifecycle.
- Installing project context globally or supporting `--global`.
- Provider-global skill installation.
- Dependency resolution through `metadata.dependencies`; project-context selection is the complete desired set.
- Bundling or silently falling back to a default catalog.
- Automatically selecting skills from source code or project dependencies.
- Editing the source catalog.
- Flattening skill toolboxes or rewriting their relative links.
- Providing a durable transaction journal, automatic rollback, or startup crash recovery.
- Requiring a clean Git working tree before synchronization.
- Running Git restore, reset, clean, add, or commit commands on the user's behalf.
- Implementing a general-purpose `.gitignore` parser or rewriting broad ignore rules.
- Adding noninteractive selection flags in the first release.
- Adding context-level add, install, update, remove, or clear commands in the first release.
- Detecting or rejecting same-name skills across `.agents/skills/` and `.agents/context/project-skills/`; agents may disambiguate them from their routes and paths.

## Personas

### Project maintainer

Selects, reviews, synchronizes, and commits project guidance.

### Task-working agent

Reads the root `AGENTS.md`, matches a task against a skill description, and follows the route to the local `SKILL.md` entrypoint.

### Skill catalog curator

Publishes a local or Git-backed source containing valid Agent Skills toolboxes.

## Product Vocabulary

### Source catalog

The directory materialized from the explicit `--source` locator. It contains the current skills available for selection.

### Current skill

A valid skill present in the current source catalog.

### Retired skill

A skill recorded in the target registry whose name is absent from the current source catalog. A retired skill remains retainable only while its tracked local toolbox and routing metadata are valid.

### Managed project skill

A skill whose name is recorded in `.agents/context/project-skills.json`. The registry is the ownership authority.

### Unmanaged collision

An existing destination path for a selected skill when the registry does not own that name.

### Desired set

The complete set submitted by the selector. Managed skills absent from this set are deleted after confirmation.

## Command Namespace

Bare `dotai context` displays help. It does not begin synchronization.

The namespace is a sibling of the existing `dotai skills` and `dotai repos` namespaces.

### Synchronize

```sh
dotai context sync [target] --source <source>
```

#### Arguments

- `[target]` is an optional existing project directory.
- Omitted target means the process working directory.
- A supplied target is normalized to one absolute path.
- Dotai does not search upward for a Git root.
- The target does not need to contain `.git/`, although Git is the intended durability mechanism.

#### Source flag

- `--source <source>` is required for every synchronization in the first release.
- It accepts the same supported local and Git-backed source locator families as existing Dotai source acquisition.
- Relative local source paths resolve against the invocation working directory, not the target directory.
- The normalized source is recorded in the project-skills registry for provenance and `status`.
- If the source differs from the source recorded in the current registry, the preview identifies the source change explicitly.

#### Excluded flags

The first release does not support:

- `--global`;
- `--force`;
- `--yes`;
- `--skill`;
- `--all`;
- `--clear`;
- a noninteractive desired-set input.

No `add`, `install`, `update`, `remove`, or `apply` alias is provided. `sync` communicates complete-set replacement and deletion semantics.

### Status

```sh
dotai context status [target]
```

`status` does not mutate project state. It reads the recorded source from the registry and reports:

- normalized target;
- recorded source;
- managed current skills;
- managed retired skills;
- missing or drifted local toolboxes;
- routing drift or malformed routing ownership;
- registry validity;
- unmanaged destination conflicts relevant to the managed set;
- whether tracked project context appears synchronized with the recorded source.

A missing registry is a valid empty state and is reported as no managed project context. Source unavailability is reported without invalidating otherwise readable local tracked state.

## Synchronization Experience

### Preflight

Before showing the selector, `sync` must:

1. Resolve and normalize source and target.
2. Materialize the source through Dotai's source acquisition capability.
3. Discover and validate the complete source catalog.
4. Decode and validate the target registry.
5. Validate managed routing ownership.
6. Validate managed destination containment and path kinds.
7. Identify valid retired entries.
8. Reject unmanaged collisions that can be determined before selection.

A source or starting-state failure before selection makes no target changes.

### Selector

The selector shows:

- every current source skill with name, category, and complete decoded description;
- a visible draft label for draft skills;
- every retainable retired skill with a visible retired label;
- current managed skills preselected;
- valid retired managed skills preselected.

Zero selections are allowed.

The prompt must explain the destructive semantics:

```text
Select every project skill to keep.
Unselected managed skills will be deleted.
```

Quitting, interruption before application, or end-of-input leaves the target unchanged.

### Preview

After selection and before mutation, display:

- normalized target;
- normalized source;
- source change, when applicable;
- skills to add;
- current skills to replace from source;
- retired skills to retain from their tracked local copies;
- managed skills to delete;
- routing path;
- registry path;
- installed project-skills path.

Display `(none)` for an empty category rather than omitting destructive categories.

### Confirmation

Mutation begins only after affirmative confirmation. The default answer is No.

If the desired set is empty, use stronger wording that includes the number of managed skills that will be deleted.

A decline exits successfully, reports that no changes were made, and does not mutate the target.

A confirmed no-op exits successfully without requesting confirmation.

### Receipt

After successful synchronization, report:

- normalized target;
- source;
- added skills;
- replaced current skills;
- retained retired skills;
- deleted skills;
- routing path;
- registry path;
- installed project-skills path.

The receipt reminds the maintainer to review and commit the resulting Git changes.

## Tracked Storage Contract

```text
<target>/
├── AGENTS.md
└── .agents/
    └── context/
        ├── project-skills.json
        └── project-skills/
            └── <name>/
                ├── SKILL.md
                └── ... supporting files
```

Concrete paths:

- registry: `<target>/.agents/context/project-skills.json`;
- installed bodies: `<target>/.agents/context/project-skills/<name>/`;
- routing file: `<target>/AGENTS.md`.

Rules:

- The registry, installed bodies, and managed `AGENTS.md` routing are tracked project state.
- Dotai does not add these paths to `.gitignore`.
- Dotai does not store persistent context state under `.dotai/`.
- Existing `.agents/skills/` remains owned by `dotai skills`.
- Dotai does not move or migrate existing `.agents/skills/` installations.
- Registry ownership applies only to paths derived from names recorded in the project-skills registry.
- Unrelated files under `.agents/context/` and unmanaged names under `.agents/context/project-skills/` are not deleted.

### Git ignore compatibility

A broad `/.agents/` ignore rule can prevent project context from being tracked. Dotai does not automatically rewrite arbitrary ignore rules or add negations.

When practical, `sync` and `status` should warn that managed context paths appear ignored. The recommended ignore policy is narrow:

```gitignore
/.agents/skills/
/.dotai/
```

Git integration is advisory. The target is not required to be a Git repository.

## Registry Contract

### Purpose

`.agents/context/project-skills.json` is the deterministic ownership and provenance record for project context. It is independent of `dotai-lock.json`.

The registry is written after the selected bodies and routing have been updated. Writing it last is a completion convention, not a transaction or rollback guarantee.

### Version 1 shape

```json
{
  "version": 1,
  "source": {
    "_tag": "GitSource",
    "URL": "https://github.com/example/agent-skills.git",
    "ref": "main"
  },
  "skills": [
    {
      "name": "effect-core",
      "sourcePath": "skills/engineering-with-effect/effect-core",
      "description": "Complete routing description.",
      "draft": false,
      "sourceDigest": "sha256:<hex>"
    }
  ]
}
```

The exact encoded source union should remain compatible with Dotai's supported normalized source model unless project-relative local-source portability requires a deliberate extension.

Registry rules:

- Missing registry means no managed project skills.
- Unsupported version, invalid JSON, wrong field types, duplicate skill names, unsafe source paths, invalid names, or invalid digests are errors.
- Skills sort by name using deterministic code-point ordering.
- Encoding uses two-space indentation and exactly one trailing newline.
- No timestamps are stored.
- Destination paths are derived from skill names and are not stored.
- Current entries refresh description, draft status, source path, and digest from the source.
- Retired entries preserve their last valid registry metadata while retained.
- `retired` is derived from absence in the current catalog and is not persisted as permanent identity.

`sourceDigest` is SHA-256 over the installed-toolbox projection rather than the raw source directory. Begin with the UTF-8 bytes `dotai-project-skill-v1\0`, then enumerate included regular files by normalized POSIX relative path in deterministic code-point order. For each file, hash this binary record: unsigned 32-bit big-endian UTF-8 path-byte length, path bytes, one byte whose value is `1` when any executable permission bit is set and `0` otherwise, unsigned 64-bit big-endian content-byte length, and exact content bytes. Hidden entries are excluded and symlinks are rejected before hashing. Encode the digest as lowercase `sha256:<64 hex characters>`. Use Effect v4's crypto capability after `edu44v`; do not call Node or Bun crypto APIs directly.

The registry must not be merged into `dotai-lock.json` in the first release. A malformed project-context registry must not block unrelated `dotai skills` commands.

## Catalog Discovery and Validation

### Discovery

- Recursively discover files named exactly `SKILL.md` beneath the materialized source selection root.
- Do not descend into directories whose basename begins with `.`.
- Treat a skill below `skills/in-progress/` as a draft; every other discovered skill is current and non-draft.
- Derive category from the first meaningful catalog segment below `skills/` when that root exists.
- Sort non-drafts before drafts, then category and skill name using deterministic code-point ordering.
- Validate the entire discovered catalog before selection, not only selected skills.

### Frontmatter

Extract the leading YAML frontmatter document from each `SKILL.md`, parse it with Effect v4's `effect/unstable/encoding/Yaml` module, and decode the resulting `unknown` value with Effect `Schema`. Convert `Yaml.parse` defects, frontmatter delimiter failures, and schema failures into the project-context manifest error type. Do not add another YAML dependency or a hand-written YAML parser.

The frontmatter decoder is shared infrastructure: replace the current manual parser in `SkillCatalog` and make both `dotai skills` and `dotai context` consume the same decoder for their common Agent Skills fields. Each domain may apply its own policy after decoding; project context still ignores unknown fields and does not resolve dependencies or hide internal skills.

A source `SKILL.md` must:

- start with a leading YAML frontmatter document;
- decode to a mapping;
- contain string `name` and `description` fields;
- use a safe kebab-case name no longer than 64 characters;
- have a name equal to its skill-directory basename;
- have a description no longer than 1024 characters;
- not contain the managed routing markers as complete description lines.

The complete decoded description is used in the selector, registry, and routing. Dotai does not shorten, rewrite, or paraphrase it.

Unknown frontmatter fields do not affect project-context selection. Unlike `dotai skills`, project context does not resolve dependency metadata and does not hide discovered skills based on `metadata.internal` in the first release.

### Source-tree safety

Catalog validation rejects:

- duplicate decoded names;
- source paths escaping the source root;
- symlinks in included skill content;
- unsafe relative entries;
- malformed skill metadata;
- name-directory mismatches.

Hidden files and directories are excluded from installed toolboxes. Included regular files retain their bytes and executable versus non-executable state.

## Toolbox Copy Semantics

A selected current skill is copied as a complete directory toolbox into:

```text
<target>/.agents/context/project-skills/<name>/
```

Rules:

- Preserve the relative directory layout.
- Preserve included regular-file bytes.
- Preserve executable state.
- Exclude entries with any hidden relative path segment.
- Do not follow or install symlinks.
- Preserve valid `SKILL.md` frontmatter in the tracked copy.
- Do not rewrite Markdown links.
- Replace a managed current skill's complete destination directory from the current source after confirmation.
- Remove files that disappeared from the current source by replacing rather than merging the directory.
- A selected retired skill keeps its existing valid tracked toolbox unchanged.
- A deselected managed skill has its owned destination removed.
- An unmanaged destination collision is an error and is never adopted automatically.

## `AGENTS.md` Routing

Dotai owns one exact marked section in the target root `AGENTS.md`. Use a compact link-based route so each skill costs one list item rather than a heading, description paragraph, and repeated instruction:

```md
<!-- dotai context start -->

## Project skills

Use matching skills:

- [`effect-core`](./.agents/context/project-skills/effect-core/SKILL.md) — Complete routing description.
<!-- dotai context end -->
```

Rules:

- Render selected skills in deterministic name order.
- Use the exact decoded name and complete description.
- Link the exact name to `./.agents/context/project-skills/<name>/SKILL.md` and place the complete decoded description after the em dash without truncation, rewriting, or paraphrasing.
- For a multiline description, render the first line after the em dash and indent every subsequent line, including blank and Markdown-structural lines, enough to remain in the same generated list item. The container indentation is not part of the description; removing it must recover the exact decoded value.
- Do not add draft or retired labels to runtime routing.
- Append the section when absent and at least one skill is selected.
- Replace exactly one valid existing managed section in place.
- Remove the section when the desired set is empty.
- Preserve unrelated `AGENTS.md` content.
- Preserve a consistently detectable LF or CRLF convention.
- Missing, reversed, nested, duplicated, or otherwise malformed markers are errors.
- Marker text outside the one owned section is malformed ownership state.

## Ownership and Coexistence

- `dotai context` never removes a path not owned by its registry.
- `dotai skills` continues to own `.agents/skills/` and `dotai-lock.json`.
- `dotai context` owns `.agents/context/project-skills/`, `.agents/context/project-skills.json`, and its marked `AGENTS.md` section.
- Same-name entries may coexist across `.agents/skills/` and `.agents/context/project-skills/`; neither command namespace reads the other's registry or rejects a name solely because the other namespace uses it.
- Unrelated `.agents/context/` content is preserved.

## Failure and Recovery Model

### Before mutation

Catalog, registry, marker, containment, symlink, and unmanaged-collision failures detected during preflight leave the target unchanged.

### During application

Dotai does not promise rollback after application begins. If a filesystem or process failure occurs during application:

- report the failing operation and path;
- do not claim synchronization succeeded;
- warn that the working tree may contain partial changes;
- direct the user to inspect or restore the tracked files with Git.

Dotai does not create a persistent transaction directory or journal. Effect-scoped temporary files or directories may be used as private implementation details, but they do not create a product-level rollback or recovery guarantee.

### Git recovery

Git is the external durability mechanism. A maintainer who wants a recovery point commits the current project context before synchronization.

Typical recovery may include:

```sh
git restore -- AGENTS.md .agents/context
git clean -fd -- .agents/context
```

Dotai does not run these commands automatically. Git cannot restore prior uncommitted state; this limitation is accepted by the product.

## Expected Failures and Exit Behavior

Expected failures include:

- source not found or unsupported;
- target not found or not a directory;
- source materialization failure;
- malformed source skill;
- duplicate skill identity;
- unsafe source or target path;
- unsupported symlink;
- malformed or unsupported registry;
- malformed routing ownership;
- unmanaged destination collision;
- file read, copy, write, permission, or removal failure.

Behavior:

- success, help, status success, confirmed no-op, and explicit decline exit `0`;
- expected validation and filesystem failures exit `1`;
- expected failures render a clear `error:` message;
- application failures identify possible partial working-tree changes;
- application code does not call `process.exit` directly.

## Application Architecture

Implement project context as a sibling domain inside Dotai rather than extending existing skill-lifecycle modules with mode flags.

The capability should expose a small synchronization interface while keeping catalog and filesystem mechanics internal. Expected responsibilities include:

- context command composition;
- source staging through the existing `SourceWorkspace.stage` service;
- project-context catalog discovery and validation;
- deterministic project-skills registry;
- pure desired-state planning;
- pure managed-routing transformation;
- project-context selection and preview;
- filesystem synchronization;
- context status inspection.

Reuse existing modules and Effect v4 capabilities where their contracts match:

- compose `commandContext` into the existing root `effect/unstable/cli` subcommands;
- extract the domain-agnostic Prompt environment provider currently local to `SkillSelection` into the shared CLI owner; migrate `SkillSelection` and reuse that helper for project-context selection and confirmation while keeping native selection policy in `SkillSelection`;
- reuse `SourceWorkspace.stage` and the existing `NormalizedSource` model for locator normalization, scoped Git materialization, and provenance; extend that owner only if project-relative local-source portability requires it;
- move the `LocalSource`, `GitSource`, and `NormalizedSource` runtime schemas currently private to `LockfileStore` into the source-contract owner, derive their TypeScript types from those schemas, and reuse the schemas in `SourceWorkspace`, `LockfileStore`, and the project-context registry;
- reuse `RuntimeDirectories` for the invocation working directory, but add project-context target resolution because `TargetPaths` encodes `.agents/skills`, lockfile, staging, and global semantics that do not apply here;
- reuse `WorkIndicator` around source materialization and other cohesive long-running work;
- use the existing Bun runtime/platform layers and Effect `FileSystem`, `Path`, `Terminal`, and crypto capabilities rather than Node or Bun filesystem/process helpers;
- extract a shared Agent Skills frontmatter decoder from `SkillCatalog`, implemented with `effect/unstable/encoding/Yaml` plus Effect `Schema`, and migrate existing `dotai skills` discovery to it;
- extract the Schema-backed JSON decode/encode and temporary-write/rename/cleanup mechanism already duplicated by `LockfileStore` and `RepoLinkRegistry` into one shared internal persistence helper; migrate both stores and use it from the separate project-context registry while each store retains its schema, missing-file policy, ordering, formatting, paths, and tagged errors;
- have the project-context registry request two-space JSON indentation and exactly one trailing newline from that persistence helper;
- extend the existing output-formatting owner with context-specific renderers instead of duplicating generic console layout and platform-error formatting;
- register project-context services through `MainLayerServices`, `makeMainLayer`, and `AppLive`, preserving injectable layers for application-failure tests;
- extend `test/dotai-test-kit.ts` and its Bun layers, prompt terminal, disposable fixtures, and Git-source helper rather than creating a parallel context test harness.

Do not reuse a module when its policy differs. Existing native catalog traversal and visibility policy, dependency planning, `SkillSelection`, `.agents/skills` target resolution, lockfile store/schema, and additive/rollback-oriented `MutationExecutor` behavior remain owned by `dotai skills`. Project context may share lower-level decoding and platform capabilities without coupling its desired-state domain to those native policies.

## Test Strategy

### Pure behavior

Cover:

- frontmatter extraction plus `effect/unstable/encoding/Yaml` parsing, including quoted, folded, and literal descriptions, with `Yaml.parse` defects mapped into typed manifest failures;
- shared frontmatter-decoder behavior used by both native skill discovery and project-context discovery;
- malformed metadata and name-directory mismatches;
- duplicate identities and deterministic catalog order;
- canonical toolbox digest stability across filesystem enumeration order, plus digest changes for path, content, and executable-state changes and exclusion of hidden entries;
- draft and category classification;
- deterministic registry decoding and encoding;
- current versus retired classification;
- desired-state add, replace, retain-retired, delete, and no-op planning;
- managed routing insertion, replacement, removal, malformed markers, line endings, and idempotency;
- complete unmodified descriptions in routing, including multiline literal text with blank lines, a heading, and a list item whose generated indentation can be removed to recover the exact decoded description.

### Filesystem integration

Use disposable source and target directories. Cover:

- complete nested toolbox copying;
- frontmatter preservation;
- hidden-entry exclusion;
- symlink rejection before mutation;
- executable-state preservation;
- complete replacement removing stale files;
- retired tracked-body retention;
- deselection removing only registry-owned paths;
- unmanaged collision rejection;
- unrelated `.agents/context/` content preservation;
- same-name `.agents/skills/<name>` coexistence without cross-namespace rejection or mutation;
- registry written after bodies and routing;
- an injected application failure being reported as potentially partial without rollback claims.

### CLI behavior

Cover:

- `dotai context` help;
- omitted and explicit targets;
- required `--source` for `sync`;
- status using the recorded source;
- zero-selection support;
- current, draft, and retired selector labels;
- existing selections preselected;
- categorized preview;
- explicit confirmation and default decline;
- stronger delete-all confirmation;
- selector quit and decline leaving state unchanged before application;
- no-op behavior;
- success receipts and expected-failure exit status.

At least one process-level Bun test should invoke the real CLI against disposable source and target directories.

## Documentation Requirements

Update the human-facing Dotai README to explain:

- the distinction between `dotai skills` and `dotai context`;
- command examples;
- tracked paths;
- the required explicit source;
- desired-state deletion semantics;
- preview and confirmation;
- Git-based durability and recovery;
- the need to avoid broad `/.agents/` ignore rules when project context should be tracked.

Update Dotai's product charter or equivalent maintained product documentation to record `AGENTS.md` routing and tracked project context as an approved expansion beyond the initial non-goals.

## Acceptance Criteria

1. `dotai context` exists as a sibling namespace of `skills` and `repos` and displays help when invoked without a subcommand.
2. `dotai context sync [target] --source <source>` supports Dotai's approved explicit local and Git-backed source locators.
3. `dotai context status [target]` reports registry, source, body, retired-skill, and routing state without mutation.
4. Target defaults to the current working directory and an explicit target is normalized without Git-root discovery.
5. The complete source catalog is validated before selection.
6. The selector shows current and retainable retired skills, labels drafts and retired entries, preselects existing managed entries, shows complete descriptions, and permits zero selections.
7. The preview separately shows source changes, additions, replacements, retained retired skills, and deletions.
8. No mutation occurs before affirmative consent; decline and pre-application quit leave the target unchanged.
9. Selected current skills are completely replaced from source with nested relative structure, frontmatter, bytes, and executable state preserved according to the copy contract.
10. Selected retired skills retain their valid tracked local toolboxes without requiring the source entry to exist.
11. Deselected skills remove only registry-owned paths, and unmanaged collisions fail without adoption or deletion.
12. Tracked skill bodies are stored under `.agents/context/project-skills/<name>/`.
13. Deterministic ownership metadata is stored separately at `.agents/context/project-skills.json` and is not merged into `dotai-lock.json`.
14. Root `AGENTS.md` contains at most one valid `dotai context` routing section with exact names, complete descriptions, and local entrypoint paths.
15. `.agents/skills/` and existing `dotai skills` semantics remain separate; same-name entries may coexist without cross-namespace rejection or mutation.
16. Dotai does not intentionally ignore the registry, project-skill bodies, or managed routing.
17. Dotai creates no persistent transaction journal and promises no rollback after application begins.
18. Application failures report possible partial working-tree changes and direct users to Git for inspection or recovery.
19. Repeated synchronization with the same source and selection produces stable tracked bytes and a reported no-op when the observed state already matches.
20. Automated tests cover pure transformations, real filesystem behavior, CLI interaction, and one process-level Bun invocation.
21. Existing `dotai skills` and `dotai repos` tests continue to pass.
22. `bun run check` succeeds.

## Ticket Planning Guidance

Execution tickets should deliver tracer-bullet behavior through public commands rather than implementing all infrastructure first. Suggested independently demonstrable slices are:

1. Add the `dotai context` namespace and target/source command contract with help and process-level coverage.
2. Discover and validate an explicit source catalog and render the interactive desired-set selector.
3. Define the deterministic project-skills registry and implement non-mutating `context status` for empty and valid installations.
4. Copy one selected current toolbox into tracked storage and route it from `AGENTS.md`.
5. Synchronize complete desired state with categorized preview, confirmation, replacement, and deletion.
6. Retain and remove retired tracked skills safely.
7. Enforce unmanaged-path ownership while preserving independent `.agents/skills` coexistence.
8. Complete failure reporting, Git guidance, documentation, and end-to-end validation.

Ticket decomposition may combine or split these slices when required to keep each ticket independently testable and reviewable. Every implementation Ticket must be blocked by `edu44v` until the Effect v4 RC upgrade is complete.
