import { Terminal, Context, Duration, Effect, Layer, Semaphore } from "effect";
import { CliOutput } from "effect/cli";

type Scope = import("effect/Scope").Scope;

const FIRST_SPINNER_FRAME = "⠋";
export const SPINNER_FRAMES: ReadonlyArray<string> = [
  FIRST_SPINNER_FRAME,
  "⠙",
  "⠹",
  "⠸",
  "⠼",
  "⠴",
  "⠦",
  "⠧",
  "⠇",
  "⠏",
];

const SPINNER_INTERVAL = Duration.millis(80);
const erase = (height: number) =>
  height > 1 ? `\r\u001B[${height - 1}A\u001B[J` : "\r\u001B[2K\r";

type Render = (frame: string) => string;

export class WorkIndicator extends Context.Service<
  WorkIndicator,
  {
    /** Start a scoped display and return an immediate repaint for state changes. */
    readonly open: (
      render: Render,
    ) => Effect.Effect<{ readonly repaint: Effect.Effect<void> }, never, Scope>;
    readonly applyIndicator: <A, E, R>(
      effect: Effect.Effect<A, E, R>,
      label?: string,
    ) => Effect.Effect<A, E, R>;
  }
>()("@urban/dotai/runtime/WorkIndicator") {
  static readonly layer = Layer.effect(
    WorkIndicator,
    Effect.gen(function* () {
      const terminal = yield* Terminal.Terminal;
      const display = (text: string) => terminal.display(text).pipe(Effect.ignore);

      const open = Effect.fnUntraced(function* (render: Render) {
        if ((yield* terminal.columns) < 2 || (yield* terminal.rows) < 1) {
          return { repaint: Effect.void };
        }
        const lock = yield* Semaphore.make(1);
        let index = 0;
        let height = 0;
        let previous = "";
        const repaint = lock.withPermit(
          Effect.gen(function* () {
            const columns = yield* terminal.columns;
            const rows = yield* terminal.rows;
            const frame = SPINNER_FRAMES[index] ?? FIRST_SPINNER_FRAME;
            const text = render(frame);
            if (text.length === 0) {
              return;
            }
            const lines = text.split("\n");
            const fits =
              rows >= lines.length && lines.every((line) => CliOutput.displayWidth(line) < columns);
            const compact = frame + " " + (lines.at(-1) ?? "");
            const next = fits ? text : CliOutput.displayWidth(compact) < columns ? compact : frame;
            if (next === previous) {
              return;
            }
            const prefix = height === 0 ? "\r" : erase(Math.min(height, rows));
            height = fits ? lines.length : 1;
            previous = next;
            yield* display(prefix + next);
          }),
        );

        yield* Effect.addFinalizer(() => (height === 0 ? Effect.void : display(erase(height))));
        yield* repaint;
        yield* Effect.forkScoped(
          Effect.gen(function* () {
            for (;;) {
              yield* Effect.sleep(SPINNER_INTERVAL);
              index = (index + 1) % SPINNER_FRAMES.length;
              yield* repaint;
            }
          }),
        );
        return { repaint };
      });

      return WorkIndicator.of({
        open,
        applyIndicator: (effect, label = "Working...") =>
          open((frame) => frame + " " + label).pipe(Effect.andThen(effect), Effect.scoped),
      });
    }),
  );

  static readonly layerNoop = Layer.succeed(
    WorkIndicator,
    WorkIndicator.of({
      open: () => Effect.succeed({ repaint: Effect.void }),
      applyIndicator: (effect) => effect,
    }),
  );
}
