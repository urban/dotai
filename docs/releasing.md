# Releasing dotai

CLI and core ship compiled ESM and TypeScript declarations for Node.js 24
or later. Both packages share a fixed version group. The CLI depends on the
exact matching core version. `pnpm pack` resolves workspace and catalog
dependencies in the release manifests.

Run `pnpm --dir packages/core pack` or `pnpm --dir packages/cli pack` to
inspect one package locally. Each package's `prepack` script forces a fresh
project build and generates `dist/.npmignore` from the compiler's list of
emitted files. This excludes obsolete JavaScript and declarations without
deleting them. Ordinary `pnpm build` stays incremental. If packing refuses
a linked output, a custom `dist/.npmignore` or a nested `.npmignore` or
`.gitignore` under `dist/`, inspect the flagged path before retrying.
Nested rules can hide current modules from the archive.

Before preparing a release, install [Maple Local](../README.md#local-development)
for the trace checks. CI, versioning and release jobs verify the pinned Linux
archive before running the gate. Maple stays outside both published packages.

```sh
pnpm check
# Optional: retain the verified release artifacts without publishing.
pnpm run release:pack
```

`pnpm run check:distribution` runs as part of `pnpm check`. It temporarily
adds stale files under each package's `dist/`, then compares the packed
files with a clean compile in a separate directory using `tar` and `diff`.
Missing, extra or changed outputs fail the check.

It installs each archive in a separate temporary project, compiles the
consumer with `tsc` and checks the same source with `tsrs --noEmit --fast`.
It then moves the installed `dist/index.d.ts` aside. The same JavaScript
must still run, and TSRS must report only TS7016 for the affected package.
This probe changes only the temporary install and restores the declaration
even on failure.

The check exercises public core APIs, rejects private exports and runs the CLI
with disposable home and project directories. Both `dotai --version` and the
exported `cliVersion` must match the packed CLI manifest.

The temporary installs prefer pnpm's cache and may fetch missing metadata
or packages. Only the unpublished core dependency is
overridden with its verified local tarball. A separate Changesets probe runs
with an isolated home and a recording script as its only executable on PATH.
It checks that Changesets hands off the two archives in order, without using a
registry client or creating Git tags.

## Queue changes and prepare versions

For changes intended for the next package release:

```sh
pnpm run changeset
# Preview the queued version bumps.
pnpm run changeset status
```

Select the affected package(s), choose a patch/minor/major bump, and write a
user-facing summary. Commit the generated `.changeset/*.md` file with the change.
CLI and core share a fixed version group, so selecting either package versions
both together. Documentation and tooling changes that do not affect the published
packages can omit a changeset.

On pushes to `main`, `.github/workflows/version.yml` creates or updates a
`chore: version packages` release PR on `changeset-release/main`. It consumes the
queued changesets, updates both package versions and changelogs, refreshes
`pnpm-lock.yaml`, and runs `pnpm check` before pushing the result. This in-workflow
validation also covers PRs created with the built-in GitHub token, which do not
trigger the separate CI workflow. With no queued changesets, it does nothing.
The workflow can also be run manually on `main`.

When ready to release, add `docs/releases/<version>.md` to that PR, review the
generated versions and changelogs, and merge it. Push a matching version tag from
the reviewed `main` commit using the procedure below. Merging the release PR
prepares the version; pushing the tag publishes it.

For local preparation instead, `pnpm run release:version` applies queued
changesets and refreshes `pnpm-lock.yaml` in one command. Add the release notes and
commit the resulting files before tagging.

## GitHub and npm setup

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
   `pnpm check` for pull requests and pushes to `main` and `next`.

To release the reviewed commit from a clean `main` checkout:

```sh
git switch main
git pull --ff-only origin main
pnpm install --frozen-lockfile
pnpm check
version=$(node -p "require('./packages/cli/package.json').version")
git tag -a "v$version" -m "dotai $version"
git push origin "v$version"
```

Pushing the tag starts `.github/workflows/release.yml`. It rejects tags that do
not match both package versions or lack `docs/releases/<version>.md`, runs all
checks, packs the artifacts, publishes core before CLI, and creates the GitHub
release. The workflow uses the repository's built-in GitHub token for the release;
no separate GitHub token is required. It creates no per-package Git tags.

For later releases, merge the Changesets release PR (or commit local
`release:version` output) with the matching release notes, then repeat the tag
procedure with the new version. Both package versions, changelogs, release notes,
and `pnpm-lock.yaml` must be committed together before tagging.

`release:pack` retains the verified pnpm tarballs and a Changesets v1
`publish-plan.json` in `dist/release/`. To keep the same files elsewhere, run
`pnpm run check:distribution --out-dir PATH`. Use a real directory with no
symlinked ancestors. A link, including a dangling symlink or a hard link, at
any of the three destinations blocks the entire write. After inspection,
choose a different directory or move the conflicting entry aside and retry.

The plan publishes core before CLI and includes each archive's SHA-256
integrity. The workflow runs `check` and
`release:pack` first. Only the release job should run `release:publish`.
It uses `changeset publish --from-pack-dir dist/release --no-git-tag` to hand
the verified archives to pnpm in dependency order.
