# @urban/dotai

## 0.2.1

### Patch Changes

- c4c9c59: Prevent overlapping context changes from overwriting each other's routes and tracked skills. If another writer changes the project after preview, run the command again to review the updated plan.
- c4c9c59: Ship only current JavaScript and type declarations in both packages, even when an earlier build left files from renamed or deleted modules.
- c4c9c59: Keep the writer lock through an interrupted registry change, skill installation, refresh, removal or project move. Finish the current change before stopping so a late write cannot overwrite a later command's changes.
- c4c9c59: Prevent registry and skill changes from starting when their shared lock becomes available too late. The five-second limit applies to acquiring the lock. Batches already in progress can finish.
- c4c9c59: Keep skill selection read-only when a project moves. Running `dotai skills list` still records and announces a verified move. Local tracing now shows the listing and its registry save.
- Updated dependencies [c4c9c59]
- Updated dependencies [c4c9c59]
- Updated dependencies [c4c9c59]
- Updated dependencies [c4c9c59]
- Updated dependencies [c4c9c59]
  - @urban/dotai-core@0.2.1

## 0.2.0

### Minor Changes

- 48d7ed7: Make help, interactive selection, change previews, receipts and error recovery consistent across the CLI. Use `dotai registry list --verbose`, `dotai skills list --verbose` and `dotai context status --verbose` to inspect source and version details. Core provides lookup context for unknown skills and reports when a pull moved the checkout. Human-readable output has changed. Existing command names and selection defaults are preserved.
- 48d7ed7: Show progress for repository transfers, registry operations, project context changes and skill maintenance. Keep prompts clear and omit animation from redirected output. Core adapters can now observe individual transfers and batch items.
- d46b503: Upgrade to Effect 4.2.2 and matching platform packages, migrate to the current module paths, and remove the CLI release-candidate compatibility declaration.

  Core adapters must now provide Effect's `Digest` and `SecureRandom` services in place of `Crypto`. Node adapters can use `NodeCrypto.layerDigest` and `NodeCrypto.layerSecureRandom` alongside `NodeServices.layer`.

- 30f812a: Add opt-in local tracing for `dotai context status`, registry changes and skill activation, refresh and removal. Each registry or target manifest save has its own span. Set `DOTAI_MAPLE_PORT` to send operation names, timing, trace and span IDs and statuses to Maple Local on loopback. Tracing is off by default.
- 30f812a: Extend opt-in local tracing to confirmed project context changes and repository mutations. Trace failed applications, Git transfers and link registry saves without exporting project paths, names or Git URLs.
- 1198ff2: Run dotai on Node.js 24 or later. Both packages now ship compiled ESM and TypeScript declarations. The CLI command names, core import paths and stored data formats stay the same.
- 8a7810f: Check and update reference repositories in parallel. `dotai repos update` shows queued, active, changed, current and skipped checkouts in place and prints a single final report to pipes. Core reports whether each checkout changed or why it was skipped.

### Patch Changes

- 48d7ed7: Use the same final report rows for single and batch operations, including every `dotai repos` command. Resolve `github:` and `gitlab:` skill sources with optional Git refs. Repository commands now exit with status 1 on operational failures. A completed `repos update` reports skipped checkouts separately from unchanged ones and exits successfully.
- 48d7ed7: Report the installed package version through `dotai --version`, `dotai -v` and the exported `cliVersion` value.
- 8a7810f: Serialize repository link changes across projects sharing a home so concurrent links remain registered and `dotai repos delete` can clean them up. Report occupied locks and preserve existing registry data on failed saves.
- Updated dependencies [48d7ed7, d46b503, 30f812a, 1198ff2, 8a7810f]
  - @urban/dotai-core@0.2.0

## 0.1.0

Initial release of the Bun CLI for skill registration, project and global skill activation, copied project context, and reference repository management. Uses the matching `@urban/dotai-core` 0.1.0 services.
