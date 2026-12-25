import { Layer } from "effect";
import { OperationProgress } from "../src/CoreConfig.js";
import { RepoLinkRegistry } from "../src/internal/repos/RepoLinkRegistry.js";
import { SourceWorkspace } from "../src/internal/source/SourceWorkspace.js";
import {
  registryImplementationLayer,
  skillsImplementationLayer,
  projectContextImplementationLayer,
  reposImplementationLayer,
  mechanismLayer,
  sourceLayer,
  activationTargetLayer,
} from "../src/internal/FeatureLayers.js";
type CoreConfig = import("../src/CoreConfig.js").CoreConfig;

// Package-owned tests can inspect internal services while reusing production assembly.
const internalServices = Layer.mergeAll(
  registryImplementationLayer,
  skillsImplementationLayer,
  projectContextImplementationLayer,
  reposImplementationLayer,
  RepoLinkRegistry.layer,
  SourceWorkspace.layer,
  mechanismLayer,
  sourceLayer,
  activationTargetLayer,
).pipe(Layer.provideMerge(OperationProgress.layerNoop));

export const makeMainLayer = (config: Layer.Layer<CoreConfig>) =>
  internalServices.pipe(Layer.provideMerge(config));
