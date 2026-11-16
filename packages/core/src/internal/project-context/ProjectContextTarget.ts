type PathService = import("effect/Path").Path;

export interface ProjectContextTarget {
  readonly rootPath: string;
  readonly registryPath: string;
  readonly routingPath: string;
  readonly skillsPath: string;
}

export const resolveProjectContextTarget = (options: {
  readonly invocationWorkingDirectory: string;
  readonly path: PathService;
  readonly requestedTarget?: string;
}): ProjectContextTarget => {
  const rootPath = options.path.resolve(
    options.invocationWorkingDirectory,
    options.requestedTarget ?? ".",
  );
  const contextPath = options.path.join(rootPath, ".agents", "context");

  return {
    registryPath: options.path.join(contextPath, "project-skills.json"),
    rootPath,
    routingPath: options.path.join(rootPath, "AGENTS.md"),
    skillsPath: options.path.join(contextPath, "project-skills"),
  };
};
