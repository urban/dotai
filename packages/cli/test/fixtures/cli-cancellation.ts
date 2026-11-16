import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Cause, Effect, Layer, ManagedRuntime, Queue, Schema, Stdio, Terminal } from "effect";
import { MainLayer } from "../../src/MainLayer";
import { runDotaiCli } from "../../src/commands/root";
import { SkillSelection } from "../../src/prompts/SkillSelection";
import { ProjectContextSelection } from "../../src/prompts/ProjectContextSelection";
import { InteractiveInput } from "../../src/prompts/PromptEnvironment";

const terminal = Layer.effect(
  Terminal.Terminal,
  Effect.gen(function* () {
    const input = yield* Queue.unbounded<Terminal.UserInput, Cause.Done>();
    yield* Queue.end(input);
    return Terminal.make({
      columns: Effect.succeed(80),
      rows: Effect.succeed(24),
      display: () => Effect.void,
      readInput: Effect.succeed(input),
      readLine: Effect.fail(Terminal.QuitError.make()),
    });
  }),
);

const appLayer = Layer.mergeAll(
  MainLayer,
  ProjectContextSelection.layer,
  SkillSelection.layer,
  Layer.succeed(InteractiveInput, true),
).pipe(Layer.provideMerge(terminal));

const cancellation = Stdio.Stdio.use(({ args }) =>
  Effect.gen(function* () {
    const values = yield* args;
    const source = yield* Schema.decodeUnknownEffect(Schema.String)(values[0]);
    yield* runDotaiCli(["registry", "register", source]);
  }),
).pipe(Effect.scoped);

const runtime = ManagedRuntime.make(appLayer.pipe(Layer.provideMerge(BunServices.layer)));

BunRuntime.runMain(
  runtime.contextEffect.pipe(
    Effect.flatMap((context) => Effect.provideContext(cancellation, context)),
    Effect.ensuring(runtime.disposeEffect),
  ),
);
