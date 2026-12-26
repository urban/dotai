## Development Workflow

- The git base branch is `main`.
- Follow the [CLI design rules](DESIGN.md) when adding or changing commands,
  help, terminal output, prompts or progress indicators.
- Use Node.js 24 or later and the pnpm version pinned in `package.json`.
  Run `pnpm install --frozen-lockfile` to reproduce the workspace. Keep exact
  external pins in the default `pnpm-workspace.yaml` catalog and use `catalog:`
  in each consuming package. Use `workspace:*` for the local core dependency.
- After changes, run `pnpm check` from the root. Review automatic fixes and
  rerun after repairs. CI rejects uncommitted fixes. Lefthook runs this same
  check and stages repairs on already-staged paths. Keep partial edits separate
  and resolve restoration conflicts before retrying. Hook installation is
  explicit with `pnpm run hooks:install`.
- `pnpm build` uses `tsc -b` and project references to build core before CLI.
  Both packages ship ESM and declarations from `dist`. Use NodeNext-compatible
  relative imports ending in `.js` in package source. Keep tests and tooling
  out of the published files. `pnpm run cli --help` builds and runs the CLI.
- `pnpm typecheck` uses TSRS in fast mode across production code, tests and
  tooling. Keep its version compatible with the Effect wrapper and Oxlint.
  The lint command uses the wrapper directly without patching the pnpm store.
  Run the source guard before and after lint fixes to catch type-only imports.
- Extend Cloudflare and Effect recommended in `oxlint.config.ts`. Keep warnings
  fatal and apply the same safety rules in tests. `pnpm run check:diagnostics`
  exercises broken and corrected examples without applying fixes.
- Install Maple Local on `PATH` for the gate and pre-commit hook. See the
  [development instructions](README.md#local-development). `pnpm run check:maple`
  checks raw OTLP and independently retrieves success and failure traces for
  context status and mutations, registry writes, skill mutations and repository
  changes from a disposable offline store. Trace confirmed context application
  through completion. Verify refused writes, failed saves and recovery across
  CLI restarts. Use only disposable projects and local Git remotes. Keep checks
  bounded, report trace IDs, spans, statuses and disclosure checks, and never
  retain raw payloads.
- Keep skill picker discovery read-only. Check that an explicit `skills list`
  records and announces a verified project move once. Expect `Skills.list` and
  its `RegistryStore.save` child span to show `Error` on a failed save and
  `Unset` on success.
- Repository commands report operational failures on stderr and exit with
  status `1`. A completed `repos update` exits with status `0` even when it
  reports skipped checkouts.
- The CLI owns the Node runtime and platform layers. Core stays independent
  of the host. Preserve the public core subpaths, fixed Changesets group and
  isolated tarball checks. Never publish as part of validation.
- Use the branded UUID schemas in `RegistryState.ts` for registry IDs,
  registration IDs, target IDs and registry generations. Preserve their plain
  JSON string representation. Keep validated skill names, verified commits and
  canonical paths branded inside core. Use `Record.toEntries` to preserve skill
  and target keys. Check live path identity with `realPath` even after decoding
  the stored path.
- The CLI manifest owns the version shown by `dotai --version` and `cliVersion`.
  Keep both packed consumers under TSRS. With the entry declaration removed
  from a disposable installation, JavaScript must still run and TSRS must
  diagnose the missing declaration for that package.

The [Stack standards](https://the-stack.urbanfaubion.com/docs/references/changelog.md)
reviewed for the workspace migration were `73535241fb72250c`. The local Stack
checkout used for linting and local tracing records `4e516a11cbea4540`.
The package verification review used `9918047f1799ac23`.
For CLI changes, check stdout, stderr, exit status and what survives a restart
using disposable home and project directories.

## Code Quality Standards

### Type imports and `tsgo` stability

`tsgo` can hang instead of exiting when this repository uses TypeScript type-only import declarations or specifiers. Do not write either of these forms:

```ts
import type { Foo } from "path/to/foo";
import { runtimeValue, type Foo } from "path/to/foo";
```

Import every external type through an import type expression alias instead:

```ts
type Foo = import("path/to/foo").Foo;
```

Keep runtime imports as ordinary imports, and declare the type alias separately. Apply this rule in source files, tests, scripts, and configuration files. Before completing TypeScript changes, search the changed files for `import type` and inline `type` import specifiers and replace them with import type expression aliases.

- Always verify the exact API shape by checking signatures, parameter types, return types, setup patterns and test usage.
- **Never compromise type safety**: No `any`, no non-null assertion operator (`!`), no type assertions (`as Type`)
- **Make illegal states unrepresentable**: Model domain with ADTs/discriminated unions; parse inputs at boundaries into typed structures; if state can't exist, code can't mishandle it
- **Unstable Effect APIs are allowed**: Use required upstream APIs marked `@stability unstable`, and maintain scoped `allowedUnstableApis` entries for the modules or exports the repository uses. Adding or updating these entries does not require user approval. Keep the unstable-API diagnostic enabled for APIs outside that list; this permission does not cover experimental APIs.
- **Never suppress deterministic feedback**: Except for the scoped unstable-API configuration above, do not disable, mute, or bypass Effect diagnostics or linting rules with inline comments, config exceptions, or command flags. Fix the underlying issue instead so validation remains deterministic.

## Architecture and Separation of Concerns

Design orthogonal modules: changing one concern should not require changes to unrelated concerns.

- Give each module one clear responsibility and one small interface. Keep implementation details private to the module that owns them.
- Separate domain policy from mechanisms and adapters. Domain behavior must not depend on CLI parsing, filesystem layout, provider response shapes, benchmark fixtures, or other delivery details.
- Put each fact, rule, and transformation in one owning module. Callers should use that module's interface rather than duplicate its knowledge.
- Keep dependencies directional. Higher-level workflows may compose lower-level modules; lower-level modules must not import callers or encode caller-specific behavior.
- Depend on public package exports. Do not reach into another package's private source files or make callers reproduce its internal conventions.
- Keep public contracts expressed in user-facing domain terms. Do not expose internal paths, document organization, link syntax, memory layers, provider metadata, ranking details, or implementation traces unless they are explicitly part of an approved public contract.
- Treat tests as callers of the interface. Black-box and cross-package tests must assert public behavior only; tests that know implementation details belong in the package that owns that implementation.
- Keep fixtures opaque across seams. A consumer may supply a fixture through a public input, but must not inspect its internal structure to determine expected behavior.
- Avoid pass-through abstractions. Add a seam only when it hides meaningful complexity or when multiple adapters genuinely vary behind the same interface.
- When a change mixes concerns, split it into independently named modules before extending behavior. If two parts must change together, make the ownership relationship explicit and verify that the dependency points in one direction.

Before completing a change, check:

1. Can the implementation change without forcing unrelated callers or tests to change?
2. Does each piece of domain knowledge have exactly one owner?
3. Do cross-package tests know only public inputs and outputs?
4. Have internal implementation details stayed behind their owning interface?

## Reuse and Helper Placement

- Treat DRY as single ownership of knowledge, rules, and transformations—not elimination of superficial repetition. Prefer small duplication over a premature or misplaced abstraction.
- Keep one-off implementation details private and local. Extract only to centralize domain knowledge, hide meaningful complexity, or support proven reuse.
- Keep domain behavior in its owning module. Place only truly domain-agnostic, pure, shared helpers in the owning package's established utility module; do not create catch-all utility folders or violate dependency direction.
- Before adding a helper, find its proper owner and extend that module only when the behavior fits its responsibility.
- Inline trivial one-off expressions. Avoid pass-through wrappers or aliases; extracted names must communicate behavior or domain intent.

## Reference implementations

When executing coding tasks, use repos within `.dotai/repos/` as read-only reference implementations for architecture and coding standards.

- Before implementing a Ticket, inspect the relevant source, tests, configuration, and repository guidance in both references.
- Follow their established patterns for module boundaries, project structure, Effect usage, TypeScript style, and testing where those patterns apply.
- Do not copy repository-specific product behavior, package-manager choices, or release workflow. This repository's specifications and instructions remain authoritative whenever they differ.
- Do not edit the reference repositories or import application code from them.

## Effect

When writing Effect code, inspect `.agents/context/repos/effect/` for idiomatic usage, tests, module structure and API design. Treat `.agents/context/repos/effect/LLMS.md` as authoritative for Effect patterns. Verify API availability against the installed version. Use the read-only `.dotai/repos/effect/` checkout to consult release-tagged tests when needed.
