import * as BunChildProcessSpawner from "@effect/platform-bun/BunChildProcessSpawner";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as BunPath from "@effect/platform-bun/BunPath";
import { Effect, FileSystem, Layer, Path } from "effect";
import { dual } from "effect/Function";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { makeMainLayer } from "./internal-layer";
import { CoreConfig as RuntimeDirectories } from "../src/CoreConfig";

export type DotaiFixturePaths = Effect.Success<ReturnType<typeof makeDotaiFixturePaths>>;

export const makeDotaiFixturePaths = (prefix: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const fixtureRoot = yield* fileSystem.makeTempDirectory({ prefix });
    const projectRoot = path.join(fixtureRoot, "project");
    const homeRoot = path.join(fixtureRoot, "home");
    const sourceRoot = path.join(fixtureRoot, "source");
    const localSkillsRoot = path.join(projectRoot, ".agents", "skills");
    const globalSkillsRoot = path.join(homeRoot, ".agents", "skills");

    yield* Effect.forEach(
      [projectRoot, homeRoot, sourceRoot, localSkillsRoot, globalSkillsRoot],
      (directory) => fileSystem.makeDirectory(directory, { recursive: true }),
      { concurrency: "unbounded" },
    );

    return {
      fixtureRoot,
      globalSkillsRoot,
      homeRoot,
      localSkillsRoot,
      lockfilePath: path.join(projectRoot, "dotai-lock.json"),
      projectRoot,
      sourceRoot,
    };
  });

export const bunCoreLayer = BunChildProcessSpawner.layer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      BunCrypto.layerDigest,
      BunCrypto.layerSecureRandom,
      BunFileSystem.layer,
      BunPath.layer,
    ),
  ),
);

type DotaiTestPaths = {
  readonly homeRoot: string;
  readonly projectRoot: string;
};

export const makeDotaiTestLayer = (paths: DotaiTestPaths) =>
  makeMainLayer(
    RuntimeDirectories.layerForPaths({
      platform: process.platform,
      currentWorkingDirectory: paths.projectRoot,
      homeDirectory: paths.homeRoot,
    }),
  ).pipe(Layer.provide(bunCoreLayer));

type SkillFixtureOptions = {
  readonly dependencies?: ReadonlyArray<string>;
  readonly description: string;
  readonly extraFiles?: Readonly<Record<string, string>>;
  readonly internal?: boolean;
  readonly name: string;
};

const writeSkillFixtureImpl = (
  skillsRoot: string,
  directoryName: string,
  options: SkillFixtureOptions,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const skillDirectory = path.join(skillsRoot, directoryName);
    const metadataLines = [
      "metadata:",
      ...(options.internal === true ? ["  internal: true"] : []),
      ...(options.dependencies === undefined || options.dependencies.length === 0
        ? []
        : ["  dependencies:", ...options.dependencies.map((dependency) => `    - ${dependency}`)]),
    ];

    yield* fileSystem.makeDirectory(skillDirectory, { recursive: true });
    yield* fileSystem.writeFileString(
      path.join(skillDirectory, "SKILL.md"),
      [
        "---",
        `name: ${options.name}`,
        `description: ${options.description}`,
        ...metadataLines,
        "---",
        "",
        `# ${options.name}`,
        "",
        options.description,
        "",
      ].join("\n"),
    );

    yield* Effect.forEach(
      Object.entries(options.extraFiles ?? {}),
      ([filename, contents]) =>
        fileSystem.writeFileString(path.join(skillDirectory, filename), contents),
      { concurrency: "unbounded" },
    );
  });

export const writeSkillFixture: {
  (
    directoryName: string,
    options: SkillFixtureOptions,
  ): (skillsRoot: string) => ReturnType<typeof writeSkillFixtureImpl>;
  (
    skillsRoot: string,
    directoryName: string,
    options: SkillFixtureOptions,
  ): ReturnType<typeof writeSkillFixtureImpl>;
} = dual(3, writeSkillFixtureImpl);

type RunCommandOptions = {
  readonly arguments: ReadonlyArray<string>;
  readonly cwd?: string;
  readonly executable: string;
};

export const runCommand = (options: RunCommandOptions) =>
  Effect.gen(function* () {
    const childProcessSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const exitCode = yield* childProcessSpawner.exitCode(
      ChildProcess.make(options.executable, options.arguments, {
        cwd: options.cwd,
        stderr: "ignore",
        stdout: "ignore",
      }),
    );

    yield* Effect.filterOrFail(
      Effect.succeed(exitCode),
      (code) => code === 0,
      (code) => `Command ${options.executable} exited with code ${code}`,
    );
  });

const runGit = (arguments_: ReadonlyArray<string>, cwd?: string) =>
  runCommand({
    arguments: arguments_,
    ...(cwd === undefined ? {} : { cwd }),
    executable: "git",
  });

export const initializeGitRepository = (repositoryRoot: string) =>
  Effect.gen(function* () {
    yield* runGit(["init", "--initial-branch=main"], repositoryRoot);
    yield* runGit(["config", "user.name", "DOTAI Test"], repositoryRoot);
    yield* runGit(["config", "user.email", "dotai@example.com"], repositoryRoot);
    yield* runGit(["add", "."], repositoryRoot);
    yield* runGit(["commit", "-m", "fixture"], repositoryRoot);
  });

type CreateBareGitSkillSourceOptions<E, R> = {
  readonly fixtureRoot: string;
  readonly repositoryName: string;
  readonly writeSkills: (workingTreePath: string) => Effect.Effect<void, E, R>;
};

export const createBareGitSkillSource = <E, R>(options: CreateBareGitSkillSourceOptions<E, R>) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const bareRepositoryPath = path.join(options.fixtureRoot, `${options.repositoryName}.git`);
    const workingTreePath = path.join(options.fixtureRoot, `${options.repositoryName}-worktree`);

    yield* runGit(["init", "--bare", bareRepositoryPath]);
    yield* runGit(["clone", bareRepositoryPath, workingTreePath]);
    yield* runGit(["config", "user.email", "dotai@example.com"], workingTreePath);
    yield* runGit(["config", "user.name", "dotai"], workingTreePath);
    yield* options.writeSkills(workingTreePath);
    yield* runGit(["add", "."], workingTreePath);
    yield* runGit(["commit", "-m", "fixture"], workingTreePath);
    yield* runGit(["push", "origin", "HEAD"], workingTreePath);

    return (yield* path.toFileUrl(bareRepositoryPath)).href;
  });
