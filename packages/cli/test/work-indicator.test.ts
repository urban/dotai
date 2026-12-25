import { Terminal, Effect, Layer, Queue } from "effect";
import { describe, expect, it } from "@effect/vitest";

import { WorkIndicator } from "../src/runtime/WorkIndicator.js";

type Done = import("effect/Cause").Done;

const makeTestTerminal = (writes: Array<string>): Terminal.Terminal =>
  Terminal.make({
    columns: Effect.succeed(80),
    size: Effect.acquireRelease(
      Queue.sliding<Terminal.Size, Done>(1).pipe(
        Effect.tap((queue) => Queue.offer(queue, { columns: 80, rows: 24 })),
      ),
      Queue.end,
    ),
    display: (text) =>
      Effect.sync(() => {
        writes.push(text);
      }),
    readInput: Effect.never,
    readLine: Effect.never,
    rows: Effect.succeed(24),
  });

const runWithWrites = <A, E>(
  writes: Array<string>,
  effect: Effect.Effect<A, E, WorkIndicator>,
): Effect.Effect<A, E> => {
  const layer = WorkIndicator.layer.pipe(
    Layer.provide(Layer.succeed(Terminal.Terminal, makeTestTerminal(writes))),
  );

  return Effect.scoped(
    layer.pipe(
      Layer.build,
      Effect.flatMap((context) => Effect.provideContext(effect, context)),
    ),
  );
};

describe("WorkIndicator", () => {
  it.effect("uses one line for progress when a batch is taller than the terminal", () =>
    Effect.gen(function* () {
      const writes: Array<string> = [];
      yield* runWithWrites(
        writes,
        Effect.scoped(
          Effect.gen(function* () {
            const indicator = yield* WorkIndicator;
            yield* indicator.open(() => "○ repo\n".repeat(25) + "\nChecking repos…  0/25");
          }),
        ),
      );
      expect(writes).toEqual(["\r⠋ Checking repos…  0/25", "\r\u001B[2K\r"]);
    }),
  );
  it.effect("shows and clears a spinner with the default label while an effect runs", () =>
    Effect.gen(function* () {
      const writes: Array<string> = [];
      const result = yield* runWithWrites(
        writes,
        Effect.gen(function* () {
          const workIndicator = yield* WorkIndicator;

          return yield* workIndicator.applyIndicator(Effect.succeed("done"));
        }),
      );

      expect(result).toBe("done");
      expect(writes).toEqual(["\r⠋ Working...", "\r\u001B[2K\r"]);
    }),
  );

  it.effect("shows and clears a spinner with a custom label while an effect runs", () =>
    Effect.gen(function* () {
      const writes: Array<string> = [];
      const result = yield* runWithWrites(
        writes,
        Effect.gen(function* () {
          const workIndicator = yield* WorkIndicator;

          return yield* workIndicator.applyIndicator(Effect.succeed("done"), "Thinking...");
        }),
      );

      expect(result).toBe("done");
      expect(writes).toEqual(["\r⠋ Thinking...", "\r\u001B[2K\r"]);
    }),
  );

  it.effect("clears the spinner when the wrapped effect fails", () =>
    Effect.gen(function* () {
      const writes: Array<string> = [];
      const result = yield* runWithWrites(
        writes,
        Effect.gen(function* () {
          const workIndicator = yield* WorkIndicator;

          return yield* workIndicator.applyIndicator(Effect.fail("boom"), "Failing...").pipe(
            Effect.match({
              onFailure: (error) => `failed: ${error}`,
              onSuccess: () => "unexpected success",
            }),
          );
        }),
      );

      expect(result).toBe("failed: boom");
      expect(writes).toEqual(["\r⠋ Failing...", "\r\u001B[2K\r"]);
    }),
  );
});
