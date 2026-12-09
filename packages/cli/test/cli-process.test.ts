import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Path, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { bunCoreLayer, makeDotaiFixturePaths, writeSkillFixture } from "./dotai-test-kit";

type Fixture = import("./dotai-test-kit").DotaiFixturePaths;
const runCli = (fixture: Fixture, args: ReadonlyArray<string>, entry = "../src/cli.ts") =>
  Effect.scoped(
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const executable = yield* path.fromFileUrl(new URL(entry, import.meta.url));
      const child = yield* spawner.spawn(
        ChildProcess.make("bun", [executable, ...args], {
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

layer(bunCoreLayer)("CLI process exits", (it) => {
  it.effect("prints namespace help and exits successfully", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        const result = yield* runCli(fixture, ["skills"]);
        expect(result.code).toBe(0);
        expect(result.output).toContain("SUBCOMMANDS");
        expect(result.error).toBe("");
      }),
    ),
  );
  it.effect("reports invalid arguments once and exits 2", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        const result = yield* runCli(fixture, ["skills", "add", "--copy", "--link"]);
        expect(result.code).toBe(2);
        expect(result.error.trim()).toBe("Error: --copy and --link are mutually exclusive.");
        expect(result.output).toBe("");
      }),
    ),
  );
  it.effect("preserves unmanaged content when removal exits 1", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const unmanaged = fixture.localSkillsRoot + "/unmanaged";
        yield* fs.makeDirectory(unmanaged);
        yield* fs.writeFileString(unmanaged + "/personal.txt", "keep this");
        const result = yield* runCli(fixture, ["skills", "remove", "unmanaged"]);
        expect(result.code).toBe(1);
        expect(result.error).toContain("unmanaged");
        expect(yield* fs.readFileString(unmanaged + "/personal.txt")).toBe("keep this");
      }),
    ),
  );
  it.effect("preserves cancellation as process exit 130 without target ownership", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* writeSkillFixture(fixture.sourceRoot, "constructor", {
          name: "constructor",
          description: "A valid independent name",
        });
        const result = yield* runCli(
          fixture,
          [fixture.sourceRoot],
          "./fixtures/cli-cancellation.ts",
        );
        expect(result.code).toBe(130);
        expect(yield* fs.exists(fixture.lockfilePath)).toBe(false);
      }),
    ),
  );
});
