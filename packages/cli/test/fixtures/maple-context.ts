/** Exercise the built command with deterministic selection in a process without a TTY. */
import { NodeCrypto, NodeRuntime, NodeServices } from "@effect/platform-node";
import { Config, Effect, FileSystem, Layer, Stdio } from "effect";
import { MainLayer } from "../../dist/MainLayer.js";
import { runDotaiCli } from "../../dist/commands/root.js";
import { localTracing } from "../../dist/runtime/LocalTracing.js";
import { ProjectContextSelection } from "../../dist/prompts/ProjectContextSelection.js";
import { InteractiveInput } from "../../dist/prompts/PromptEnvironment.js";
import { SkillSelection } from "../../dist/prompts/SkillSelection.js";

const selection = Layer.effect(
  ProjectContextSelection,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const stale = yield* Config.Boolean("DOTAI_TEST_STALE_PREVIEW");
    return ProjectContextSelection.of({
      chooseDesiredSkills: (prepared) =>
        Effect.succeed(prepared.currentSkills.map((skill) => skill.name)),
      confirmSynchronization: () =>
        stale
          ? fs
              .writeFileString("AGENTS.md", "PrivateEdit\n", { flag: "a" })
              .pipe(Effect.orDie, Effect.as(true))
          : Effect.succeed(true),
    });
  }),
);

const app = Layer.mergeAll(
  MainLayer,
  localTracing,
  SkillSelection.layer,
  Layer.succeed(InteractiveInput, true),
  selection,
).pipe(
  Layer.provideMerge(
    Layer.mergeAll(NodeServices.layer, NodeCrypto.layerDigest, NodeCrypto.layerSecureRandom),
  ),
);

NodeRuntime.runMain(
  Stdio.Stdio.use(({ args }) => Effect.flatMap(args, runDotaiCli)).pipe(
    Effect.scoped,
    Effect.provide(app),
  ),
);
