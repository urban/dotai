# Reference repositories

Give an agent a local checkout of a dependency so it can inspect the source and tests alongside your project.

## Clone once

Install Git and pick a repository you trust. This example uses Effect and assumes the name `effect` is free. Check the [local list](/docs/reference/repos/list/) first.

```sh
dotai repos init &&
dotai repos list
```

[Add the repository](/docs/reference/repos/add/) if it’s missing. Adding an existing checkout can pull changes that affect other projects.

```sh
dotai repos add https://github.com/Effect-TS/effect.git effect &&
dotai repos list
```

Look for **Found**. That confirms the local checkout exists. Check its revision against the dependency version your project uses.

## Link from a project

Run [repos link](/docs/reference/repos/link/) from the root of `storefront`.

```sh
dotai repos link effect
```

Inspect `.dotai/repos/effect` and review any `.gitignore` change. The link points to the shared checkout. Repeat in each project that needs it.

Adapt the guidance printed by [repos init](/docs/reference/repos/init/) for your `AGENTS.md`. Keep it outside the [team context](/docs/guides/team-context/) section.

```markdown
When .dotai/repos/effect is available, consult its source and tests
for Effect usage. Treat the checkout as read-only. Import from the
installed package.
```

## Update or detach

[repos update](/docs/reference/repos/update/) attempts to advance all shared checkouts. Every linked project sees the changes. Read the report for skipped repositories even when the command succeeds.

To detach just this project, run [dotai repos unlink effect](/docs/reference/repos/unlink/) from its root. The shared checkout stays available.
