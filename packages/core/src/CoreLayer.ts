import { Layer } from "effect";
import { OperationProgress } from "./CoreConfig.js";
import { registryLayer } from "./internal/registry/RegistryService.js";
import { skillsLayer } from "./internal/skills/SkillsService.js";
import { projectContextLayer } from "./internal/project-context/ProjectContextService.js";
import {
  registryImplementationLayer,
  skillsImplementationLayer,
  projectContextImplementationLayer,
  reposImplementationLayer,
} from "./internal/FeatureLayers.js";

type CoreConfig = import("./CoreConfig.js").CoreConfig;
type Registry = import("./Registry.js").Registry;
type Skills = import("./Skills.js").Skills;
type ProjectContext = import("./ProjectContext.js").ProjectContext;
type Repos = import("./Repos.js").Repos;
type ChildProcessSpawner = import("effect/process/ChildProcessSpawner").ChildProcessSpawner;
type Digest = import("effect/crypto/Digest").Digest;
type SecureRandom = import("effect/crypto/SecureRandom").SecureRandom;
type FileSystem = import("effect/FileSystem").FileSystem;
type Path = import("effect/Path").Path;
export type CoreServices = Registry | Skills | ProjectContext | Repos;
export type CorePlatform = ChildProcessSpawner | Digest | SecureRandom | FileSystem | Path;

/** Complete feature implementations; the host supplies configuration and platform. */
export const RegistryLayer: Layer.Layer<Registry, never, CoreConfig | CorePlatform> =
  registryLayer.pipe(Layer.provide(registryImplementationLayer));
export const SkillsLayer: Layer.Layer<Skills, never, CoreConfig | CorePlatform> = skillsLayer.pipe(
  Layer.provide(skillsImplementationLayer),
);
export const ProjectContextLayer: Layer.Layer<ProjectContext, never, CoreConfig | CorePlatform> =
  projectContextLayer.pipe(Layer.provide(projectContextImplementationLayer));
/** Supply OperationProgress explicitly when selecting repository progress decoration. */
export const ReposLayer: Layer.Layer<
  Repos,
  never,
  CoreConfig | OperationProgress | FileSystem | Path | ChildProcessSpawner
> = reposImplementationLayer;

/** Platform capabilities and configuration belong to the caller; this Layer starts no runtime. */
export const makeCoreLayer = <R = never>(options?: {
  readonly progressLayer?: Layer.Layer<OperationProgress, never, R>;
}): Layer.Layer<CoreServices, never, CoreConfig | CorePlatform | R> =>
  Layer.mergeAll(
    RegistryLayer,
    SkillsLayer,
    ProjectContextLayer,
    ReposLayer.pipe(Layer.provide(options?.progressLayer ?? OperationProgress.layerNoop)),
  );
export const CoreLayer = makeCoreLayer();
