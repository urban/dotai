import {
  NodeChildProcessSpawner,
  NodeCrypto,
  NodeFileSystem,
  NodePath,
} from "@effect/platform-node";
import { Effect, Equal, FileSystem, Layer, ManagedRuntime, Schema } from "effect";
import {
  CoreConfig as RootCoreConfig,
  CoreLayer as RootCoreLayer,
  ProjectContext as RootProjectContext,
  Registry as RootRegistry,
  Repos as RootRepos,
  Skills as RootSkills,
} from "@urban/dotai-core";
import { CoreConfig } from "@urban/dotai-core/CoreConfig";
import { CoreLayer } from "@urban/dotai-core/CoreLayer";
import { ProjectContext } from "@urban/dotai-core/ProjectContext";
import { Registry } from "@urban/dotai-core/Registry";
import { Repos } from "@urban/dotai-core/Repos";
import { Skills } from "@urban/dotai-core/Skills";

type RegistrationInput = import("@urban/dotai-core").RegistrationInput;
type AddSkillsInput = import("@urban/dotai-core").AddSkillsInput;
type ContextInput = import("@urban/dotai-core").ContextInput;

class ConsumerVerificationFailed extends Schema.TaggedError<
  ConsumerVerificationFailed,
  { readonly brand: unique symbol }
>()("ConsumerVerificationFailed", { reason: Schema.String }) {}

const expectResult = (actual: unknown, expected: unknown, reason: string) =>
  Equal.equals(actual, expected) ? Effect.void : ConsumerVerificationFailed.make({ reason });

const [projectRoot, homeRoot, sourceRoot] = Schema.decodeUnknownSync(
  Schema.Tuple([Schema.String, Schema.String, Schema.String]),
)(process.argv.slice(2));

const platform = NodeChildProcessSpawner.layer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      NodeCrypto.layerDigest,
      NodeCrypto.layerSecureRandom,
      NodeFileSystem.layer,
      NodePath.layer,
    ),
  ),
);
const services = CoreLayer.pipe(
  Layer.provide(
    CoreConfig.layerForPaths({
      currentWorkingDirectory: projectRoot,
      homeDirectory: homeRoot,
      platform: process.platform,
    }),
  ),
  Layer.provideMerge(platform),
);

const program = Effect.gen(function* () {
  yield* expectResult(
    RootCoreConfig === CoreConfig &&
      RootCoreLayer === CoreLayer &&
      RootProjectContext === ProjectContext &&
      RootRegistry === Registry &&
      RootRepos === Repos &&
      RootSkills === Skills,
    true,
    "public core subpaths",
  );
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(`${sourceRoot}/alpha`, { recursive: true });
  yield* fs.writeFileString(
    `${sourceRoot}/alpha/SKILL.md`,
    "---\nname: alpha\ndescription: Consumer example\n---\n\nExample guidance.\n",
  );
  const registry = yield* Registry;
  const discovered = yield* registry.discover(sourceRoot);
  yield* expectResult(
    discovered.map((skill) => skill.name),
    ["alpha"],
    "public discovery",
  );
  const registration: RegistrationInput = { source: sourceRoot, names: ["alpha"] };
  yield* expectResult(
    yield* registry.register(registration),
    [{ name: "alpha", status: "registered" }],
    "public registration",
  );
  const skills = yield* Skills;
  const activation: AddSkillsInput = { names: ["alpha"], mode: "copy" };
  yield* expectResult(
    (yield* skills.add(activation)).outcomes,
    [{ name: "alpha", mode: "copy", status: "added" }],
    "public activation",
  );
  yield* expectResult(
    (yield* skills.list({})).entries.map((entry) => entry.name),
    ["alpha"],
    "public activation listing",
  );
  const unknown = yield* skills.add({ names: ["unknown"], mode: "copy" }).pipe(Effect.flip);
  yield* expectResult(unknown._tag, "RegistryInputError", "public typed input error");
  const context = yield* ProjectContext;
  const input: ContextInput = { mode: "add", catalog: { kind: "registry" } };
  const prepared = yield* context.prepare(input);
  yield* expectResult(
    prepared.currentSkills.map((skill) => skill.name),
    ["alpha"],
    "public context choices",
  );
  yield* expectResult(
    (yield* prepared.preview(["alpha"])).changes.added,
    ["alpha"],
    "public context preview",
  );
  yield* expectResult(
    (yield* prepared.apply(["alpha"])).changes.added,
    ["alpha"],
    "public context application",
  );
  yield* expectResult((yield* context.status({})).hasContext, true, "public context status");
  yield* skills.remove({ names: ["alpha"] });
  yield* registry.unregister(["alpha"]);
  yield* expectResult(yield* registry.catalog, [], "public unregister");
  const repos = yield* Repos;
  yield* expectResult(yield* repos.init, { created: true }, "public repository initialization");
  yield* expectResult(yield* repos.list, [], "public repository listing");
  const privateExport = yield* Effect.try({
    try: () => import.meta.resolve("@urban/dotai-core/internal/registry/RegistryStore"),
    catch: () => ConsumerVerificationFailed.make({ reason: "private package export rejected" }),
  }).pipe(Effect.flip);
  yield* expectResult(
    privateExport._tag,
    "ConsumerVerificationFailed",
    "private exports must be inaccessible",
  );
  yield* Effect.log("public core consumer passed");
});

const runtime = ManagedRuntime.make(services);
try {
  await runtime.runPromise(Effect.scoped(program));
} finally {
  await runtime.dispose();
}
