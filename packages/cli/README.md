# @urban/dotai

The `dotai` CLI adapter for `@urban/dotai-core`. Use Node.js 24 or later.
The package ships compiled ESM, type declarations and the `dotai` executable.

CLI owns arguments, environment discovery, prompts, terminal output, exit codes,
Node service provisioning and runtime lifecycle. Registry, activation, context and
repository behavior lives in the core dependency. To build another adapter,
use `@urban/dotai-core` public services instead of CLI internals.

The CLI depends on the exact coordinated core version and a matching pair of
`effect` and `@effect/platform-node` packages. `pnpm pack` resolves workspace and
catalog references to concrete versions. A published install needs no checkout.

For local development, `DOTAI_MAPLE_PORT=14318 dotai context status .` exports
the status and state-read spans to a Maple Local listener on `127.0.0.1:14318`.
The same opt-in setting traces registry registration, updates and removal,
plus skill listing, activation, refresh and removal across one or all targets.
An explicit `skills list` records and announces verified project moves. Checking
choices for refresh or removal leaves the registered location unchanged. Each
registry or target manifest save appears under the operation that attempted it.
Tracing is off by default. The exporter excludes project paths, skill names,
domain IDs, span attributes, exception details and environment resource attributes.

Run `dotai --help` for command usage. Add `--verbose` to `dotai registry list`,
`dotai skills list` or `dotai context status` to inspect source details.

CLI and core are released together through
the repository's Changesets workflow. `pnpm run check:distribution` verifies both
packed packages in separate temporary installations before publication and
probes Changesets' artifact handoff without registry writes or Git tags.
`release:pack` retains verified tarballs and a publish plan in `dist/release/`;
`release:publish` uses Changesets' `--from-pack-dir` mode to publish those artifacts
without repacking unresolved workspace dependency specifiers.
