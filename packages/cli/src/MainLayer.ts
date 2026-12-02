import { Effect, Layer } from "effect";
import { makeCoreLayer } from "@urban/dotai-core/CoreLayer";
import { OperationProgress } from "@urban/dotai-core/CoreConfig";
import { WorkIndicator } from "./runtime/WorkIndicator";
import { runtimeConfigLayer } from "./runtime/RuntimeDirectories";
import { ProjectContextSelection } from "./prompts/ProjectContextSelection";
import { SkillSelection } from "./prompts/SkillSelection";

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
        aroundRepositoryUpdate: (effect, repository) =>
          progress.applyIndicator(effect, `Updating ${repository}...`),
      });
    }),
  ).pipe(Layer.provide(indicator));

export const MainLayer = makeCoreLayer({
  progressLayer: makeProgressLayer(WorkIndicator.layer),
}).pipe(Layer.provide(runtimeConfigLayer));
