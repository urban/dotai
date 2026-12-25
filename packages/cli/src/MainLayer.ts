import { Config, Effect, Layer } from "effect";
import { makeCoreLayer } from "@urban/dotai-core/CoreLayer";
import { OperationProgress } from "@urban/dotai-core/CoreConfig";
import { repositoryUpdateDisplay } from "./output/RepositoryUpdateOutput.js";
import { renderProgress } from "./output/ProgressOutput.js";
import { WorkIndicator } from "./runtime/WorkIndicator.js";
import { runtimeConfigLayer } from "./runtime/RuntimeDirectories.js";
import { ProjectContextSelection } from "./prompts/ProjectContextSelection.js";
import { SkillSelection } from "./prompts/SkillSelection.js";

export const SelectionLayer = ProjectContextSelection.layer.pipe(
  Layer.provideMerge(SkillSelection.layer),
);

/** Render activity labels only in the terminal adapter. */
export const makeProgressLayer = <R = never>(indicator: Layer.Layer<WorkIndicator, never, R>) =>
  Layer.effect(
    OperationProgress,
    Effect.gen(function* () {
      const progress = yield* WorkIndicator;
      return OperationProgress.of({
        aroundRepositoryUpdate: (effect) => effect,
        repositoryTransfer: (name, action) =>
          progress
            .open((frame) =>
              renderProgress({
                frame,
                rows: [
                  { name, status: "Active", label: action === "Clone" ? "cloning" : "updating" },
                ],
              }),
            )
            .pipe(Effect.asVoid),
        repositoryUpdates: Effect.fnUntraced(function* (names) {
          const display = repositoryUpdateDisplay(names);
          const { repaint } = yield* progress.open(display.render);
          return (row) => Effect.sync(() => display.update(row)).pipe(Effect.andThen(repaint));
        }),
      });
    }),
  ).pipe(Layer.provide(indicator));

export const MainLayer = Layer.unwrap(
  Config.String("TERM").pipe(
    Effect.orElseSucceed(() => ""),
    Effect.map((term) =>
      process.stdout.isTTY === true && term !== "dumb"
        ? Layer.merge(
            makeCoreLayer({ progressLayer: makeProgressLayer(WorkIndicator.layer) }),
            WorkIndicator.layer,
          )
        : makeCoreLayer(),
    ),
  ),
).pipe(Layer.provide(runtimeConfigLayer));
