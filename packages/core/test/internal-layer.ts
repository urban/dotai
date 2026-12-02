import { Layer } from "effect";
import { OperationProgress } from "../src/CoreConfig";
import { RepoLinkRegistry } from "../src/internal/repos/RepoLinkRegistry";
import { SourceWorkspace } from "../src/internal/source/SourceWorkspace";
import {
  registryImplementationLayer,
  skillsImplementationLayer,
  projectContextImplementationLayer,
  reposImplementationLayer,
  mechanismLayer,
  sourceLayer,
  activationTargetLayer,
} from "../src/internal/FeatureLayers";
type CoreConfig = import("../src/CoreConfig").CoreConfig;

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
