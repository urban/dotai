import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Cause, Effect, Layer, ManagedRuntime, Queue, Terminal } from "effect";
import { MainLayer } from "../../src/MainLayer";
import { runDotaiCli } from "../../src/cli/commands/root";
import { ProjectContextSelection } from "../../src/project-context/ProjectContextSelection";
import { InteractiveInput } from "../../src/cli/PromptEnvironment";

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
const source = process.argv[2];
if (source === undefined) throw new Error("A test source is required.");
const runtime = ManagedRuntime.make(
  Layer.mergeAll(
    MainLayer,
    ProjectContextSelection.layer,
    Layer.succeed(InteractiveInput, true),
  ).pipe(Layer.provideMerge(terminal), Layer.provideMerge(BunServices.layer)),
);
BunRuntime.runMain(
  runtime.contextEffect.pipe(
    Effect.flatMap((context) =>
      Effect.provideContext(runDotaiCli(["registry", "register", source]), context),
    ),
    Effect.ensuring(runtime.disposeEffect),
  ),
);
