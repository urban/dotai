# Releasing dotai

CLI and core ship TypeScript source for Bun/TypeScript-aware consumers. Bun 1.4
or later runs the installed CLI. Both packages start at 0.1.0 and share a fixed
version group; CLI depends on the exact matching core version.
`bun pm pack` resolves workspace/catalog dependencies in the release manifests.
The CLI also pins `@effect/platform-node-shared` alongside `@effect/platform-bun`
to keep the installed Effect 4.2.0 APIs compatible outside the workspace.

Before preparing a release:

```sh
bun run check
# Optional: retain the verified release artifacts without publishing.
bun run release:pack
```

`check` includes distribution verification. The separate command is useful while
working on packages: it packs both artifacts, installs a standalone core consumer
and standalone CLI into temporary projects, typechecks and calls only public
core APIs, rejects private exports, and exercises the installed CLI with isolated
home/project directories. Dependencies come from Bun's local cache (`bun install`
warms it); no package is published. Only the unpublished core version is
substituted with its verified local tarball. The tests also verify Changesets
receives those tarballs, using a local npm probe with Git tags disabled.

The first release starts from the current implementation, with package changelogs
and [0.1.0 release notes](./releases/0.1.0.md). It is already prepared and does
not need a changeset or version bump.

## Queue changes and prepare versions

For changes intended for the next package release:

```sh
bun run changeset
# Preview the queued version bumps.
bun run changeset status
```

Select the affected package(s), choose a patch/minor/major bump, and write a
user-facing summary. Commit the generated `.changeset/*.md` file with the change.
CLI and core share a fixed version group, so selecting either package versions
both together. Documentation and tooling changes that do not affect the published
packages can omit a changeset.

On pushes to `main`, `.github/workflows/version.yml` creates or updates a
`chore: version packages` release PR on `changeset-release/main`. It consumes the
queued changesets, updates both package versions and changelogs, refreshes
`bun.lock`, and runs `bun run check` before pushing the result. This in-workflow
validation also covers PRs created with the built-in GitHub token, which do not
trigger the separate CI workflow. With no queued changesets, it does nothing.
The workflow can also be run manually on `main`.

When ready to release, add `docs/releases/<version>.md` to that PR, review the
generated versions and changelogs, and merge it. Push a matching version tag from
the reviewed `main` commit using the procedure below. Merging the release PR
prepares the version; pushing the tag publishes it.

For local preparation instead, `bun run release:version` applies queued
changesets and refreshes `bun.lock` in one command. Add the release notes and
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
   `bun run check` for pull requests and pushes to `main` and `next`.

To release the reviewed commit from a clean `main` checkout:

```sh
git switch main
git pull --ff-only origin main
bun install --frozen-lockfile
bun run check
git tag -a v0.1.0 -m "dotai 0.1.0"
git push origin v0.1.0
```

Pushing the tag starts `.github/workflows/release.yml`. It rejects tags that do
not match both package versions or lack `docs/releases/<version>.md`, runs all
checks, packs the artifacts, publishes core before CLI, and creates the GitHub
release. The workflow uses the repository's built-in GitHub token for the release;
no separate GitHub token is required. It creates no per-package Git tags.

For later releases, merge the Changesets release PR (or commit local
`release:version` output) with the matching release notes, then repeat the tag
procedure with the new version. Both package versions, changelogs, release notes,
and `bun.lock` must be committed together before tagging.

`release:pack` retains the verified Bun tarballs and a Changesets v1
`publish-plan.json` in `dist/release/`. The plan publishes core before CLI and
includes each archive's SHA-256 integrity. `release:publish` publishes those
already verified artifacts with `changeset publish --from-pack-dir dist/release
--no-git-tag`; the workflow runs `check` and `release:pack` first. This matters
because Changesets' default npm packaging does not
resolve Bun catalog/workspace references. The artifact route publishes the exact
Bun-packed manifests checked by the isolated smoke workflows.

Distribution verification exercises the actual Changesets artifact handoff with
a local npm process probe and Git tags disabled; it performs no registry writes.
The real publish command writes to npm. Release tags and GitHub releases are
owned by the GitHub workflow. Core and CLI remain on the same release train.
