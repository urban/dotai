# Changesets

Changesets are optional notes for changes intended for the next package version.
Ordinary development commits do not require one. The accumulated notes from
unreleased development were cleared when establishing the 0.1.0 baseline.

CLI and core share a fixed version group. `bun run release:version` applies queued
notes to package versions and changelogs; run `bun install` afterward to update
the lockfile. Review both package versions, add `docs/releases/<version>.md`, and
commit the release preparation before pushing a version tag.

Changesets also publishes the verified Bun tarballs to npm. The GitHub workflow
owns release tags and GitHub releases. See the repository README for setup and
the first-release procedure.
