import { Layer } from "effect";

import { DependencyPlanner } from "./DependencyPlanner";
import { LockfileStore } from "./LockfileStore";
import { MutationExecutor } from "./MutationExecutor";
import { RepoLinkRegistry } from "./RepoLinkRegistry";
import { Repos } from "./Repos";
import { RuntimeDirectories } from "./RuntimeDirectories";
import { SkillCatalog } from "./SkillCatalog";
import { SkillWorkflows } from "./SkillWorkflows";
import { SourceWorkspace } from "./SourceWorkspace";
import { TargetPaths } from "./TargetPaths";
import { WorkIndicator } from "./WorkIndicator";

export type MainLayerServices =
  | DependencyPlanner
  | LockfileStore
  | MutationExecutor
  | RepoLinkRegistry
  | Repos
  | SkillCatalog
  | SkillWorkflows
  | SourceWorkspace
  | TargetPaths
  | WorkIndicator;

export interface MainLayerOptions<WorkIndicatorRequirements = never> {
  readonly lockfileStoreLayer?: Layer.Layer<LockfileStore, never>;
  readonly mutationExecutorLayer?: Layer.Layer<MutationExecutor, never>;
  readonly workIndicatorLayer?: Layer.Layer<WorkIndicator, never, WorkIndicatorRequirements>;
}

const makeServiceLayer = <WorkIndicatorRequirements = never>(
  runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
  options?: MainLayerOptions<WorkIndicatorRequirements>,
) => {
  const workIndicatorLayer = options?.workIndicatorLayer ?? WorkIndicator.layerNoop;
  const repoLinkRegistryLayer = RepoLinkRegistry.layer.pipe(Layer.provide(runtimeDirectoriesLayer));
  const reposDependencyLayer = Layer.mergeAll(
    runtimeDirectoriesLayer,
    repoLinkRegistryLayer,
    workIndicatorLayer,
  );
  const baseLayer = Layer.mergeAll(
    TargetPaths.layer.pipe(Layer.provide(runtimeDirectoriesLayer)),
    SourceWorkspace.layer.pipe(Layer.provide(runtimeDirectoriesLayer)),
    SkillCatalog.layer,
    options?.mutationExecutorLayer ?? MutationExecutor.layer,
    options?.lockfileStoreLayer ?? LockfileStore.layer,
    repoLinkRegistryLayer,
    workIndicatorLayer,
    Repos.layer.pipe(Layer.provide(reposDependencyLayer)),
  );

  return Layer.mergeAll(baseLayer, DependencyPlanner.layer.pipe(Layer.provide(baseLayer)));
};

export const makeMainLayer = <WorkIndicatorRequirements = never>(
  runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
  options?: MainLayerOptions<WorkIndicatorRequirements>,
) => {
  const serviceLayer = makeServiceLayer(runtimeDirectoriesLayer, options);

  return Layer.mergeAll(serviceLayer, SkillWorkflows.layer.pipe(Layer.provide(serviceLayer)));
};

const mainLayer = makeMainLayer(RuntimeDirectories.layer, {
  workIndicatorLayer: WorkIndicator.layer,
});

export const MainLayer: Layer.Layer<
  MainLayerServices,
  never,
  Layer.Services<typeof mainLayer>
> = mainLayer;
