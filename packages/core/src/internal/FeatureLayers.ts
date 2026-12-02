import { Layer } from "effect";

import { ProjectContextSync } from "./project-context/ProjectContextSync";
import { ProjectContextStatus } from "./project-context/ProjectContextStatus";
import { RepoLinkRegistry } from "./repos/RepoLinkRegistry";
import { reposLayer } from "./repos/Repos";
import { SourceWorkspace } from "./source/SourceWorkspace";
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

// Reuse these layer values so a host's composition shares dependency identities.
export const mechanismLayer = Layer.mergeAll(
  SafeWrites.layer.pipe(Layer.provide(PathEvidence.layer)),
  PathEvidence.layer,
  Toolbox.layer.pipe(Layer.provide(PathEvidence.layer)),
);
const storeLayer = RegistryStore.layer.pipe(Layer.provide(mechanismLayer));
export const sourceLayer = RegistrySource.layer.pipe(
  Layer.provide(Layer.mergeAll(mechanismLayer, SourceWorkspace.layer)),
);
const registryEngineLayer = Registry.layer.pipe(
  Layer.provide(Layer.mergeAll(mechanismLayer, storeLayer, sourceLayer)),
);
const ownershipLayer = TargetOwnership.layer.pipe(Layer.provide(mechanismLayer));
export const activationTargetLayer = ActivationTarget.layer.pipe(
  Layer.provide(Layer.mergeAll(mechanismLayer, registryEngineLayer, storeLayer, ownershipLayer)),
);
const activationDependencies = Layer.mergeAll(
  mechanismLayer,
  registryEngineLayer,
  ownershipLayer,
  storeLayer,
  activationTargetLayer,
);

export const registryImplementationLayer = Layer.mergeAll(
  registryEngineLayer,
  RegistryMaintenance.layer.pipe(
    Layer.provide(
      Layer.mergeAll(mechanismLayer, storeLayer, sourceLayer, registryEngineLayer, ownershipLayer),
    ),
  ),
);
export const skillsImplementationLayer = Layer.mergeAll(
  SkillActivations.layer.pipe(Layer.provide(activationDependencies)),
  SkillActivationMaintenance.layer.pipe(Layer.provide(activationDependencies)),
  ownershipLayer,
  storeLayer,
);
const contextDependencies = Layer.mergeAll(
  mechanismLayer,
  registryEngineLayer,
  SourceWorkspace.layer,
);
export const projectContextImplementationLayer = Layer.mergeAll(
  ProjectContextSync.layer,
  ProjectContextStatus.layer,
).pipe(Layer.provide(contextDependencies));
export const reposImplementationLayer = reposLayer.pipe(Layer.provide(RepoLinkRegistry.layer));
