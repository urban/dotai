import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Path, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/unstable/process";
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

layer(bunCoreLayer)("CLI process contract", (platformIt) => {
  platformIt.effect(
    "prints sibling namespace help and rejects retired commands and unapproved options with exit 2",
    () =>
      Effect.gen(function* () {
        const fixture = yield* makeDotaiFixturePaths("cli-grammar-");
        const fs = yield* FileSystem.FileSystem;
        for (const namespace of ["registry", "skills", "context"]) {
          const bare = yield* runCli(fixture, [namespace]);
          expect(bare.code).toBe(0);
          expect(bare.output).toContain("SUBCOMMANDS");
          expect(bare.error).toBe("");
          expect((yield* runCli(fixture, [namespace, "-h"])).code).toBe(0);
        }
        for (const command of [
          "install",
          "uninstall",
          "discover",
          "update",
          "register",
          "unregister",
        ]) {
          const result = yield* runCli(fixture, ["skills", command]);
          expect(result.code).toBe(2);
          expect(result.error).toContain("Unknown subcommand");
        }
        for (const args of [
          ["registry", "list", "--global"],
          ["registry", "register", fixture.sourceRoot, "--target", fixture.projectRoot],
          ["skills", "list", "--registry"],
          ["skills", "add", "--force"],
          ["registry", "register", fixture.sourceRoot, "--wizard"],
          ["context", "remove", "--registry"],
          ["context", "add", "--non-interactive"],
        ])
          expect((yield* runCli(fixture, args)).code).toBe(2);
        yield* fs.remove(fixture.fixtureRoot, { recursive: true });
      }),
  );

  platformIt.effect(
    "rejects mutually exclusive arguments before no-op selections and keeps context argument errors separate",
    () =>
      Effect.gen(function* () {
        const fixture = yield* makeDotaiFixturePaths("cli-options-");
        const fs = yield* FileSystem.FileSystem;
        for (const args of [
          ["skills", "add", "alpha", "--all"],
          ["skills", "add", "--copy", "--link"],
          ["skills", "add", "--target", fixture.projectRoot, "--global"],
          ["skills", "list", "--target", fixture.projectRoot, "--global"],
          ["skills", "refresh", "alpha", "--all"],
          ["registry", "register", fixture.sourceRoot, "alpha", "--all"],
          ["registry", "register", fixture.sourceRoot, "--rename", "ghost=alias", "--all"],
          ["registry", "update", "--all", "--discard-local-changes"],
          ["registry", "update", "--discard-local-changes", "--non-interactive"],
          ["context", "add"],
          ["context", "sync", "--registry", "--source", fixture.sourceRoot],
        ]) {
          const result = yield* runCli(fixture, args);
          expect(result.code, args.join(" ")).toBe(2);
          expect(result.error).not.toContain("at make");
        }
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
        yield* fs.remove(fixture.fixtureRoot, { recursive: true });
      }),
  );

  platformIt.effect(
    "distinguishes exact names, absent removals, no-input selection and operational conflicts",
    () =>
      Effect.gen(function* () {
        const fixture = yield* makeDotaiFixturePaths("cli-lifecycle-");
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
          name: "alpha",
          description: "Alpha full description",
        });
        yield* writeSkillFixture(fixture.sourceRoot, "hidden", {
          name: "hidden",
          description: "Internal",
          internal: true,
        });
        expect(
          (yield* runCli(fixture, [
            "registry",
            "register",
            fixture.sourceRoot,
            "alpha",
            "--non-interactive",
          ])).code,
        ).toBe(0);
        expect(
          (yield* runCli(fixture, ["registry", "register", fixture.sourceRoot, "hidden"])).code,
        ).toBe(0);
        for (const args of [
          ["skills", "add"],
          ["skills", "add", "--non-interactive"],
          ["registry", "register", fixture.sourceRoot],
          ["registry", "update"],
          ["registry", "unregister", "--non-interactive"],
          ["registry", "update", "alpha", "--discard-local-changes"],
          ["registry", "register", fixture.sourceRoot, "alpha", "--rename", "alpha=alias"],
          ["skills", "add", "unknown"],
          ["registry", "update", "unknown"],
        ])
          expect((yield* runCli(fixture, args)).code, args.join(" ")).toBe(2);
        expect((yield* runCli(fixture, ["skills", "add", "alpha"])).code).toBe(0);
        for (const command of ["add", "refresh"])
          expect((yield* runCli(fixture, ["skills", command, "constructor"])).code).toBe(2);
        expect((yield* runCli(fixture, ["registry", "update", "constructor"])).code).toBe(2);
        expect((yield* runCli(fixture, ["skills", "remove", "constructor"])).code).toBe(0);
        expect((yield* runCli(fixture, ["registry", "unregister", "constructor"])).code).toBe(0);
        expect((yield* runCli(fixture, ["skills", "refresh", "alpha"])).code).toBe(2);
        expect((yield* runCli(fixture, ["registry", "unregister", "alpha"])).code).toBe(1);
        expect((yield* runCli(fixture, ["skills", "add", "alpha", "--copy"])).code).toBe(1);
        expect((yield* runCli(fixture, ["skills", "add", "hidden"])).code).toBe(0);
        expect((yield* runCli(fixture, ["skills", "list"])).output).not.toContain("- hidden");
        expect((yield* runCli(fixture, ["skills", "list", "--all"])).output).toContain("- hidden");
        yield* fs.makeDirectory(path.join(fixture.localSkillsRoot, "unmanaged"));
        expect((yield* runCli(fixture, ["skills", "remove", "unmanaged"])).code).toBe(1);
        expect(yield* fs.exists(path.join(fixture.localSkillsRoot, "unmanaged"))).toBe(true);
        expect((yield* runCli(fixture, ["context", "add", "--registry"])).code).toBe(1);
        yield* fs.remove(fixture.fixtureRoot, { recursive: true });
      }),
  );
  platformIt.effect(
    "supports the valid name constructor and preserves cancellation as process 130",
    () =>
      Effect.gen(function* () {
        const fixture = yield* makeDotaiFixturePaths("cli-own-names-");
        const fs = yield* FileSystem.FileSystem;
        yield* writeSkillFixture(fixture.sourceRoot, "constructor", {
          name: "constructor",
          description: "A valid independent name",
        });
        const cancelled = yield* runCli(
          fixture,
          [fixture.sourceRoot],
          "./fixtures/cli-cancellation.ts",
        );
        expect(cancelled.code).toBe(130);
        expect(yield* fs.exists(fixture.lockfilePath)).toBe(false);
        for (const args of [
          ["registry", "register", fixture.sourceRoot, "constructor"],
          ["skills", "add", "constructor", "--copy"],
          ["skills", "refresh", "constructor"],
          ["registry", "update", "constructor"],
          ["skills", "remove", "constructor"],
          ["registry", "unregister", "constructor"],
        ])
          expect((yield* runCli(fixture, args)).code, args.join(" ")).toBe(0);
        yield* fs.remove(fixture.fixtureRoot, { recursive: true });
      }),
  );
});
