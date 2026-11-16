import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";

import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/unstable/process";
import { makeDotaiFixturePaths, writeSkillFixture } from "./dotai-test-kit";

type Fixture = import("./dotai-test-kit").DotaiFixturePaths;
const processTestLayer = NodeChildProcessSpawner.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
);

const runtimes = [
  {
    name: "Bun",
    command: "bun",
    arguments: [],
    entry: "../src/cli.ts",
    cancellationEntry: "./fixtures/cli-cancellation.ts",
  },
  {
    name: "Node",
    command: "node",
    arguments: ["--import", import.meta.resolve("tsx")],
    entry: "../src/cli-node.ts",
    cancellationEntry: "./fixtures/cli-cancellation-node.ts",
  },
];

for (const runtime of runtimes) {
  const runCli = (fixture: Fixture, args: ReadonlyArray<string>, entry = runtime.entry) =>
    Effect.scoped(
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        const executable = yield* path.fromFileUrl(new URL(entry, import.meta.url));
        const child = yield* spawner.spawn(
          ChildProcess.make(runtime.command, [...runtime.arguments, executable, ...args], {
            cwd: fixture.projectRoot,
            env: { HOME: fixture.homeRoot },
            extendEnv: true,
            stdin: "ignore",
            stdout: "pipe",
            stderr: "pipe",
          }),
        );
        return yield* Effect.all(
          {
            code: child.exitCode,
            output: child.stdout.pipe(Stream.decodeText(), Stream.mkString),
            error: child.stderr.pipe(Stream.decodeText(), Stream.mkString),
          },
          { concurrency: "unbounded" },
        );
      }),
    );

  const withFixture = <E, R>(run: (fixture: Fixture) => Effect.Effect<void, E, R>) =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const fixture = yield* makeDotaiFixturePaths("cli-contract-");
        yield* Effect.addFinalizer(() =>
          fs
            .remove(fixture.fixtureRoot, { recursive: true })
            .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
        );
        yield* run(fixture);
      }),
    );

  const registerSkills = Effect.fnUntraced(function* (
    fixture: Fixture,
    names: ReadonlyArray<string> = ["alpha"],
  ) {
    for (const name of names)
      yield* writeSkillFixture(fixture.sourceRoot, name, {
        name,
        description: `${name} full description`,
        internal: name === "hidden",
      });
    const result = yield* runCli(fixture, [
      "registry",
      "register",
      fixture.sourceRoot,
      ...names,
      "--non-interactive",
    ]);
    expect(result.code).toBe(0);
  });

  const activateAlpha = Effect.fnUntraced(function* (fixture: Fixture) {
    yield* registerSkills(fixture);
    expect((yield* runCli(fixture, ["skills", "add", "alpha"])).code).toBe(0);
  });

  type ArgumentCase = {
    readonly label: string;
    readonly args: (fixture: Fixture) => ReadonlyArray<string>;
  };

  const unapprovedOptions: ReadonlyArray<ArgumentCase> = [
    { label: "registry global target", args: () => ["registry", "list", "--global"] },
    {
      label: "registry project target",
      args: (fixture) => [
        "registry",
        "register",
        fixture.sourceRoot,
        "--target",
        fixture.projectRoot,
      ],
    },
    { label: "skills registry catalog", args: () => ["skills", "list", "--registry"] },
    { label: "force", args: () => ["skills", "add", "--force"] },
    {
      label: "wizard",
      args: (fixture) => ["registry", "register", fixture.sourceRoot, "--wizard"],
    },
    { label: "context remove catalog", args: () => ["context", "remove", "--registry"] },
    {
      label: "context non-interactive selection",
      args: () => ["context", "add", "--non-interactive"],
    },
  ];

  const invalidArguments: ReadonlyArray<ArgumentCase> = [
    { label: "skills all and explicit names", args: () => ["skills", "add", "alpha", "--all"] },
    { label: "copy and link", args: () => ["skills", "add", "--copy", "--link"] },
    {
      label: "add project and global targets",
      args: (fixture) => ["skills", "add", "--target", fixture.projectRoot, "--global"],
    },
    {
      label: "list project and global targets",
      args: (fixture) => ["skills", "list", "--target", fixture.projectRoot, "--global"],
    },
    {
      label: "refresh all and explicit names",
      args: () => ["skills", "refresh", "alpha", "--all"],
    },
    {
      label: "register all and explicit names",
      args: (fixture) => ["registry", "register", fixture.sourceRoot, "alpha", "--all"],
    },
    {
      label: "rename outside empty selection",
      args: (fixture) => [
        "registry",
        "register",
        fixture.sourceRoot,
        "--rename",
        "ghost=alias",
        "--all",
      ],
    },
    {
      label: "discard with all",
      args: () => ["registry", "update", "--all", "--discard-local-changes"],
    },
    {
      label: "discard without names",
      args: () => ["registry", "update", "--discard-local-changes", "--non-interactive"],
    },
    { label: "missing context catalog", args: () => ["context", "add"] },
    {
      label: "two context catalogs",
      args: (fixture) => ["context", "sync", "--registry", "--source", fixture.sourceRoot],
    },
  ];

  const registeredArgumentErrors: ReadonlyArray<ArgumentCase> = [
    { label: "skills picker without a terminal", args: () => ["skills", "add"] },
    { label: "non-interactive skills picker", args: () => ["skills", "add", "--non-interactive"] },
    {
      label: "register picker without a terminal",
      args: (fixture) => ["registry", "register", fixture.sourceRoot],
    },
    { label: "update picker without a terminal", args: () => ["registry", "update"] },
    {
      label: "non-interactive unregister picker",
      args: () => ["registry", "unregister", "--non-interactive"],
    },
    {
      label: "discard live source",
      args: () => ["registry", "update", "alpha", "--discard-local-changes"],
    },
    {
      label: "rename live source",
      args: (fixture) => [
        "registry",
        "register",
        fixture.sourceRoot,
        "alpha",
        "--rename",
        "alpha=alias",
      ],
    },
    { label: "unknown activation name", args: () => ["skills", "add", "unknown"] },
    { label: "unknown update name", args: () => ["registry", "update", "unknown"] },
  ];

  const absentNames: ReadonlyArray<{
    readonly args: ReadonlyArray<string>;
    readonly code: number;
  }> = [
    { args: ["skills", "add", "constructor"], code: 2 },
    { args: ["skills", "refresh", "constructor"], code: 2 },
    { args: ["registry", "update", "constructor"], code: 2 },
    { args: ["skills", "remove", "constructor"], code: 0 },
    { args: ["registry", "unregister", "constructor"], code: 0 },
  ];

  layer(processTestLayer)(`${runtime.name} CLI process contract`, (platformIt) => {
    for (const namespace of ["registry", "skills", "context"])
      platformIt.effect(`prints bare and short help for ${namespace} with exit 0`, () =>
        withFixture((fixture) =>
          Effect.gen(function* () {
            const bare = yield* runCli(fixture, [namespace]);
            expect(bare.code).toBe(0);
            expect(bare.output).toContain("SUBCOMMANDS");
            expect(bare.error).toBe("");
            expect((yield* runCli(fixture, [namespace, "-h"])).code).toBe(0);
          }),
        ),
      );

    for (const command of ["install", "uninstall", "discover", "update", "register", "unregister"])
      platformIt.effect(`rejects retired skills ${command} with exit 2`, () =>
        withFixture((fixture) =>
          Effect.gen(function* () {
            const result = yield* runCli(fixture, ["skills", command]);
            expect(result.code).toBe(2);
            expect(result.error).toContain("Unknown subcommand");
          }),
        ),
      );

    for (const testCase of unapprovedOptions)
      platformIt.effect(`rejects unapproved ${testCase.label} option with exit 2`, () =>
        withFixture((fixture) =>
          Effect.gen(function* () {
            expect((yield* runCli(fixture, testCase.args(fixture))).code).toBe(2);
          }),
        ),
      );

    for (const testCase of invalidArguments)
      platformIt.effect(`rejects ${testCase.label} before empty selection with exit 2`, () =>
        withFixture((fixture) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const result = yield* runCli(fixture, testCase.args(fixture));
            expect(result.code).toBe(2);
            expect(result.error).not.toContain("at make");
            expect(yield* fs.exists(fixture.lockfilePath)).toBe(false);
          }),
        ),
      );

    platformIt.effect("requires an existing target even when no skills are eligible", () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          expect(
            (yield* runCli(fixture, [
              "skills",
              "add",
              "--all",
              "--target",
              fixture.projectRoot + "/missing",
            ])).code,
          ).toBe(1);
          expect(yield* fs.exists(fixture.lockfilePath)).toBe(false);
        }),
      ),
    );

    for (const testCase of registeredArgumentErrors)
      platformIt.effect(`rejects ${testCase.label} with exit 2`, () =>
        withFixture((fixture) =>
          Effect.gen(function* () {
            yield* registerSkills(fixture);
            expect((yield* runCli(fixture, testCase.args(fixture))).code).toBe(2);
          }),
        ),
      );

    for (const testCase of absentNames)
      platformIt.effect(
        `handles absent ${testCase.args.join(" ")} with exit ${testCase.code}`,
        () =>
          withFixture((fixture) =>
            Effect.gen(function* () {
              yield* activateAlpha(fixture);
              expect((yield* runCli(fixture, testCase.args)).code).toBe(testCase.code);
            }),
          ),
      );

    for (const testCase of [
      { args: ["skills", "refresh", "alpha"], code: 2 },
      { args: ["registry", "unregister", "alpha"], code: 1 },
      { args: ["skills", "add", "alpha", "--copy"], code: 1 },
    ])
      platformIt.effect(`protects linked activation from ${testCase.args.join(" ")}`, () =>
        withFixture((fixture) =>
          Effect.gen(function* () {
            yield* activateAlpha(fixture);
            expect((yield* runCli(fixture, testCase.args)).code).toBe(testCase.code);
          }),
        ),
      );

    for (const includeInternal of [false, true])
      platformIt.effect(
        `lists explicit internal activation with visibility ${includeInternal}`,
        () =>
          withFixture((fixture) =>
            Effect.gen(function* () {
              yield* registerSkills(fixture, ["alpha", "hidden"]);
              expect((yield* runCli(fixture, ["skills", "add", "hidden"])).code).toBe(0);
              const listed = yield* runCli(fixture, [
                "skills",
                "list",
                ...(includeInternal ? ["--all"] : []),
              ]);
              expect(listed.code).toBe(0);
              expect(listed.output.includes("- hidden")).toBe(includeInternal);
            }),
          ),
      );

    platformIt.effect("preserves unmanaged content when removal exits 1", () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const unmanaged = path.join(fixture.localSkillsRoot, "unmanaged");
          yield* fs.makeDirectory(unmanaged);
          expect((yield* runCli(fixture, ["skills", "remove", "unmanaged"])).code).toBe(1);
          expect(yield* fs.exists(unmanaged)).toBe(true);
        }),
      ),
    );

    platformIt.effect(
      "requires a terminal for context selection and exits 1 without prompting",
      () =>
        withFixture((fixture) =>
          Effect.gen(function* () {
            yield* registerSkills(fixture);
            expect((yield* runCli(fixture, ["context", "add", "--registry"])).code).toBe(1);
          }),
        ),
    );

    platformIt.effect("preserves cancellation as process exit 130 without target ownership", () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* writeSkillFixture(fixture.sourceRoot, "constructor", {
            name: "constructor",
            description: "A valid independent name",
          });
          const cancelled = yield* runCli(fixture, [fixture.sourceRoot], runtime.cancellationEntry);
          expect(cancelled.code).toBe(130);
          expect(yield* fs.exists(fixture.lockfilePath)).toBe(false);
        }),
      ),
    );

    platformIt.effect("registers the valid skill name constructor with exit 0", () =>
      withFixture((fixture) => registerSkills(fixture, ["constructor"])),
    );

    for (const args of [
      ["skills", "add", "constructor", "--copy"],
      ["registry", "update", "constructor"],
      ["registry", "unregister", "constructor"],
    ])
      platformIt.effect(`supports registered ${args.join(" ")} with exit 0`, () =>
        withFixture((fixture) =>
          Effect.gen(function* () {
            yield* registerSkills(fixture, ["constructor"]);
            expect((yield* runCli(fixture, args)).code).toBe(0);
          }),
        ),
      );

    for (const command of ["refresh", "remove"])
      platformIt.effect(`supports copied constructor ${command} with exit 0`, () =>
        withFixture((fixture) =>
          Effect.gen(function* () {
            yield* registerSkills(fixture, ["constructor"]);
            expect((yield* runCli(fixture, ["skills", "add", "constructor", "--copy"])).code).toBe(
              0,
            );
            expect((yield* runCli(fixture, ["skills", command, "constructor"])).code).toBe(0);
          }),
        ),
      );
  });
}
