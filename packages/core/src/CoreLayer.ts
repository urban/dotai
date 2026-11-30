import { Context, Effect, Layer } from "effect";
import { CoreConfig, OperationProgress } from "./CoreConfig";
import { Registry } from "./Registry";
import { registryLayer } from "./internal/registry/RegistryService";
import { skillsLayer } from "./internal/skills/SkillsService";
import { projectContextLayer } from "./internal/project-context/ProjectContextService";
import { Skills } from "./Skills";
import { ProjectContext } from "./ProjectContext";
import { Repos } from "./Repos";
import { makeMainLayer } from "./internal/InternalLayer";
type ChildProcessSpawner =
  import("effect/unstable/process/ChildProcessSpawner").ChildProcessSpawner;
type Crypto = import("effect/Crypto").Crypto;
type FileSystem = import("effect/FileSystem").FileSystem;
type Path = import("effect/Path").Path;
export type CoreServices = Registry | Skills | ProjectContext | Repos;
export type CorePlatform = ChildProcessSpawner | Crypto | FileSystem | Path;
/** Platform capabilities and configuration belong to the caller; this Layer starts no runtime. */
export const makeCoreLayer = <R = never>(options?: {
  readonly progressLayer?: Layer.Layer<OperationProgress, never, R>;
}): Layer.Layer<CoreServices, never, CoreConfig | CorePlatform | R> =>
  Layer.unwrap(
    Effect.map(CoreConfig, (config) => {
      const implementation = makeMainLayer(Layer.succeed(CoreConfig, config), {
        workIndicatorLayer: options?.progressLayer ?? OperationProgress.layerNoop,
      });
      return implementation.pipe(
        Layer.flatMap((context) =>
          Layer.mergeAll(
            registryLayer,
            skillsLayer,
            projectContextLayer,
            Layer.succeedContext(context.pipe(Context.pick(Repos))),
          ).pipe(Layer.provide(Layer.succeedContext(context))),
        ),
      );
    }),
  );
export const CoreLayer = makeCoreLayer();
