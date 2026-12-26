# Troubleshooting

After a failed change, check what succeeded before retrying. Earlier items in a batch can survive a later failure.

## Missing skill or moved project

From the intended project root, inspect the registration and the project separately.

```sh
dotai registry list --all --verbose &&
dotai skills list --all --verbose
```

A registered skill still needs [activation](/docs/guides/links-and-copies/). After a project move, [skills list](/docs/reference/skills/list/) records a verified move and announces it once. If both directories exist, inspect their manifests and links before deciding which one to keep.

If you moved the local source, point [registry update](/docs/reference/registry/update/) at the new directory containing `SKILL.md`. Check that its directory and frontmatter names still match the registration. Replace the example path first.

```sh
dotai registry update code-review --path ~/new-library/skills/code-review
```

## Edited copy

Back up the entire copy outside the managed directory. Compare your edits with the original snapshot and keep any changes you want separately. Restore the verified, unedited snapshot before [refreshing](/docs/reference/skills/refresh/). A missing owned copy can also be recreated by refresh when the matching registration is available.

## Unregister is blocked

[Unregistering](/docs/reference/registry/unregister/) requires clearing active and uncertain links. Check each project and the global target. [Detach](/docs/reference/skills/remove/) only the links you’ve identified. Copies and team context can stay.

If a [worktree](/docs/guides/worktrees/) is already gone, stop writers and back up the current [registry state](/docs/reference/files-and-storage/#personal-library). Verify permanent deletion and ownership before any manual repair. Preserve unrelated targets and registrations. If you cannot identify the obsolete usage record with certainty, leave the state intact.

## Context conflict or interrupted write

For a stale preview or busy lock, wait for other writers to finish and review a fresh preview. Never clear a lock while a writer may still be active.

For a partial write, stop writers and preserve the current files, manifests and any retained copies named in the error. Check [context status](/docs/reference/context/status/) and Git status. Compare the [tracked paths](/docs/reference/files-and-storage/#commit-team-guidance) with a known good commit. Save untracked files separately before restoring affected content. Sync cannot repair damaged ownership or recover untracked files.
