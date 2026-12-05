# @urban/dotai-core

Reusable Effect services for the Dotai registry, skill activation, project context,
and reference repositories. Core owns source acquisition, Git operations,
persistence, ownership checks, safe filesystem writes, and coordinated mutations.
It does not discover the process environment, provision a platform, prompt, render
terminal output, start a runtime, or select exit codes.

## Install and runtime

The package ships TypeScript source, following this repository's existing Bun
package convention. Use Bun 1.4 or later, or a TypeScript-aware build/runtime that
can consume these exports. Core has no Bun dependency. It requires Effect
`4.2.0`; use the same Effect installation in the calling adapter.

A Bun adapter can install the matching platform packages:

```sh
bun add @urban/dotai-core effect@4.2.0 @effect/platform-bun@4.2.0 @effect/platform-node-shared@4.2.0
```

Pin both platform packages to the same Effect version. Effect's platform APIs are
marked unstable and may change in minor releases. The CLI
ships an explicit matching dependency; another adapter must make the equivalent
platform choice itself. Core does not choose that adapter's platform.

Managed storage currently supports macOS/Linux local disks with safe rename,
symlinks and exclusive lock-directory creation. Git must be available for
Git-backed operations. The safety and manual-recovery guarantees described in the
repository README apply equally to service calls.

## Compose and call

The adapter supplies absolute invocation/home directories and the host platform;
`CoreConfig` never reads them from the process. Both directories must already
exist. This example supplies Bun platform and crypto layers; the actual required
capabilities are `FileSystem`, `Path`, `Digest`, `SecureRandom` and `ChildProcessSpawner`.

```ts
import * as BunServices from "@effect/platform-bun/BunServices";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { Effect, Layer, ManagedRuntime } from "effect";
import { CoreConfig, CoreLayer, Registry, Skills } from "@urban/dotai-core";

const services = CoreLayer.pipe(
  Layer.provide(
    CoreConfig.layerForPaths({
      currentWorkingDirectory: "/absolute/project",
      homeDirectory: "/absolute/home",
      platform: "darwin",
    }),
  ),
  Layer.provide(
    Layer.mergeAll(BunServices.layer, BunCrypto.layerDigest, BunCrypto.layerSecureRandom),
  ),
);

const program = Effect.gen(function* () {
  const registry = yield* Registry;
  const registered = yield* registry.catalog;
  const skills = yield* Skills;
  const active = yield* skills.list({});
  return { registered, active };
});

const runtime = ManagedRuntime.make(services);
try {
  const result = await runtime.runPromise(Effect.scoped(program));
  // The adapter presents result in its own UI or protocol.
} finally {
  await runtime.dispose();
}
```

For a smaller platform without terminal or stdio services, merge `BunCrypto.layerDigest`,
`BunCrypto.layerSecureRandom`, `BunFileSystem.layer` and `BunPath.layer`, then provide them to
`BunChildProcessSpawner.layer` with `Layer.provideMerge`. The isolated consumer
verification uses these capabilities without terminal or stdio services.

Use a separately configured layer/runtime for each invocation environment.
`makeCoreLayer({ progressLayer })` optionally accepts an `OperationProgress` layer
that decorates repository updates. Decoration must preserve the effect's result,
errors, interruption and requirements. `CoreLayer` uses no progress renderer.

Use the complete feature layers when an adapter needs only part of core. They use
exactly the same private implementations and shared dependency layer values as
`CoreLayer`; merging them within one host graph preserves shared dependency
identity. Separate runtimes own separate acquisitions and lifetimes.

```ts
import { RegistryLayer, SkillsLayer } from "@urban/dotai-core/CoreLayer";

const registrationAndActivation = Layer.mergeAll(RegistryLayer, SkillsLayer).pipe(
  Layer.provide(invocationConfig),
  Layer.provide(platform),
);
```

`RegistryLayer`, `SkillsLayer` and `ProjectContextLayer` require `CoreConfig` and
the five `CorePlatform` capabilities. They do not construct repository services
or require progress rendering. `ReposLayer` requires `CoreConfig`, `FileSystem`,
`Path`, `ChildProcessSpawner` and `OperationProgress`; it does not require
`Digest` or `SecureRandom`. Supply `OperationProgress.layerNoop` or your adapter's progress layer
explicitly. For example, merge the first three feature layers with
`ReposLayer.pipe(Layer.provide(customProgress))` to replace the default progress
arrangement through the supported building blocks. The host still owns platform,
configuration and runtime disposal.

## Public modules

Root exports and the named subpaths expose the same supported contracts:

| Export                             | Operations and models                                                                                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@urban/dotai-core/Registry`       | `discover`, `catalog`, `register`, `list`, `update`, `unregister`; source choices, registration inputs, versions, catalog entries, outcomes, `RegistryError` and `RegistryInputError` |
| `@urban/dotai-core/Skills`         | `list`, `listAllTargets`, `add`, `refresh`, `remove`, `removeAllTargets`; target inputs, activation entries, outcomes and retained-content results                                    |
| `@urban/dotai-core/ProjectContext` | scoped `prepare` and `status`; choices, previews, receipts, source/health status and tagged preflight/application/selection/inspection errors                                         |
| `@urban/dotai-core/Repos`          | `init`, `add`, `list`, `update`, `link`, `unlink`, `delete`; structured repository results and tagged repository errors                                                               |
| `@urban/dotai-core/CoreConfig`     | `CoreConfig`, `CoreDirectories`, `MissingHomeDirectoryError`, optional `OperationProgress`                                                                                            |
| `@urban/dotai-core/CoreLayer`      | `CoreLayer`, `makeCoreLayer`, `RegistryLayer`, `SkillsLayer`, `ProjectContextLayer`, `ReposLayer`, `CoreServices`, `CorePlatform`                                                     |

`catalog`, `listAllTargets`, registry `list`, repository `init`, repository `list`
and repository `update` are Effect values;
operations with inputs are functions returning Effects. Import models through
public modules, for example
`type RegistrationInput = import("@urban/dotai-core").RegistrationInput`.
There is no wildcard or private-source export. Storage schemas, manifests,
ownership evidence, writer locks and mutation plans are implementation details.
Do not use filesystem-relative imports to reach them.

## Selection, scope, errors and cancellation

Core returns available choices; the adapter collects names and calls an explicit
operation. Core validates those names and rechecks mutable ownership and safety
conditions when applying changes. Registration, ordinary activation and project
context remain separate operations. Registry updates do not refresh project
copies or context automatically.

`ProjectContext.prepare` retains scoped source resources. Keep preparation,
selection, `preview(names)` and `apply(names)` within one `Effect.scoped` call;
do not store or reuse the prepared value after its scope closes. The adapter owns
its confirmation policy. `apply` repeats safety checks and can fail after a
preview if source or target state changes.

Handle tagged errors with `Effect.catchTag` inside the program before crossing an
imperative runtime boundary. `RegistryInputError` reports an invalid selection;
`RegistryError` reports registry/activation operational or integrity failures.
Project-context errors distinguish preflight, invalid desired names, application
and status inspection; an application error's `partialState` signals that manual
inspection is required. Repository errors distinguish invalid names, dirty or
missing checkouts, Git failures and tracking failures. Platform capability
failures remain typed `PlatformError`s where stated in the service signature.
Do not turn defects or interruption into successful results.

The adapter owns runtime shutdown and request cancellation. Supply the request's
`AbortSignal` to `runtime.runPromise(effect, { signal })` and dispose the runtime
at the adapter's lifecycle boundary. Scoped resources and existing mutation
finalizers remain in Effect; cancellation does not promise undoing already
completed independent mutations or crash recovery. No core import starts a CLI
or calls `runMain`.

A future MCP, HTTP or desktop adapter should depend on these public services,
supply configuration/platform capabilities, map request cancellation, and render
structured results/errors. It must not call CLI commands, recreate persistence
rules, or inspect core's internal storage. An MCP server is not included.

## Release verification

CLI and core use the repository's single Changesets train and fixed version group.
`bun pm pack` resolves catalog and workspace dependency specifiers to concrete
versions. `bun run check:distribution` packs both packages, installs them into
separate temporary core-consumer and CLI projects, typechecks and runs public
service calls, checks private-export rejection, and invokes the installed `dotai`
binary with isolated home/project directories. It never publishes. The local
core tarball substitutes for its not-yet-published version during verification;
manifest checks separately require the CLI's exact matching core version.

`bun run release:pack` retains these verified tarballs and a Changesets v1 artifact
plan in `dist/release/`, with SHA-256 integrity and core ordered before CLI.
`release:publish` uses `changeset publish --from-pack-dir dist/release` so npm
publishes the Bun-packed artifacts, rather than repacking unresolved workspace
manifests. The smoke command verifies that Changesets hands these exact tarball
paths to a local npm probe with Git tags disabled. No registry write is involved
in verification.
