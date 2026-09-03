import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";

import { ProjectContextSync } from "../src/project-context/ProjectContextSync";
import { decodeProjectContextRegistry } from "../src/project-context/ProjectContextRegistry";
import { bunCoreLayer, makeDotaiFixturePaths, makeDotaiTestLayer } from "./dotai-test-kit";

type DotaiFixturePaths = import("./dotai-test-kit").DotaiFixturePaths;

const writeProjectSkill = (options: {
  readonly description?: string;
  readonly executableContents?: string;
  readonly fixture: DotaiFixturePaths;
  readonly name: string;
  readonly nestedContents?: string;
}) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const skillRoot = path.join(options.fixture.sourceRoot, "skills", "engineering", options.name);
    const nestedRoot = path.join(skillRoot, "references", "nested");
    yield* fileSystem.makeDirectory(nestedRoot, { recursive: true });
    yield* fileSystem.writeFileString(
      path.join(skillRoot, "SKILL.md"),
      [
        "---",
        `name: ${options.name}`,
        `description: ${options.description ?? `${options.name} description`}`,
        "---",
        "",
        `# ${options.name}`,
        "",
      ].join("\n"),
    );
    yield* fileSystem.writeFileString(
      path.join(nestedRoot, "guide.txt"),
      options.nestedContents ?? "nested bytes",
    );
    if (options.executableContents !== undefined) {
      const scriptRoot = path.join(skillRoot, "scripts");
      const scriptPath = path.join(scriptRoot, "run.sh");
      yield* fileSystem.makeDirectory(scriptRoot, { recursive: true });
      yield* fileSystem.writeFileString(scriptPath, options.executableContents);
      yield* fileSystem.chmod(scriptPath, 0o755);
    }

    return skillRoot;
  });

const withSync = <A, E>(
  fixture: DotaiFixturePaths,
  effect: Effect.Effect<A, E, ProjectContextSync>,
) =>
  Effect.scoped(
    Layer.build(makeDotaiTestLayer(fixture)).pipe(
      Effect.flatMap((context) => Effect.provideContext(effect, context)),
    ),
  );

layer(bunCoreLayer)("project context synchronization", (platformIt) => {
  platformIt.effect("copies complete toolboxes and preserves owned state semantics", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeDotaiFixturePaths("dotai-context-sync-");
      const alphaSource = yield* writeProjectSkill({
        executableContents: "#!/bin/sh\nprintf alpha\n",
        fixture,
        name: "alpha",
      });
      yield* writeProjectSkill({ fixture, name: "retired", nestedContents: "retired snapshot" });
      yield* writeProjectSkill({ fixture, name: "removed" });
      yield* fileSystem.makeDirectory(path.join(alphaSource, ".private"), { recursive: true });
      yield* fileSystem.writeFileString(path.join(alphaSource, ".private", "secret.txt"), "secret");
      yield* fileSystem.writeFileString(path.join(alphaSource, ".ignored"), "ignored");
      const nativeAlpha = path.join(fixture.localSkillsRoot, "alpha", "native.txt");
      yield* fileSystem.makeDirectory(path.dirname(nativeAlpha), { recursive: true });
      yield* fileSystem.writeFileString(nativeAlpha, "native installation");

      yield* withSync(
        fixture,
        Effect.scoped(
          Effect.gen(function* () {
            const sync = yield* ProjectContextSync;
            const prepared = yield* sync.preflight({
              invocationWorkingDirectory: fixture.projectRoot,
              source: fixture.sourceRoot,
            });

            expect(prepared.currentSkills.map((skill) => skill.name)).toEqual([
              "alpha",
              "removed",
              "retired",
            ]);
            yield* prepared.apply(["alpha", "removed", "retired"]);
          }),
        ),
      );

      const contextRoot = path.join(fixture.projectRoot, ".agents", "context");
      const installedRoot = path.join(contextRoot, "project-skills");
      const alphaInstalled = path.join(installedRoot, "alpha");
      expect(
        yield* fileSystem.readFileString(
          path.join(alphaInstalled, "references", "nested", "guide.txt"),
        ),
      ).toBe("nested bytes");
      expect(yield* fileSystem.exists(path.join(alphaInstalled, ".private"))).toBe(false);
      expect(yield* fileSystem.exists(path.join(alphaInstalled, ".ignored"))).toBe(false);
      expect(
        (yield* fileSystem.stat(path.join(alphaInstalled, "scripts", "run.sh"))).mode & 0o111,
      ).not.toBe(0);

      const retiredInstalled = path.join(installedRoot, "retired");
      const retiredBefore = yield* fileSystem.readFile(path.join(retiredInstalled, "SKILL.md"));
      const unrelatedPath = path.join(contextRoot, "unrelated.txt");
      yield* fileSystem.writeFileString(unrelatedPath, "unmanaged");
      yield* fileSystem.writeFileString(path.join(alphaInstalled, "stale.txt"), "stale");
      yield* fileSystem.writeFileString(
        path.join(alphaSource, "references", "nested", "guide.txt"),
        "updated bytes",
      );
      yield* fileSystem.remove(path.join(fixture.sourceRoot, "skills", "engineering", "retired"), {
        recursive: true,
      });
      yield* fileSystem.remove(path.join(fixture.sourceRoot, "skills", "engineering", "removed"), {
        recursive: true,
      });

      yield* withSync(
        fixture,
        Effect.scoped(
          Effect.gen(function* () {
            const sync = yield* ProjectContextSync;
            const prepared = yield* sync.preflight({
              invocationWorkingDirectory: fixture.projectRoot,
              source: fixture.sourceRoot,
            });

            expect(prepared.retiredSkills.map((skill) => skill.name)).toEqual([
              "removed",
              "retired",
            ]);
            const plan = yield* prepared.plan(["alpha", "retired"]);
            expect(plan.steps.map((step) => [step._tag, step.skill.name])).toEqual([
              ["Replace", "alpha"],
              ["Delete", "removed"],
              ["RetainRetired", "retired"],
            ]);
            yield* prepared.apply(["alpha", "retired"]);
          }),
        ),
      );

      expect(
        yield* fileSystem.readFileString(
          path.join(alphaInstalled, "references", "nested", "guide.txt"),
        ),
      ).toBe("updated bytes");
      expect(yield* fileSystem.exists(path.join(alphaInstalled, "stale.txt"))).toBe(false);
      expect(yield* fileSystem.readFile(path.join(retiredInstalled, "SKILL.md"))).toEqual(
        retiredBefore,
      );
      expect(yield* fileSystem.exists(path.join(installedRoot, "removed"))).toBe(false);
      expect(yield* fileSystem.readFileString(unrelatedPath)).toBe("unmanaged");
      expect(yield* fileSystem.readFileString(nativeAlpha)).toBe("native installation");

      const registryPath = path.join(contextRoot, "project-skills.json");
      const registryText = yield* fileSystem.readFileString(registryPath);
      const registry = yield* decodeProjectContextRegistry(registryText);
      expect(registry.skills.map((skill) => skill.name)).toEqual(["alpha", "retired"]);
      expect(registryText.endsWith("\n")).toBe(true);
      expect(
        yield* fileSystem.readFileString(path.join(fixture.projectRoot, "AGENTS.md")),
      ).toContain("./.agents/context/project-skills/retired/SKILL.md");
    }),
  );

  platformIt.effect("rejects source symlinks and unmanaged collisions before mutation", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeDotaiFixturePaths("dotai-context-preflight-");
      const alphaSource = yield* writeProjectSkill({ fixture, name: "alpha" });
      const linkedPath = path.join(alphaSource, "linked.txt");
      yield* fileSystem.symlink(path.join(alphaSource, "SKILL.md"), linkedPath);

      const symlinkFailure = yield* withSync(
        fixture,
        Effect.scoped(
          Effect.gen(function* () {
            const sync = yield* ProjectContextSync;
            return yield* sync.preflight({
              invocationWorkingDirectory: fixture.projectRoot,
              source: fixture.sourceRoot,
            });
          }),
        ).pipe(Effect.flip),
      );
      expect(symlinkFailure.reason).toContain("Symbolic links");
      expect(yield* fileSystem.exists(path.join(fixture.projectRoot, ".agents", "context"))).toBe(
        false,
      );

      yield* fileSystem.remove(linkedPath);
      const collision = path.join(
        fixture.projectRoot,
        ".agents",
        "context",
        "project-skills",
        "alpha",
      );
      yield* fileSystem.makeDirectory(collision, { recursive: true });
      const collisionFailure = yield* withSync(
        fixture,
        Effect.scoped(
          Effect.gen(function* () {
            const sync = yield* ProjectContextSync;
            return yield* sync.preflight({
              invocationWorkingDirectory: fixture.projectRoot,
              source: fixture.sourceRoot,
            });
          }),
        ).pipe(Effect.flip),
      );
      expect(collisionFailure.reason).toContain("Unmanaged destination collision");
      expect(
        yield* fileSystem.exists(
          path.join(fixture.projectRoot, ".agents", "context", "project-skills.json"),
        ),
      ).toBe(false);
    }),
  );

  platformIt.effect("reports partial state when application fails after body writes", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeDotaiFixturePaths("dotai-context-partial-");
      yield* writeProjectSkill({ fixture, name: "alpha" });

      const failure = yield* withSync(
        fixture,
        Effect.scoped(
          Effect.gen(function* () {
            const sync = yield* ProjectContextSync;
            const prepared = yield* sync.preflight({
              invocationWorkingDirectory: fixture.projectRoot,
              source: fixture.sourceRoot,
            });
            yield* fileSystem.makeDirectory(prepared.target.routingPath);

            return yield* prepared.apply(["alpha"]);
          }),
        ).pipe(Effect.flip),
      );

      expect(failure._tag).toBe("ProjectContextApplicationError");
      if (failure._tag !== "ProjectContextApplicationError") {
        return;
      }
      expect(failure.operation).toBe("write routing");
      expect(failure.partialState).toBe(true);
      expect(
        yield* fileSystem.exists(
          path.join(
            fixture.projectRoot,
            ".agents",
            "context",
            "project-skills",
            "alpha",
            "SKILL.md",
          ),
        ),
      ).toBe(true);
      expect(
        yield* fileSystem.exists(
          path.join(fixture.projectRoot, ".agents", "context", "project-skills.json"),
        ),
      ).toBe(false);
    }),
  );
});
