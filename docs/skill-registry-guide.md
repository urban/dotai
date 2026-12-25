# Develop agent skills once and use them selectively

The Skill Registry gives you a personal library of agent capabilities that you can develop once and selectively use across projects. Each project chooses which skills it receives and whether it follows your ongoing edits or keeps a stable snapshot.

**Status:** This guide teaches the proposed [Skill Registry specification](../specs/prd-skills-registry.md), revised November 12, 2026. The new command hierarchy and workflows below are proposed behavior, not functionality already implemented. Storage examples illustrate the design; final schema and recovery details remain subject to implementation design.

## What you will accomplish

Follow a code-review skill through a development day:

1. Register it in your private library without enabling it for every agent session.
2. Try it in a project and improve its shared source while using it.
3. Give another project a stable copy that advances only when you choose.
4. Turn a proven version into tracked project context with `AGENTS.md` routing.
5. Inspect the records that connect your library to those projects.
6. Use skills independently in Git worktrees and clean up their activations before deleting them.

The examples use an editable skills repository at `~/work/my-skills` and existing projects at `~/work/storefront`, `~/work/payments`, and `~/work/team-app`. Substitute your own locations. The library is local to your OS user on this machine; it is not a hosted registry service.

## 1. Turn repeated agent instructions into a registered skill

Suppose you often tell an agent:

> Review this change for missing error handling, unnecessary abstractions, and missing behavioral tests. Give me actionable findings with file references.

A skill packages these instructions with any scripts, examples, or references needed to follow them. Start with a small toolbox in your development repository:

```text
~/work/my-skills/
  skills/
    code-review/
      SKILL.md
```

For this exercise, `SKILL.md` could begin with:

```markdown
---
name: code-review
description: Review code changes for error handling, unnecessary abstractions, and missing behavioral tests.
---

# Code review

Read the change and its surrounding code. Identify actionable problems in error
handling, abstraction boundaries, and behavioral test coverage. Prioritize the
most important findings and include file references. Explain when no actionable
findings remain.
```

The directory and declared skill name match. Add supporting files inside this toolbox as the skill grows; they travel with copies of the skill. Selecting this skill does not automatically load another skill it mentions.

Register it:

```bash
dotai registry register ~/work/my-skills code-review
```

Dotai now knows the skill by name and records its original location. Because the source is a local path, the proposed default is a **live local registration**: it references your editable toolbox rather than creating another editable copy.

Inspect your library:

```bash
dotai registry list
```

Use `dotai registry list --verbose` to compare the current fingerprint with the one last recorded. For an active skill, `dotai skills list --verbose` shows its source. For project guidance, `dotai context status --verbose` shows installed and available versions.

**Check your result:** `code-review` is registered, but no project has gained it. Registration does not create a global activation or change any project's `AGENTS.md`.

## 2. Try it in one project and improve it through real work

Activate the skill in your storefront application:

```bash
dotai skills add code-review --target ~/work/storefront
```

The default is a link. The project reaches the same editable source through a stable registry entry:

```text
storefront/.agents/skills/code-review
  -> ~/.dotai/skills/code-review
     -> ~/work/my-skills/skills/code-review
```

In a fresh session with an agent that supports project skills, ask:

> Use the code-review skill to review the checkout changes. Report the most important findings first.

Dotai makes the instructions available. The agent reads and applies them; registration and activation do not execute the task or run skill scripts themselves.

Suppose the review overlooks empty inputs and partial failures. Improve the source skill, perhaps by asking your agent:

> Update the shared code-review skill in my skills repository to include those checks, and add an example inside its toolbox.

Once the files change, the storefront link reaches those changes without another Dotai command. An agent that already loaded the old instructions may need a reload or a new session; immediate filesystem visibility does not guarantee an agent reload.

This is your development loop:

```text
Use the skill on real work
  -> notice a weakness
  -> improve its shared source
  -> try it again in linked projects
```

Editing through a project link also edits the shared development source. Other linked projects see those edits, including temporarily incomplete instructions. Keep the source in your development repository and version it there. The source directory must remain available for its links to work.

**Check your result:** your selected project follows local edits immediately. Projects where you never activated the skill remain unaffected.

To activate it in another project, repeat `skills add` with that project's target. To browse instead of typing names, run `dotai skills add` from a project directory. The picker starts empty, and adding selected skills does not remove existing activations.

## 3. Give a project a stable snapshot

Your payments service should use today's review process while you continue experimenting elsewhere. Add a copy:

```bash
dotai skills add code-review --copy --target ~/work/payments
```

This creates a complete independent snapshot under the payments project's `.agents/skills/`. Later edits to the shared source do not change it.

Change your source skill again, then compare the two projects:

| Project                | Activation | After a source edit                   |
| ---------------------- | ---------- | ------------------------------------- |
| Storefront             | Link       | Reaches the edited source immediately |
| Payments               | Copy       | Keeps its captured version            |
| Any unselected project | None       | Gains no activation                   |

When the improvements are ready for payments, inspect and refresh its copy:

```bash
dotai skills list --target ~/work/payments
dotai skills refresh code-review --target ~/work/payments
```

Refresh reads the current matching registration without fetching an upstream source. It refuses to overwrite a copied skill that has local edits, so preserve and reconcile those edits first.

**Check your result:** you can experiment through live links while choosing when each copied project adopts an improvement.

An existing link cannot be converted in place with `--copy`. Deliberately remove that project's activation and add it again in the other mode.

## 4. Share a proven version as routed project context

Your team wants the review guidance to travel with the team application's repository, including for teammates who do not have your personal registry.

Add selected skills from the same library through the context workflow:

```bash
dotai context add ~/work/team-app --registry
```

Choose `code-review` in the selector, review the proposed changes, and confirm. Dotai copies the toolbox and maintains its route in the project's root `AGENTS.md`:

```text
team-app/
  AGENTS.md
  .agents/
    context/
      project-skills.json
      project-skills/
        code-review/
          SKILL.md
```

An agent reads `AGENTS.md`, matches a task to the skill description, and follows the route to the copied instructions. Review the generated files in Git and commit them when ready. A teammate can read this checked-in guidance without your local development checkout or registry.

Context is a snapshot. Future source edits do not silently change team guidance. Check its status and explicitly synchronize when you want to adopt changes:

```bash
dotai context status ~/work/team-app
dotai context sync ~/work/team-app --registry
```

**Check your result:** the same registered skill supports live personal development and reviewable, portable team guidance, with separate update decisions.

Sync shows **only skills already added to this project's context that have updates available**. It leaves current skills and skills you have never added out of the picker. Choices start unchecked. Select the updates you want, review their preview, and confirm. If there are no available updates, sync makes no changes and does not open a picker.

For example, suppose you previously added both `code-review` and `testing`, and improved their registered sources:

```text
Select added context skills to update:
  [x] code-review  previous version -> latest version
  [ ] testing      previous version -> latest version
```

After confirmation, `code-review` advances. **`testing` stays installed at its previous version, with its toolbox and `AGENTS.md` route unchanged.** It will be offered again on a later sync. Choosing no updates changes nothing. A new skill in your registry is available through `context add`, not sync.

A missing source or unregistered skill also does not remove existing context. Dotai reports it as unavailable or retired. Locally edited copies or broken ownership/routing are reported as conflicts rather than overwritten automatically. Skipping a sync is always a decision to keep the local version; it never means removing the skill.

Context selection is independent of ordinary skill activation. Adding a skill does not create context routing, and synchronizing context does not add a provider-discovered skill. A project can deliberately use both, but neither workflow automatically selects the other.

Direct-source context remains available through `context add --source SOURCE` and `context sync --source SOURCE`. Choose exactly one input on each add/sync: `--registry` or `--source SOURCE`. Both modes separate adding context from selectively updating existing copies. The proposed `context add`/`context remove` command spelling remains a recommendation; update-only sync with no removal on skip is the confirmed behavior.

## 5. Understand what an update means

For your live local skill, this command validates its current source and records an observation:

```bash
dotai registry update code-review
```

It is not required to make your source edits visible through links. It does not write the source or advance project snapshots.

If you move a registered local toolbox, explicitly point its existing registration at the new directory containing `SKILL.md`:

```bash
dotai registry update code-review --path /new/source/code-review
```

The directory and declared skill name must both be `code-review`. Dotai validates the complete toolbox, resolves the canonical path, and records its observed digest. Different content is allowed. The former source may already be missing. Dotai changes its registry reference and recorded source through guarded publication; it never moves, edits, or deletes either toolbox.

The registration keeps its name and identity, so existing project/global links continue through the same stable registry entry. Copies and context remain untouched until you run `skills refresh code-review` or review and confirm a selected `context sync --registry` update. Earlier source locations remain associated with this registration across repeated moves. Captured provenance stays historical; an identical-content move does not create a context update or rewrite project metadata.

`--path` requires exactly one explicit registered local name. It cannot use `--all`, a picker, multiple names, `--discard-local-changes`, or a managed Git registration. Unexpected registry replacements or inconsistent ownership stop relocation. Direct `--source` context keeps its recorded source. Removing a registration discards its relocation continuity; reusing its name for another source does not reconnect old snapshots. Context remains readable on another machine without the originating registry, but uncertain continuity requires explicit reassociation before updates; Dotai does not guess from names or content.

The registry can also acquire skills from Git sources. For example, with an illustrative repository that contains `release-check`:

```bash
dotai registry register github:example/team-skills#main release-check
dotai skills add release-check --target ~/work/storefront
dotai registry update release-check
```

A Git registration holds managed content fetched from the recorded source. Its update command fetches and publishes the selected skill, making the new content visible through existing links. A full commit pin stays pinned. Project copies and context snapshots still require their own explicit refresh or selected sync update. Context sync never adds new skills from the registry.

| Your intention                                | Command or action                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| Improve your live local skill                 | Edit its original development toolbox                                   |
| Validate and record its current local content | `dotai registry update NAME`                                            |
| Relocate a registered local toolbox           | `dotai registry update NAME --path /new/source/NAME`                    |
| Fetch changes for a managed Git registration  | `dotai registry update NAME`                                            |
| Advance an ordinary copied skill              | `dotai skills refresh NAME` in the project                              |
| Advance routed project context                | `dotai context sync --registry` in the project, then review and confirm |

## 6. Use skills in Git worktrees

The approved first-release approach is a documented workflow: **each worktree is an independent target**. Dotai does not automatically find your other worktrees, inherit their skill selections, or manage their creation and deletion.

First, keep ordinary skill activations and their local ownership manifest out of Git. Add these patterns to the repository's root `.gitignore` and commit the ignore rules so they can travel with the repository:

```gitignore
/.agents/skills/
/dotai-lock.json
```

Dotai does not add these rules for you. Ignoring only `.agents/skills/` leaves the manifest's target ID vulnerable to being checked out into multiple worktrees. If either path is already tracked, adding an ignore rule does not untrack it; resolve that Git tracking deliberately before relying on this workflow. Keep `.agents/context/` and `AGENTS.md` tracked, rather than ignoring all of `.agents/`.

For example, create a trial worktree from your storefront checkout using an unused branch name and directory:

```bash
git -C ~/work/storefront worktree add -b skill-trial ../storefront-feature
cd ~/work/storefront-feature
dotai skills add code-review
```

The current directory is the default target, so no `--target` is needed here. With the ignore rules in place and the activation files untracked, a new worktree starts without ordinary skill activations. Its first explicit activation creates its own local manifest and target ID, and records its location in the central state. Keep the live skill's development checkout available while any worktree links to it.

**Check your result:** storefront and storefront-feature can link the same registered skill while keeping separate ownership records. Removing the feature worktree's activation will not remove the main checkout's activation. A source edit still reaches both if both use live links. Use `--copy` in a worktree when you want an independent snapshot instead.

Tracked context behaves like the rest of your checked-out project files: if the revision includes its copied toolboxes, ownership metadata, and `AGENTS.md` routes, those files are present in the worktree. They do not create an ordinary skill activation or block unregistering.

Before deleting your trial worktree, inspect and detach its ordinary activations:

```bash
cd ~/work/storefront-feature
dotai skills list --all
dotai skills remove --all
```

If the list includes internal skills, remove those by exact name too; selection `--all` excludes internal entries. If removal refuses an edited copy, preserve and reconcile the edits before proceeding. After all ordinary activations are successfully detached, preserve any project/context work through your normal Git workflow, then remove the worktree:

```bash
cd ~/work/storefront
git worktree remove ../storefront-feature
```

Detaching clears only this worktree's activation usage. An empty local manifest may remain until directory deletion, but your registry, skill sources, and other worktrees stay unchanged. Unregistering a skill remains blocked while another worktree still has a known live link to it.

If you delete a worktree first, Dotai does not automatically forget its recorded links. The unreachable reference can block unregistering until you independently verify deletion and follow the PRD's backed-up central-state recovery procedure. Likewise, if a tool copies `dotai-lock.json` between existing worktrees, duplicate target IDs remain an ownership conflict; Dotai does not silently repair them. Git-aware identity handling, automatic cleanup, and a `forget-target` command are deferred.

## Where the registry data lives

The design separates skill content, central bookkeeping, and each project's ownership records.

| Location                                                                  | What it holds                                                                                                                |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `~/.dotai/skills-state.json`                                              | One central state file containing registrations and known ordinary project/global skill usage                                |
| `~/.dotai/skills/NAME/`                                                   | A stable entry reaching a live local toolbox or managed Git content                                                          |
| Your development checkout, such as `~/work/my-skills/skills/code-review/` | The editable original files for a live local skill                                                                           |
| Private storage under `~/.dotai/`                                         | Captured snapshots, managed Git staging/revisions, and supporting integrity/recovery material; exact paths are not finalized |
| `PROJECT/.agents/skills/NAME/`                                            | That project's ordinary skill link or complete copied toolbox                                                                |
| `PROJECT/dotai-lock.json`                                                 | That checkout/worktree's local, untracked ordinary activation ownership manifest                                             |
| `PROJECT/.agents/context/project-skills/NAME/`                            | A copied, tracked context toolbox                                                                                            |
| `PROJECT/.agents/context/project-skills.json`                             | Context's separate source, snapshot, and ownership records                                                                   |
| `PROJECT/AGENTS.md`                                                       | Context's managed routing section alongside the project's other guidance                                                     |

`PROJECT` means the selected project directory. These are proposed locations, not files created by reading this guide.

The central registry is outside agent discovery. Optional `dotai skills add NAME --global` is a separate, explicit action that activates under `~/.agents/skills/`, with ownership at `~/.agents/.dotai-lock.json`. You do not need global activation for any tutorial above.

The stable registry entry and the original source serve different purposes: the entry gives projects a consistent link destination, while your development checkout remains the editable source. A managed Git entry instead reaches Dotai-managed fetched content. The central JSON file stores metadata and relationships, not the text of every `SKILL.md` or its supporting resources.

## What the central data looks like

At a high level, `~/.dotai/skills-state.json` answers two questions: **what is registered, and which known targets use it?** Registrations and usage share one file, schema version, registry identity, and generation.

| Field        | Meaning                                                     |
| ------------ | ----------------------------------------------------------- |
| `version`    | The state format version Dotai must understand              |
| `registryId` | The identity of this user's registry                        |
| `generation` | The saved state revision used to coordinate changes         |
| `entries`    | Registrations keyed by the names you select in commands     |
| `targets`    | Known ordinary activation targets keyed by their target IDs |

Here is an illustrative completed-state example for the local skill and storefront link from the tutorial. Paths, IDs, and digest values are placeholders; this is not a configuration file to create manually.

```json
{
  "version": 2,
  "registryId": "registry-uuid",
  "generation": "generation-uuid",
  "entries": {
    "code-review": {
      "kind": "local",
      "path": "/Users/example/work/my-skills",
      "skillPath": "skills/code-review",
      "skillName": "code-review",
      "registrationId": "local-registration-uuid",
      "observedDigest": {
        "format": "dotai-toolbox-v1",
        "sha256": "<64 lowercase hexadecimal characters>"
      },
      "previousOrigins": []
    }
  },
  "targets": {
    "storefront-target-uuid": {
      "path": "/Users/example/work/storefront",
      "skills": {
        "code-review": {
          "registrationId": "local-registration-uuid",
          "mode": "link"
        }
      }
    }
  }
}
```

Read this as: “`code-review` is backed by this original local toolbox; the storefront target uses a link to that registration.” A copied activation records `mode: "copy"` instead.

Central state v2 adds registration-scoped previous source identities. Valid v1 state is read without rewriting it, and the next state-changing operation writes v2 while preserving registry/registration IDs and target usage. Ordinary activation and context manifests remain v2 and require no project migration. Unknown versions, malformed history, duplicate identity claims, and inconsistent ownership are rejected.

A digest is a fingerprint of content. For a live registration, the observed digest describes the last validated content, not a pinned version of the files an agent currently reaches. The source can change independently.

A managed Git entry uses `backing.kind: "managed-git"`. It records the original repository, skill path/name, requested branch/tag/commit policy, resolved commit and content digest, and the materialized name/digest. Keeping requested and resolved versions separate lets a branch continue following new commits while a commit-pinned registration stays pinned. If a managed skill is registered under an explicit alias, provenance retains its original identity.

The completed-state example omits publication/recovery fields, whose encoding must be settled before implementation. Both `entries` and `targets` are required even when empty. Dotai must treat missing required sections or unsupported formats as errors rather than silently resetting the library.

## Why projects keep their own records

The central `targets` section helps Dotai locate known consumers and protect live links when unregistering a skill. It does not grant permission to delete whatever happens to exist at a remembered path. The project's manifest and actual filesystem state establish what Dotai owns there.

An ordinary project's local, untracked `dotai-lock.json` contains its target ID and activations. Each independently activated checkout/worktree gets its own ID. A link identifies the registry and registration it follows. A copy retains its original source identity, materialized name, captured revision, and content digest. That lets Dotai distinguish an unchanged snapshot from local edits and prevents a different source that later reuses the same name from silently replacing it.

Context's `project-skills.json` remains separate. Registry-backed context needs a catalog-source variant and original identity/snapshot information for each copied entry; its exact evolved schema is not finalized. Context snapshots are not ordinary activations and do not create blocking references in the central target tracking.

These boundaries explain portability:

- Live links and central target locations are machine-specific. Moving or deleting your development checkout can break local links.
- Ordinary copied toolboxes are self-contained; refreshing requires a matching registration on the current machine.
- Context copies and their routes travel with the repository. They remain installed and readable without your registry, and are reported as retired context after their registration disappears. No sync retention selection is needed.

## Finish a trial without deleting your library

To finish a trial across every recorded project and the global target, use:

```bash
dotai skills remove code-review --all-targets
```

This removes owned links and unchanged copies while keeping the registration,
original source, and tracked context. Multiple names are accepted. Omit names for
an unchecked picker, or use `--all-targets --all` to remove visible skills across
known targets. Internal skills require explicit names. `--all-targets` cannot be
combined with `--target` or `--global`.

Every affected target must pass ownership and drift checks before removal starts.
An unreachable target, edited copy, or replaced path blocks the batch; a later
write failure reports completed targets and stops before processing later ones.
Only recorded consumers are covered. Unregistering remains a separate command
and still refuses active or uncertain ordinary links.

Remove the storefront activation when you no longer want that project to use it:

```bash
dotai skills remove code-review --target ~/work/storefront
```

This removes that project's owned link, leaving the registration and source intact. Removing an ordinary copied activation also leaves the registry intact and refuses to delete a locally edited copy.

If you later want to remove the registration itself:

```bash
dotai registry unregister code-review
```

Dotai blocks this while known active or uncertain ordinary links still need it. Unregistering a live local skill never deletes its original development directory. Existing ordinary copies and context snapshots survive and do not block removal. To remove routed context, use the separately proposed `dotai context remove ~/work/team-app`, explicitly select the owned entries to remove, and review/confirm their toolbox and route deletions. Skipping an entry during `context sync` never removes it.

## A first exercise

Choose one instruction you repeatedly give agents. Package it as a small skill, register it, and link it into a project. Improve it after using it on real work. Capture a copy in a second project, then edit the source again and verify that only the linked project follows the change. Finally, use `context add` to put the proven skill into a third project's context and inspect its copied toolbox, ownership metadata, and `AGENTS.md` route in Git. Improve the source again, run `context sync --registry`, and choose whether to update its local snapshot. Skip it once and verify that both its toolbox and route remain unchanged; run sync again to see the pending update still offered.

For command details, conflict handling, and the full proposed state sketches, see the [Skill Registry specification](../specs/prd-skills-registry.md).
