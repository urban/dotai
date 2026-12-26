# Git worktrees

Each worktree chooses its own skills from your registry. Committed team context follows the checked-out revision.

## Create a separate target

Start at the root of the `storefront` repository with [local activations ignored](/docs/reference/files-and-storage/#keep-activations-local) and untracked. Choose an unused branch name and a new sibling directory.

```sh
git worktree add -b review-checks ../storefront-review &&
dotai skills list --all --target ../storefront-review
```

Expect no active skills in this fresh target. Leave the original `dotai-lock.json` in place. Copying it into another worktree duplicates the target ID and can block changes.

## Select skills

With [code-review registered](/docs/guides/skill-library/), [activate it](/docs/reference/skills/add/) in the new worktree.

```sh
dotai skills add code-review --target ../storefront-review &&
dotai skills list --target ../storefront-review
```

Both linked worktrees see the same edits. For an independent snapshot, choose [a copy](/docs/guides/links-and-copies/) when adding the skill.

## Before removing the worktree

While the directory still exists, save your work and inspect `dotai skills list --all --target ../storefront-review`. To detach the example skill, run the following from the original storefront root.

```sh
dotai skills remove code-review --target ../storefront-review &&
dotai skills list --all --target ../storefront-review
```

[Remove](/docs/reference/skills/remove/) any remaining activations by exact name, including internal skills. Verify the list is empty and check Git status before retiring the worktree through Git. Deleting the directory first can leave [uncertain links](/docs/guides/troubleshooting/#unregister-is-blocked).
