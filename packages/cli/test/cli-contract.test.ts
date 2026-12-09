import { expect, layer } from "@effect/vitest";
import { Console, Effect, FileSystem, Layer, Sink, Stdio, Stream } from "effect";
import { Registry } from "@urban/dotai-core/Registry";
import { runDotaiCli } from "../src/commands/root";
import { InteractiveInput } from "../src/prompts/PromptEnvironment";
import {
  bunCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makePromptTerminalLayer,
  makeConsoleOutput,
  writeSkillFixture,
} from "./dotai-test-kit";

type Fixture = import("./dotai-test-kit").DotaiFixturePaths;

// Capture the supported I/O edges while keeping parsing, handlers and core services real.
const runCli = (args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const captured = yield* makeConsoleOutput;
    const sink = (lines: Array<string>) =>
      Sink.forEach((chunk: string | Uint8Array) =>
        Effect.sync(() => {
          lines.push(typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk));
        }),
      );
    const code = yield* runDotaiCli(args).pipe(
      Effect.match({ onFailure: (failure) => failure.exitCode, onSuccess: () => 0 }),
      Effect.provideService(Console.Console, captured.console),
      Effect.provideService(
        Stdio.Stdio,
        Stdio.make({
          args: Effect.succeed([]),
          stdin: Stream.empty,
          stdout: () => sink(captured.stdout),
          stderr: () => sink(captured.stderr),
        }),
      ),
    );
    return { code, output: captured.stdout.join("\n"), error: captured.stderr.join("\n") };
  });

const withFixture = <E, R>(run: (fixture: Fixture) => Effect.Effect<void, E, R>) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeDotaiFixturePaths("cli-contract-");
      yield* Effect.addFinalizer(() =>
        fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
      );
      const services = yield* Layer.build(
        makeDotaiCommandTestLayer(fixture).pipe(
          Layer.provideMerge(Layer.mergeAll(bunCoreLayer, makePromptTerminalLayer([], []))),
        ),
      );
      yield* run(fixture).pipe(
        Effect.provideService(InteractiveInput, false),
        Effect.provideContext(services),
      );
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
    });
  yield* (yield* Registry).register({ source: fixture.sourceRoot, names });
});

type ArgumentCase = {
  readonly label: string;
  readonly args: (fixture: Fixture) => ReadonlyArray<string>;
};

const invalidArguments = [
  {
    reason: "--all and explicit names are mutually exclusive",
    label: "skills all and explicit names",
    args: () => ["skills", "add", "alpha", "--all"],
  },
  {
    reason: "--copy and --link are mutually exclusive",
    label: "copy and link",
    args: () => ["skills", "add", "--copy", "--link"],
  },
  {
    reason: "--target and --global are mutually exclusive",
    label: "add project and global targets",
    args: (fixture) => ["skills", "add", "--target", fixture.projectRoot, "--global"],
  },
  {
    reason: "--target and --global are mutually exclusive",
    label: "list project and global targets",
    args: (fixture) => ["skills", "list", "--target", fixture.projectRoot, "--global"],
  },
  {
    reason: "--all and explicit names are mutually exclusive",
    label: "refresh all and explicit names",
    args: () => ["skills", "refresh", "alpha", "--all"],
  },
  {
    reason: "--all and explicit names are mutually exclusive",
    label: "register all and explicit names",
    args: (fixture) => ["registry", "register", fixture.sourceRoot, "alpha", "--all"],
  },
  {
    reason: "--rename",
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
    reason: "--discard-local-changes",
    label: "discard with all",
    args: () => ["registry", "update", "--all", "--discard-local-changes"],
  },
  {
    reason: "--discard-local-changes",
    label: "discard without names",
    args: () => ["registry", "update", "--discard-local-changes", "--non-interactive"],
  },
  {
    reason: "Exactly one of --registry and --source",
    label: "missing context catalog",
    args: () => ["context", "add"],
  },
  {
    reason: "Exactly one of --registry and --source",
    label: "two context catalogs",
    args: (fixture) => ["context", "sync", "--registry", "--source", fixture.sourceRoot],
  },
  {
    label: "all-target removal and project target",
    reason: "--all-targets cannot be combined with --target or --global",
    args: (fixture) => [
      "skills",
      "remove",
      "alpha",
      "--all-targets",
      "--target",
      fixture.projectRoot,
    ],
  },
  {
    label: "all-target removal and global target",
    reason: "--all-targets cannot be combined with --target or --global",
    args: () => ["skills", "remove", "alpha", "--all-targets", "--global"],
  },
] satisfies ReadonlyArray<ArgumentCase & { readonly reason: string }>;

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
];

const absentNames: ReadonlyArray<{ readonly args: ReadonlyArray<string>; readonly code: number }> =
  [
    { args: ["skills", "add", "constructor"], code: 2 },
    { args: ["skills", "refresh", "constructor"], code: 2 },
    { args: ["registry", "update", "constructor"], code: 2 },
    { args: ["skills", "remove", "constructor"], code: 0 },
    { args: ["registry", "unregister", "constructor"], code: 0 },
  ];

layer(bunCoreLayer)("CLI command policy", (platformIt) => {
  for (const namespace of ["registry", "context"])
    platformIt.effect(`prints bare and short help for ${namespace} with exit 0`, () =>
      withFixture(() =>
        Effect.gen(function* () {
          const bare = yield* runCli([namespace]);
          expect(bare.code).toBe(0);
          expect(bare.output).toContain("SUBCOMMANDS");
          expect(bare.error).toBe("");
          expect((yield* runCli([namespace, "-h"])).code).toBe(0);
        }),
      ),
    );

  platformIt.effect("disables the wizard built-in", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        const result = yield* runCli(["registry", "register", fixture.sourceRoot, "--wizard"]);
        expect(result.code).toBe(2);
        expect(result.error).toContain("wizard");
      }),
    ),
  );

  for (const testCase of invalidArguments)
    platformIt.effect(`rejects ${testCase.label} before empty selection with exit 2`, () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const result = yield* runCli(testCase.args(fixture));
          expect(result.code).toBe(2);
          expect(result.error).toContain(testCase.reason);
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
          (yield* runCli(["skills", "add", "--all", "--target", fixture.projectRoot + "/missing"]))
            .code,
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
          expect((yield* runCli(testCase.args(fixture))).code).toBe(2);
        }),
      ),
    );

  for (const testCase of absentNames)
    platformIt.effect(`handles absent ${testCase.args.join(" ")} with exit ${testCase.code}`, () =>
      withFixture(() =>
        Effect.gen(function* () {
          expect((yield* runCli(testCase.args)).code).toBe(testCase.code);
        }),
      ),
    );

  platformIt.effect("requires a terminal for context selection and exits 1 without prompting", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        yield* registerSkills(fixture);
        expect((yield* runCli(["context", "add", "--registry"])).code).toBe(1);
      }),
    ),
  );

  platformIt.effect("supports a prototype-like name through copy maintenance and retirement", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* registerSkills(fixture, ["constructor"]);
        expect((yield* runCli(["skills", "add", "constructor", "--copy"])).output).toContain(
          "constructor: added (copy)",
        );
        yield* fs.writeFileString(fixture.sourceRoot + "/constructor/resource.txt", "new resource");
        expect((yield* runCli(["registry", "update", "constructor"])).code).toBe(0);
        expect((yield* runCli(["skills", "refresh", "constructor"])).code).toBe(0);
        expect(
          yield* fs.readFileString(fixture.localSkillsRoot + "/constructor/resource.txt"),
        ).toBe("new resource");
        expect((yield* runCli(["skills", "remove", "constructor"])).code).toBe(0);
        expect((yield* runCli(["registry", "unregister", "constructor"])).code).toBe(0);
        expect(yield* (yield* Registry).catalog).toEqual([]);
        expect(yield* fs.exists(fixture.localSkillsRoot + "/constructor")).toBe(false);
      }),
    ),
  );
});
