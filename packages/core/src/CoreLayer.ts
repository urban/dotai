import { Layer } from "effect";
import { CoreConfig, OperationProgress } from "./CoreConfig";
import { registryLayer } from "./internal/registry/RegistryService";
import { skillsLayer } from "./internal/skills/SkillsService";
import { projectContextLayer } from "./internal/project-context/ProjectContextService";
import {
  registryImplementationLayer,
  skillsImplementationLayer,
  projectContextImplementationLayer,
  reposImplementationLayer,
} from "./internal/FeatureLayers";
type Registry = import("./Registry").Registry;
type Skills = import("./Skills").Skills;
type ProjectContext = import("./ProjectContext").ProjectContext;
type Repos = import("./Repos").Repos;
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
