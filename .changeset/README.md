# Changesets

For a change intended for the next package release, run `bun run changeset`,
select the affected public package(s), choose a patch/minor/major bump, and write
a user-facing summary. Commit the generated Markdown file with the change.
Documentation and tooling changes that do not affect a published package can
omit a changeset. Preview queued versions with `bun run changeset status`.

CLI and core share a fixed version group, so a change to either package releases
both at the same version. On pushes to `main`, GitHub Actions creates or updates
the `changeset-release/main` pull request with package versions, changelogs, and
`bun.lock`, and runs `bun run check` before pushing it. No queued changesets means
no release PR or publication.

When ready, add `docs/releases/<version>.md` to the release PR and merge it. Push
the matching `v<version>` tag from the reviewed `main` commit to publish to npm
and create the GitHub release. The initial 0.1.0 release is already prepared and
does not need a changeset or version bump.

For local release preparation, `bun run release:version` applies queued changesets
and updates the lockfile. Review the resulting files, add release notes, and
commit before tagging. See the [release guide](../docs/releasing.md) for GitHub/npm setup and the
first-release procedure.
