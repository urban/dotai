# Update skills

A single edit can reach three projects at different times. Follow code-review from your library into a link, a copy and committed team context.

## Update the library

Assume [storefront links the skill and payments has a copy](/docs/guides/links-and-copies/). Add a check for missing regression tests in the local source, or use a Git source whose branch already contains the change.

```sh
dotai registry update code-review &&
dotai registry list --verbose
```

- **Local directory.** Storefront sees your edit immediately. [registry update](/docs/reference/registry/update/) records the current content for comparison.
- **Git.** The update fetches the registered revision. A branch can advance. A pinned commit stays pinned. Storefront follows the managed snapshot.

Check the instructions in storefront and reload the agent if needed. Both payments and team-app still have their old copies.

## Refresh payments

After reviewing the source, use [skills refresh](/docs/reference/skills/refresh/) to take the current registered content. This step works without fetching from Git.

```sh
dotai skills refresh code-review --target ~/work/payments &&
dotai skills list --target ~/work/payments
```

Check for **Copied** and **Current**. If the copy has local edits, [preserve them before retrying](/docs/guides/troubleshooting/#edited-copy).

## Sync team-app

Assume you [committed team context](/docs/guides/team-context/) with `--registry`. In the root of `team-app`, run `dotai context status --verbose` and look for **Update available**.

```sh
dotai context sync --registry
```

Select `code-review` in the terminal, preview and confirm. [context sync](/docs/reference/context/sync/) leaves skipped updates available. Run status again to verify **Source matches**, then review and commit the changes.

For context added with `--source`, pass the same source to sync. Status alone never checks a remote for updates.
