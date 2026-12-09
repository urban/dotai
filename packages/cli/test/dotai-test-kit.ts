import * as BunChildProcessSpawner from "@effect/platform-bun/BunChildProcessSpawner";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as BunPath from "@effect/platform-bun/BunPath";
import * as BunStdio from "@effect/platform-bun/BunStdio";
import * as BunTerminal from "@effect/platform-bun/BunTerminal";
import {
  Cause,
  Console,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Queue,
  Stdio,
  Terminal,
} from "effect";
import { dual } from "effect/Function";
import * as Predicate from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { makeProgressLayer, SelectionLayer } from "../src/MainLayer";
import { makeCoreLayer } from "@urban/dotai-core/CoreLayer";
import { CoreConfig } from "@urban/dotai-core/CoreConfig";
import { InteractiveInput } from "../src/prompts/PromptEnvironment";

export const makeConsoleOutput = Effect.gen(function* () {
  const current = yield* Console.Console;
  const stdout: Array<string> = [];
  const stderr: Array<string> = [];
  const capture =
    (chunks: Array<string>) =>
    (...values: ReadonlyArray<unknown>) => {
      chunks.push(values.map(String).join(" "));
    };
  return {
    console: {
      assert: current.assert.bind(current),
      clear: current.clear.bind(current),
      count: current.count.bind(current),
      countReset: current.countReset.bind(current),
      debug: current.debug.bind(current),
      dir: current.dir.bind(current),
      dirxml: current.dirxml.bind(current),
      group: current.group.bind(current),
      groupCollapsed: current.groupCollapsed.bind(current),
      groupEnd: current.groupEnd.bind(current),
      info: current.info.bind(current),
      table: current.table.bind(current),
      time: current.time.bind(current),
      timeEnd: current.timeEnd.bind(current),
      timeLog: current.timeLog.bind(current),
      trace: current.trace.bind(current),
      warn: current.warn.bind(current),
      log: capture(stdout),
      error: capture(stderr),
    } satisfies Console.Console,
    stdout,
    stderr,
  };
});

type MainLayerOptions<Requirements = never> = {
  readonly workIndicatorLayer?: Layer.Layer<
    import("../src/runtime/WorkIndicator").WorkIndicator,
    never,
    Requirements
  >;
};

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

export const bunCommandLayer = Layer.mergeAll(bunCoreLayer, BunStdio.layer, BunTerminal.layer);

export const bunCliTestLayer = Layer.mergeAll(bunCoreLayer, Stdio.layerTest({}));

type DotaiTestPaths = {
  readonly homeRoot: string;
  readonly projectRoot: string;
};

const makeDotaiTestLayerImpl = <WorkIndicatorRequirements = never>(
  paths: DotaiTestPaths,
  options?: MainLayerOptions<WorkIndicatorRequirements>,
) =>
  makeCoreLayer(
    options?.workIndicatorLayer === undefined
      ? undefined
      : { progressLayer: makeProgressLayer(options.workIndicatorLayer) },
  ).pipe(
    Layer.provide(
      CoreConfig.layerForPaths({
        currentWorkingDirectory: paths.projectRoot,
        homeDirectory: paths.homeRoot,
        platform: process.platform,
      }),
    ),
    Layer.provide(bunCoreLayer),
  );

export const makeDotaiTestLayer: {
  <WorkIndicatorRequirements = never>(
    options?: MainLayerOptions<WorkIndicatorRequirements>,
  ): (
    paths: DotaiTestPaths,
  ) => ReturnType<typeof makeDotaiTestLayerImpl<WorkIndicatorRequirements>>;
  <WorkIndicatorRequirements = never>(
    paths: DotaiTestPaths,
    options?: MainLayerOptions<WorkIndicatorRequirements>,
  ): ReturnType<typeof makeDotaiTestLayerImpl<WorkIndicatorRequirements>>;
} = dual((args) => Predicate.hasProperty(args[0], "homeRoot"), makeDotaiTestLayerImpl);

const makeDotaiCommandTestLayerImpl = <WorkIndicatorRequirements = never>(
  paths: DotaiTestPaths,
  options?: MainLayerOptions<WorkIndicatorRequirements>,
) => {
  const dotaiLayer = makeDotaiTestLayer(paths, options);

  return Layer.mergeAll(dotaiLayer, SelectionLayer);
};

export const makeDotaiCommandTestLayer: {
  <WorkIndicatorRequirements = never>(
    options?: MainLayerOptions<WorkIndicatorRequirements>,
  ): (
    paths: DotaiTestPaths,
  ) => ReturnType<typeof makeDotaiCommandTestLayerImpl<WorkIndicatorRequirements>>;
  <WorkIndicatorRequirements = never>(
    paths: DotaiTestPaths,
    options?: MainLayerOptions<WorkIndicatorRequirements>,
  ): ReturnType<typeof makeDotaiCommandTestLayerImpl<WorkIndicatorRequirements>>;
} = dual((args) => Predicate.hasProperty(args[0], "homeRoot"), makeDotaiCommandTestLayerImpl);

const makeUserInput = (options: {
  readonly keyName: string;
  readonly ctrl?: boolean;
  readonly input?: string;
  readonly meta?: boolean;
  readonly shift?: boolean;
}): Terminal.UserInput => ({
  input: Option.fromNullishOr(options.input),
  key: {
    ctrl: options.ctrl ?? false,
    meta: options.meta ?? false,
    name: options.keyName,
    shift: options.shift ?? false,
  },
});

export const promptInput = {
  down: (): Terminal.UserInput => makeUserInput({ keyName: "down" }),
  enter: (): Terminal.UserInput => makeUserInput({ keyName: "enter" }),
  space: (): Terminal.UserInput => makeUserInput({ input: " ", keyName: "space" }),
  yes: (): Terminal.UserInput => makeUserInput({ input: "y", keyName: "y" }),
};

const makePromptTerminalLayerImpl = (
  inputs: ReadonlyArray<Terminal.UserInput>,
  output: Array<string>,
) =>
  Layer.mergeAll(
    Layer.succeed(InteractiveInput, true),
    Layer.effect(
      Terminal.Terminal,
      Effect.gen(function* () {
        const queue = yield* Queue.unbounded<Terminal.UserInput, Cause.Done>();

        yield* Queue.offerAll(queue, inputs);
        yield* Queue.end(queue);

        return Terminal.make({
          columns: Effect.succeed(80),
          size: Effect.acquireRelease(
            Queue.sliding<Terminal.Size, Cause.Done>(1).pipe(
              Effect.tap((queue) => Queue.offer(queue, { columns: 80, rows: 24 })),
            ),
            Queue.end,
          ),
          display: (text) =>
            Effect.sync(() => {
              output.push(text);
            }),
          readInput: Effect.succeed(queue),
          readLine: Effect.fail(Terminal.QuitError.make()),
          rows: Effect.succeed(24),
        });
      }),
    ),
  );

export const makePromptTerminalLayer: {
  (
    output: Array<string>,
  ): (inputs: ReadonlyArray<Terminal.UserInput>) => ReturnType<typeof makePromptTerminalLayerImpl>;
  (
    inputs: ReadonlyArray<Terminal.UserInput>,
    output: Array<string>,
  ): ReturnType<typeof makePromptTerminalLayerImpl>;
} = dual(2, makePromptTerminalLayerImpl);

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

const writeInstalledSkillFixtureImpl = (skillsRoot: string, skillName: string) =>
  writeSkillFixture(skillsRoot, skillName, {
    description: `${skillName} description`,
    name: skillName,
  });

export const writeInstalledSkillFixture: {
  (skillName: string): (skillsRoot: string) => ReturnType<typeof writeInstalledSkillFixtureImpl>;
  (skillsRoot: string, skillName: string): ReturnType<typeof writeInstalledSkillFixtureImpl>;
} = dual(2, writeInstalledSkillFixtureImpl);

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
