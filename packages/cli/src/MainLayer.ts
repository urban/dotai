import { Layer } from "effect";
import { dual } from "effect/Function";

import { DependencyPlanner } from "./skills/DependencyPlanner";
import { LockfileStore } from "./skills/LockfileStore";
import { MutationExecutor } from "./skills/MutationExecutor";
import { ProjectContextSync } from "./project-context/ProjectContextSync";
import { ProjectContextStatus } from "./project-context/ProjectContextStatus";
import { RepoLinkRegistry } from "./repos/RepoLinkRegistry";
import { Repos } from "./repos/Repos";
import { RuntimeDirectories } from "./runtime/RuntimeDirectories";
import { SkillCatalog } from "./skills/SkillCatalog";
import { SkillWorkflows } from "./skills/SkillWorkflows";
import { SourceWorkspace } from "./source/SourceWorkspace";
import { TargetPaths } from "./skills/TargetPaths";
import { WorkIndicator } from "./runtime/WorkIndicator";
import { PathEvidence } from "./filesystem/PathEvidence";
import { SafeWrites } from "./filesystem/SafeWrites";
import { Toolbox } from "./toolbox/Toolbox";
import { RegistryStore } from "./registry/RegistryStore";
import { RegistrySource } from "./registry/RegistrySource";
import { Registry } from "./registry/Registry";
import { RegistryMaintenance } from "./registry/RegistryMaintenance";
import { TargetOwnership } from "./activation-ownership/TargetOwnership";
import { ActivationTarget } from "./skills/ActivationTarget";
import { SkillActivations } from "./skills/SkillActivations";
import { SkillActivationMaintenance } from "./skills/SkillActivationMaintenance";

export type MainLayerServices =
  | DependencyPlanner
  | LockfileStore
  | MutationExecutor
  | ProjectContextSync
  | ProjectContextStatus
  | RepoLinkRegistry
  | Repos
  | RuntimeDirectories
  | SkillCatalog
  | SkillWorkflows
  | SourceWorkspace
  | TargetPaths
  | WorkIndicator
  | PathEvidence
  | SafeWrites
  | Toolbox
  | RegistryStore
  | RegistrySource
  | Registry
  | RegistryMaintenance
  | TargetOwnership
  | ActivationTarget
  | SkillActivations
  | SkillActivationMaintenance;

export type MainLayerOptions<WorkIndicatorRequirements = never> = {
  readonly lockfileStoreLayer?: Layer.Layer<LockfileStore, never>;
  readonly mutationExecutorLayer?: Layer.Layer<MutationExecutor, never>;
  readonly projectContextSyncLayer?: Layer.Layer<ProjectContextSync, never>;
  readonly projectContextStatusLayer?: Layer.Layer<ProjectContextStatus, never>;
  readonly workIndicatorLayer?: Layer.Layer<WorkIndicator, never, WorkIndicatorRequirements>;
};

type ChildProcessSpawner =
  import("effect/unstable/process/ChildProcessSpawner").ChildProcessSpawner;
type Crypto = import("effect/Crypto").Crypto;
type FileSystem = import("effect/FileSystem").FileSystem;
type Path = import("effect/Path").Path;
type MainLayerResult<WorkIndicatorRequirements> = Layer.Layer<
  MainLayerServices,
  never,
  WorkIndicatorRequirements | ChildProcessSpawner | Crypto | FileSystem | Path
>;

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
  const evidenceLayer = PathEvidence.layer;
  const mechanismLayer = Layer.mergeAll(
    SafeWrites.layer.pipe(Layer.provide(evidenceLayer)),
    evidenceLayer,
    Toolbox.layer.pipe(Layer.provide(evidenceLayer)),
  );
  const storeLayer = RegistryStore.layer.pipe(
    Layer.provide(Layer.mergeAll(mechanismLayer, runtimeDirectoriesLayer)),
  );
  const sourceLayer = RegistrySource.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        mechanismLayer,
        SourceWorkspace.layer.pipe(Layer.provide(runtimeDirectoriesLayer)),
      ),
    ),
  );
  const registryLayer = Registry.layer.pipe(
    Layer.provide(Layer.mergeAll(mechanismLayer, storeLayer, sourceLayer)),
  );
  const ownershipLayer = TargetOwnership.layer.pipe(Layer.provide(mechanismLayer));
  const maintenanceLayer = RegistryMaintenance.layer.pipe(
    Layer.provide(
      Layer.mergeAll(mechanismLayer, storeLayer, sourceLayer, registryLayer, ownershipLayer),
    ),
  );
  const activationTargetLayer = ActivationTarget.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        mechanismLayer,
        registryLayer,
        storeLayer,
        ownershipLayer,
        runtimeDirectoriesLayer,
      ),
    ),
  );
  const activationLayer = SkillActivations.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        mechanismLayer,
        registryLayer,
        ownershipLayer,
        storeLayer,
        activationTargetLayer,
      ),
    ),
  );
  const activationMaintenanceLayer = SkillActivationMaintenance.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        mechanismLayer,
        registryLayer,
        ownershipLayer,
        storeLayer,
        activationTargetLayer,
      ),
    ),
  );
  const coreLayer = Layer.mergeAll(
    activationMaintenanceLayer,
    activationTargetLayer,
    activationLayer,
    mechanismLayer,
    storeLayer,
    sourceLayer,
    registryLayer,
    ownershipLayer,
    maintenanceLayer,
    runtimeDirectoriesLayer,
    TargetPaths.layer.pipe(Layer.provide(runtimeDirectoriesLayer)),
    SourceWorkspace.layer.pipe(Layer.provide(runtimeDirectoriesLayer)),
    SkillCatalog.layer,
    options?.mutationExecutorLayer ?? MutationExecutor.layer,
    options?.lockfileStoreLayer ?? LockfileStore.layer,
    repoLinkRegistryLayer,
    workIndicatorLayer,
    Repos.layer.pipe(Layer.provide(reposDependencyLayer)),
  );
  const baseLayer = Layer.mergeAll(
    coreLayer,
    options?.projectContextSyncLayer ?? ProjectContextSync.layer.pipe(Layer.provide(coreLayer)),
    options?.projectContextStatusLayer ?? ProjectContextStatus.layer.pipe(Layer.provide(coreLayer)),
  );

  return Layer.mergeAll(baseLayer, DependencyPlanner.layer.pipe(Layer.provide(baseLayer)));
};

const makeMainLayerImpl = <WorkIndicatorRequirements = never>(
  runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
  options?: MainLayerOptions<WorkIndicatorRequirements>,
): MainLayerResult<WorkIndicatorRequirements> => {
  const serviceLayer = makeServiceLayer(runtimeDirectoriesLayer, options);

  return Layer.mergeAll(serviceLayer, SkillWorkflows.layer.pipe(Layer.provide(serviceLayer)));
};

export const makeMainLayer: {
  <WorkIndicatorRequirements = never>(
    options?: MainLayerOptions<WorkIndicatorRequirements>,
  ): (
    runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
  ) => MainLayerResult<WorkIndicatorRequirements>;
  <WorkIndicatorRequirements = never>(
    runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
    options?: MainLayerOptions<WorkIndicatorRequirements>,
  ): MainLayerResult<WorkIndicatorRequirements>;
} = dual((args) => Layer.isLayer(args[0]), makeMainLayerImpl);

const mainLayer = makeMainLayer(RuntimeDirectories.layer, {
  workIndicatorLayer: WorkIndicator.layer,
});

export const MainLayer: Layer.Layer<
  MainLayerServices,
  never,
  Layer.Services<typeof mainLayer>
> = mainLayer;
