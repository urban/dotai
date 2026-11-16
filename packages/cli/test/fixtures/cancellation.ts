import { Cause, Effect, Layer, ManagedRuntime, Queue, Schema, Stdio, Terminal } from "effect";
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

const appLayer = Layer.mergeAll(
  MainLayer,
  ProjectContextSelection.layer,
  Layer.succeed(InteractiveInput, true),
).pipe(Layer.provideMerge(terminal));

const cancellation = Stdio.Stdio.use(({ args }) =>
  Effect.gen(function* () {
    const values = yield* args;
    const source = yield* Schema.decodeUnknownEffect(Schema.String)(values[0]);
    yield* runDotaiCli(["registry", "register", source]);
  }),
).pipe(Effect.scoped);

type PlatformServices =
  | Layer.Services<typeof appLayer>
  | Exclude<Effect.Services<typeof cancellation>, Layer.Success<typeof appLayer>>;

export const makeCancellationProgram = (platform: Layer.Layer<PlatformServices>) => {
  const runtime = ManagedRuntime.make(appLayer.pipe(Layer.provideMerge(platform)));

  return runtime.contextEffect.pipe(
    Effect.flatMap((context) => Effect.provideContext(cancellation, context)),
    Effect.ensuring(runtime.disposeEffect),
  );
};
