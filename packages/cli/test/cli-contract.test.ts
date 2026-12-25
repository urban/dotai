import { expect, layer } from "@effect/vitest";
import { Console, Effect, FileSystem, Layer, Sink, Stdio, Stream } from "effect";
import { Registry } from "@urban/dotai-core/Registry";
import { runDotaiCli } from "../src/commands/root.js";
import { InteractiveInput } from "../src/prompts/PromptEnvironment.js";
import {
  nodeCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makePromptTerminalLayer,
  makeConsoleOutput,
  writeSkillFixture,
} from "./dotai-test-kit.js";

type Fixture = import("./dotai-test-kit.js").DotaiFixturePaths;

const sink = (lines: Array<string>) =>
  Sink.forEach((chunk: string | Uint8Array) =>
    Effect.sync(() => {
      lines.push(typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk));
    }),
  );

// Capture the supported I/O edges while keeping parsing, handlers and core services real.
const runCli = (args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const captured = yield* makeConsoleOutput;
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
          Layer.provideMerge(Layer.mergeAll(nodeCoreLayer, makePromptTerminalLayer([], []))),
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
  for (const name of names) {
    yield* writeSkillFixture(fixture.sourceRoot, name, {
      name,
      description: `${name} full description`,
    });
  }
  yield* (yield* Registry).register({ source: fixture.sourceRoot, names });
});

type ArgumentCase = {
  readonly label: string;
  readonly args: (fixture: Fixture) => ReadonlyArray<string>;
};

const invalidArguments = [
  {
    reason: "--all and explicit names cannot be used together",
    label: "skills all and explicit names",
    args: () => ["skills", "add", "alpha", "--all"],
  },
  {
    reason: "--copy and --link cannot be used together",
    label: "copy and link",
    args: () => ["skills", "add", "--copy", "--link"],
  },
  {
    reason: "--target and --global cannot be used together",
    label: "add project and global targets",
    args: (fixture) => ["skills", "add", "--target", fixture.projectRoot, "--global"],
  },
  {
    reason: "--target and --global cannot be used together",
    label: "list project and global targets",
    args: (fixture) => ["skills", "list", "--target", fixture.projectRoot, "--global"],
  },
  {
    reason: "--all and explicit names cannot be used together",
    label: "refresh all and explicit names",
    args: () => ["skills", "refresh", "alpha", "--all"],
  },
  {
    reason: "--all and explicit names cannot be used together",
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

layer(nodeCoreLayer)("CLI command policy", (platformIt) => {
  const commands = {
    registry: ["discover", "register", "list", "update", "unregister"],
    skills: ["add", "list", "refresh", "remove"],
    context: ["add", "status", "sync", "remove"],
    repos: ["init", "add", "list", "update", "link", "unlink", "delete"],
  };
  platformIt.effect("gives every command consistent help and targeted syntax recovery", () =>
    withFixture(() =>
      Effect.gen(function* () {
        for (const [family, names] of Object.entries(commands)) {
          for (const name of names) {
            const command = `dotai ${family} ${name}`;
            const help = yield* runCli([family, name, "--help"]);
            expect(help.code).toBe(0);
            expect(help.error).toBe("");
            expect(help.output).toContain(`USAGE\n  ${command}`);
            expect(help.output).toContain("\n\nGLOBAL FLAGS\n  --help, -h");
            const invalid = yield* runCli([family, name, "--unknown-flag"]);
            expect(invalid.code).toBe(2);
            expect(invalid.output).toBe("");
            expect(invalid.error).toMatch(/^ERROR\n/);
            expect(invalid.error).toContain(`\n\nUSAGE\n  ${command}`);
            expect(invalid.error).toContain(`\n\nHELP\n  ${command} --help`);
          }
        }
      }),
    ),
  );

  platformIt.effect("reserves source details and fingerprints for verbose inventories", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        yield* registerSkills(fixture);
        expect((yield* runCli(["skills", "add", "alpha", "--copy"])).code).toBe(0);
        for (const family of ["registry", "skills"]) {
          const summary = yield* runCli([family, "list"]);
          const verbose = yield* runCli([family, "list", "--verbose"]);
          expect(summary.code).toBe(0);
          expect(verbose.code).toBe(0);
          expect(summary.output).toContain("alpha");
          expect(summary.output).not.toContain(fixture.sourceRoot);
          expect(verbose.output).toContain(fixture.sourceRoot);
          if (family === "registry") {
            expect(summary.output).not.toMatch(/[0-9a-f]{64}/);
            expect(verbose.output).toMatch(/Current +[0-9a-f]{64}/);
            expect(verbose.output).toMatch(/Observed +[0-9a-f]{64}/);
          }
        }
      }),
    ),
  );

  for (const namespace of ["registry", "skills", "context", "repos"]) {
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
  }

  platformIt.effect("disables the wizard built-in", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        const result = yield* runCli(["registry", "register", fixture.sourceRoot, "--wizard"]);
        expect(result.code).toBe(2);
        expect(result.error).toContain("wizard");
      }),
    ),
  );

  for (const testCase of invalidArguments) {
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
  }

  platformIt.effect("offers the matching lookup command for each unknown name", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        yield* registerSkills(fixture);
        const fromSource = yield* runCli(["registry", "register", fixture.sourceRoot, "missing"]);
        const fromRegistry = yield* runCli(["skills", "add", "missing"]);
        expect(fromSource.code).toBe(2);
        expect(fromSource.error).toContain("\n\nTRY\n  dotai registry discover SOURCE");
        expect(fromRegistry.code).toBe(2);
        expect(fromRegistry.error).toContain("\n\nTRY\n  dotai registry list");
      }),
    ),
  );

  platformIt.effect("explains missing sources without exposing adapter errors", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* registerSkills(fixture);
        yield* fs.remove(fixture.sourceRoot, { recursive: true });
        const report = yield* runCli(["registry", "list", "--verbose"]);
        expect(report.code).toBe(0);
        expect(report.output).toContain("Unavailable");
        expect(report.output).toContain("Path not found");
        expect(report.output).toContain(fixture.sourceRoot);
        expect(report.output).not.toMatch(/PlatformError|FileSystem\.realPath/);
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

  for (const testCase of registeredArgumentErrors) {
    platformIt.effect(`rejects ${testCase.label} with exit 2`, () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          yield* registerSkills(fixture);
          expect((yield* runCli(testCase.args(fixture))).code).toBe(2);
        }),
      ),
    );
  }

  for (const testCase of absentNames) {
    platformIt.effect(`handles absent ${testCase.args.join(" ")} with exit ${testCase.code}`, () =>
      withFixture(() =>
        Effect.gen(function* () {
          expect((yield* runCli(testCase.args)).code).toBe(testCase.code);
        }),
      ),
    );
  }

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
        expect((yield* runCli(["skills", "add", "constructor", "--copy"])).output).toMatch(
          /✓ constructor +Copied/,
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
