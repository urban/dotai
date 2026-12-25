import { Effect, Option, Scope } from "effect";
import { BatchProgress } from "@urban/dotai-core/CoreConfig";
import { activityDisplay } from "../output/ActivityOutput.js";
import { WorkIndicator } from "./WorkIndicator.js";

type Activity = import("../output/ActivityOutput.js").Activity;

/** Scope only the display. Prepared sources must survive selection and confirmation. */
export const withActivity =
  (activity: Activity) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.scopedWith((scope) =>
      Effect.gen(function* () {
        const indicator = yield* Effect.serviceOption(WorkIndicator);
        if (Option.isNone(indicator)) {
          return yield* effect;
        }
        const display = activityDisplay(activity);
        const { repaint } = yield* Scope.provide(indicator.value.open(display.render), scope);
        if (typeof activity === "string") {
          return yield* effect;
        }
        return yield* effect.pipe(
          Effect.provideService(BatchProgress, (names) =>
            Effect.gen(function* () {
              display.begin(names);
              yield* repaint;
              return (name, state) =>
                Effect.sync(() => display.update(name, state)).pipe(Effect.andThen(repaint));
            }),
          ),
        );
      }),
    );
