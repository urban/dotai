import { Layer } from "effect";

import { DependencyPlanner } from "./DependencyPlanner";
import { LockfileStore } from "./LockfileStore";
import { MutationExecutor } from "./MutationExecutor";
import { Repos } from "./Repos";
import { RuntimeDirectories } from "./RuntimeDirectories";
import { SkillCatalog } from "./SkillCatalog";
import { SkillWorkflows } from "./SkillWorkflows";
import { SourceWorkspace } from "./SourceWorkspace";
import { TargetPaths } from "./TargetPaths";

export type MainLayerServices =
  | DependencyPlanner
  | LockfileStore
  | MutationExecutor
  | Repos
  | SkillCatalog
  | SkillWorkflows
  | SourceWorkspace
  | TargetPaths;

export interface MainLayerOptions {
  readonly lockfileStoreLayer?: Layer.Layer<LockfileStore, never>;
  readonly mutationExecutorLayer?: Layer.Layer<MutationExecutor, never>;
}

const makeServiceLayer = (
  runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
  options?: MainLayerOptions,
) => {
  const baseLayer = Layer.mergeAll(
    TargetPaths.layer.pipe(Layer.provide(runtimeDirectoriesLayer)),
    SourceWorkspace.layer.pipe(Layer.provide(runtimeDirectoriesLayer)),
    SkillCatalog.layer,
    options?.mutationExecutorLayer ?? MutationExecutor.layer,
    options?.lockfileStoreLayer ?? LockfileStore.layer,
    Repos.layer.pipe(Layer.provide(runtimeDirectoriesLayer)),
  );

  return Layer.mergeAll(baseLayer, DependencyPlanner.layer.pipe(Layer.provide(baseLayer)));
};

export const makeMainLayer = (
  runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
  options?: MainLayerOptions,
) => {
  const serviceLayer = makeServiceLayer(runtimeDirectoriesLayer, options);

  return Layer.mergeAll(serviceLayer, SkillWorkflows.layer.pipe(Layer.provide(serviceLayer)));
};

const mainLayer = makeMainLayer(RuntimeDirectories.layer);

export const MainLayer: Layer.Layer<
  MainLayerServices,
  never,
  Layer.Services<typeof mainLayer>
> = mainLayer;
