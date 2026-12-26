# Links and copies

Use a link for a project that follows every edit. Use a copy when the project needs a review before taking new instructions.

## Link in storefront

Start with [code-review registered](/docs/guides/skill-library/) and no existing activation in either project. Check your [ignore rules](/docs/reference/files-and-storage/#keep-activations-local) first.

```sh
dotai skills add code-review --target ~/work/storefront &&
dotai skills list --target ~/work/storefront
```

Look for **Linked**. The default [skills add](/docs/reference/skills/add/) mode creates a symlink at `.agents/skills/code-review`. Editing through it changes shared files. Edit your local library directly or update the upstream Git source.

## Copy into payments

```sh
dotai skills add code-review --copy --target ~/work/payments &&
dotai skills list --target ~/work/payments
```

Look for **Copied**. The directory contains a snapshot, including supporting files. After a library change, compare the two projects’ `.agents/skills/code-review/SKILL.md` files. Storefront follows local edits immediately and Git changes after a registry update. [Refresh payments](/docs/guides/updates/) when ready.

## Switch modes

Inspect [skills list](/docs/reference/skills/list/) with `--verbose` in the project. Save any edits separately. Once you’ve verified the source and can safely give up the current activation, [remove it](/docs/reference/skills/remove/) and add it again in the desired mode.

For guidance teammates can read from a fresh clone, [commit team context](/docs/guides/team-context/).
