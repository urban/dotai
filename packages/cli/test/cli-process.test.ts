import { stripVTControlCharacters } from "node:util";
import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Path, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import manifest from "@urban/dotai/package.json" with { type: "json" };
import {
  initializeGitRepository,
  nodeCoreLayer,
  makeDotaiFixturePaths,
  writeSkillFixture,
} from "./dotai-test-kit.js";

type Fixture = import("./dotai-test-kit.js").DotaiFixturePaths;
const runCli = (fixture: Fixture, args: ReadonlyArray<string>, entry = "../dist/cli.js") =>
  Effect.scoped(
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const executable = yield* path.fromFileUrl(new URL(entry, import.meta.url));
      const child = yield* spawner.spawn(
        ChildProcess.make(process.execPath, [executable, ...args], {
          cwd: fixture.projectRoot,
          env: { HOME: fixture.homeRoot, GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_NOSYSTEM: "1" },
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

layer(nodeCoreLayer)("CLI process exits", (it) => {
  it.effect(
    "resolves hosted shortcuts and refs offline without accepting arbitrary URL schemes",
    () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
            name: "alpha",
            description: "An upstream skill",
          });
          yield* initializeGitRepository(fixture.sourceRoot);
          const origin = (yield* path.toFileUrl(fixture.sourceRoot)).href;
          yield* fs.writeFileString(
            path.join(fixture.homeRoot, ".gitconfig"),
            [
              `[url "${origin}"]`,
              "  insteadOf = https://github.com/team/skills.git",
              "  insteadOf = https://gitlab.com/team/group/skills.git",
            ].join("\n"),
          );
          for (const source of ["github:team/skills", "gitlab:team/group/skills#main"]) {
            const result = yield* runCli(fixture, ["registry", "discover", source]);
            expect(result.code).toBe(0);
            expect(result.error).toBe("");
            expect(result.output).toBe(
              "AVAILABLE SKILLS  1\n✓ alpha    Found\n    An upstream skill\n",
            );
          }
          const missing = yield* runCli(fixture, [
            "registry",
            "discover",
            "github:team/skills#missing",
          ]);
          expect(missing.code).toBe(1);
          expect(missing.error).toContain("Cannot resolve the requested Git ref");
          for (const source of ["github:team", "ftp://example.invalid/skills.git"]) {
            const invalid = yield* runCli(fixture, ["registry", "discover", source]);
            expect(invalid.code).toBe(1);
            expect(invalid.output).toBe("");
            expect(invalid.error).toContain("Unsupported source locator");
          }
        }),
      ),
    { timeout: 20_000 },
  );
  it.effect(
    "returns one diagnostic and exit 1 on clone failure, then permits a fresh checkout on retry",
    () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const args = ["repos", "add", "../missing-repo", "sample"];
          const failed = yield* runCli(fixture, args);
          expect(failed.code).toBe(1);
          expect(failed.output).toBe("");
          expect(failed.error).toMatch(/^ERROR\n {2}Git clone failed/);
          expect(failed.error.match(/ERROR/g)).toHaveLength(1);
          const checkout = path.join(fixture.homeRoot, ".dotai", "repos", "sample");
          expect(yield* fs.exists(checkout)).toBe(false);
          yield* fs.writeFileString(path.join(fixture.sourceRoot, "README.md"), "Source");
          yield* initializeGitRepository(fixture.sourceRoot);
          const source = (yield* path.toFileUrl(fixture.sourceRoot)).href;
          const retry = yield* runCli(fixture, ["repos", "add", source, "sample"]);
          expect(retry.code).toBe(0);
          expect(retry.error).toBe("");
          expect(retry.output).toContain("✓ sample    Cloned\n    " + checkout);
          expect(yield* fs.readFileString(path.join(checkout, "README.md"))).toBe("Source");
        }),
      ),
    { timeout: 15_000 },
  );
  it.effect(
    "deletes both project links after concurrent link commands sharing a home",
    () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const repo = path.join(fixture.homeRoot, ".dotai", "repos", "sample");
          yield* fs.makeDirectory(path.join(repo, ".git"), { recursive: true });
          const projects = [fixture.projectRoot, fixture.sourceRoot];
          const linked = yield* Effect.forEach(
            projects,
            (projectRoot) => runCli({ ...fixture, projectRoot }, ["repos", "link", "sample"]),
            { concurrency: 2 },
          );
          for (const result of linked) {
            expect(result.code).toBe(0);
            expect(result.error).toBe("");
            expect(result.output).toContain("Linked");
          }
          const directories = projects.map((project) => path.join(project, ".dotai", "repos"));
          for (const directory of directories) {
            expect(yield* fs.readLink(path.join(directory, "sample"))).toBe(repo);
          }

          const deleted = yield* runCli(fixture, ["repos", "delete", "sample", "--force"]);
          expect(deleted.code).toBe(0);
          expect(deleted.error).toBe("");
          expect(deleted.output).toBe("SHARED CHECKOUT  1\n✓ " + repo + "    Deleted\n");
          expect(yield* fs.exists(repo)).toBe(false);
          for (const directory of directories) {
            // A dangling link also fails exists(), so inspect directory entries.
            expect(yield* fs.readDirectory(directory)).not.toContain("sample");
          }
        }),
      ),
    { timeout: 15_000 },
  );
  it.effect("writes only the final repository report when stdout is piped", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repo = path.join(fixture.homeRoot, ".dotai", "repos", "sample");
        yield* fs.makeDirectory(repo, { recursive: true });
        yield* fs.writeFileString(path.join(repo, "README.md"), "Local checkout\n");
        yield* initializeGitRepository(repo);

        const result = yield* runCli(fixture, ["repos", "update"]);
        expect(result.code).toBe(0);
        expect(result.error).toBe("");
        expect(result.output).toBe("REPOSITORY UPDATES  1\n! sample    Skipped · no remote\n");
      }),
    ),
  );
  it.effect("prints the package version on stdout for -v", () =>
    withFixture((fixture) =>
      Effect.gen(function* () {
        const result = yield* runCli(fixture, ["-v"]);
        expect(result.code).toBe(0);
        expect(stripVTControlCharacters(result.output)).toBe(`dotai v${manifest.version}\n`);
        expect(result.error).toBe("");
      }),
    ),
  );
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
        expect(result.error.trim()).toBe("ERROR\n  --copy and --link cannot be used together.");
        expect(result.output).toBe("");
      }),
    ),
  );
  it.effect(
    "recognizes a copied skill after restart and protects local edits on retry",
    () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
            name: "alpha",
            description: "A local skill",
          });
          const register = yield* runCli(fixture, [
            "registry",
            "register",
            fixture.sourceRoot,
            "alpha",
            "--non-interactive",
          ]);
          expect(register.code).toBe(0);
          expect(register.output).toContain("REGISTRATIONS  1\n✓ alpha    Registered\n");
          const repeat = yield* runCli(fixture, [
            "registry",
            "register",
            fixture.sourceRoot,
            "alpha",
          ]);
          expect(repeat.output).toBe("REGISTRATIONS  1\n✓ alpha    Unchanged\n");
          const add = ["skills", "add", "alpha", "--copy", "--non-interactive"];
          expect((yield* runCli(fixture, add)).code).toBe(0);
          const replay = yield* runCli(fixture, add);
          expect(replay.code).toBe(0);
          expect(replay.output).toContain("✓ alpha    Copied  Unchanged");
          expect(replay.error).toBe("");

          const file = path.join(fixture.localSkillsRoot, "alpha", "SKILL.md");
          const edited = `${yield* fs.readFileString(file)}\nLocal changes\n`;
          yield* fs.writeFileString(file, edited);
          const conflict = yield* runCli(fixture, add);
          expect(conflict.code).toBe(1);
          expect(conflict.output).toBe("");
          expect(conflict.error).toContain("edited");
          expect(conflict.error).toContain("Failed on alpha. No skills completed.");
          expect(conflict.error).not.toContain("TargetOwnershipError");
          expect(yield* fs.readFileString(file)).toBe(edited);
        }),
      ),
    // Registration, activation, replay and conflict each start a separate Node process.
    { timeout: 20_000 },
  );
  it.effect(
    "records a moved project once on explicit list after refused and cancelled selection",
    () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
            name: "alpha",
            description: "A local skill",
          });
          const register = ["registry", "register", fixture.sourceRoot, "alpha"];
          expect((yield* runCli(fixture, register)).code).toBe(0);
          expect((yield* runCli(fixture, ["skills", "add", "alpha", "--copy"])).code).toBe(0);
          const moved = path.join(fixture.fixtureRoot, "moved");
          yield* fs.rename(fixture.projectRoot, moved);
          const project = { ...fixture, projectRoot: moved };
          const state = path.join(fixture.homeRoot, ".dotai", "skills-state.json");
          const before = yield* fs.readFileString(state);
          const refused = yield* runCli(project, ["skills", "remove", "--non-interactive"]);
          expect(refused.code).toBe(2);
          expect(refused.output).toBe("");
          expect(refused.error).toContain("Selection input is unavailable.");
          expect(yield* fs.readFileString(state)).toBe(before);

          const cancelled = yield* runCli(
            project,
            ["skills", "refresh"],
            "./fixtures/cli-cancellation.ts",
          );
          expect(cancelled.code).toBe(130);
          expect(cancelled.output.trim()).toBe("Cancelled. No changes made.");
          expect(cancelled.error).toBe("");
          expect(yield* fs.readFileString(state)).toBe(before);

          const list = ["skills", "list"];
          const listed = yield* runCli(project, list);
          expect(listed.code).toBe(0);
          expect(listed.error).toBe("");
          expect(listed.output).toMatch(/alpha +Copied +Current/);
          const notice = "Updated the registered location of this project.";
          expect(listed.output.split(notice)).toHaveLength(2);
          const saved = yield* fs.readFileString(state);
          expect(saved).not.toBe(before);
          const restarted = yield* runCli(project, list);
          expect(restarted.code).toBe(0);
          expect(restarted.error).toBe("");
          expect(restarted.output).not.toContain(notice);
          expect(yield* fs.readFileString(state)).toBe(saved);
        }),
      ),
    { timeout: 20_000 },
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
          ["registry", "register", fixture.sourceRoot],
          "./fixtures/cli-cancellation.ts",
        );
        expect(result.code).toBe(130);
        expect(result.output.trim()).toBe("Cancelled. No changes made.");
        expect(result.error).toBe("");
        expect(yield* fs.exists(fixture.lockfilePath)).toBe(false);
      }),
    ),
  );
});
