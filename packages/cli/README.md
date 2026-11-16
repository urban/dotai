# @urban/dotai

The `dotai` CLI adapter for `@urban/dotai-core`. Install and run with Bun 1.4 or
later. The package ships TypeScript source and a `dotai` executable whose shebang
uses Bun.

CLI owns arguments, environment discovery, prompts, terminal output, exit codes,
Bun service provisioning and runtime lifecycle. Registry, activation, context and
repository behavior lives in the core dependency. To build another adapter,
use `@urban/dotai-core` public services instead of CLI internals.

The CLI depends on the exact coordinated core version and matching Effect/Bun
platform prerelease packages. `platform-node-shared` is an explicit dependency
because its upstream prerelease range otherwise permits incompatible APIs.
`bun pm pack` replaces workspace and catalog references with concrete versions;
installation does not require a repository checkout.

Run `dotai --help` for command usage. CLI and core are released together through
the repository's Changesets workflow. `bun run check:distribution` verifies both
packed packages in separate temporary installations before publication and
probes Changesets' artifact handoff without registry writes or Git tags.
`release:pack` retains verified tarballs and a publish plan in `dist/release/`;
`release:publish` uses Changesets' `--from-pack-dir` mode to publish those artifacts
without repacking unresolved Bun dependency specifiers.
