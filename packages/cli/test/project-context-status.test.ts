import { Effect, FileSystem, Layer, Path } from "effect";
import { expect, layer } from "@effect/vitest";

import { ProjectContextStatus } from "../src/project-context/ProjectContextStatus";
import { ProjectContextSync } from "../src/project-context/ProjectContextSync";
import {
  bunCoreLayer,
  initializeGitRepository,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit";

type DotaiFixturePaths = import("./dotai-test-kit").DotaiFixturePaths;

const inspect = (fixture: DotaiFixturePaths) =>
  Effect.scoped(
    Layer.build(makeDotaiTestLayer(fixture)).pipe(
      Effect.flatMap((context) =>
        Effect.provideContext(
          Effect.scoped(
            Effect.gen(function* () {
              const status = yield* ProjectContextStatus;
              return yield* status.inspect({ invocationWorkingDirectory: fixture.projectRoot });
            }),
          ),
          context,
        ),
      ),
    ),
  );

const synchronize = (fixture: DotaiFixturePaths, desiredSkillNames: ReadonlyArray<string>) =>
  Effect.scoped(
    Layer.build(makeDotaiTestLayer(fixture)).pipe(
      Effect.flatMap((context) =>
        Effect.provideContext(
          Effect.scoped(
            Effect.gen(function* () {
              const sync = yield* ProjectContextSync;
              const prepared = yield* sync.preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                source: fixture.sourceRoot,
              });
              return yield* prepared.apply(desiredSkillNames);
            }),
          ),
          context,
        ),
      ),
    ),
  );

layer(bunCoreLayer)("ProjectContextStatus", (platformIt) => {
  platformIt.effect(
    "reports a missing registry as valid empty project context without mutation",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const fixture = yield* makeDotaiFixturePaths("dotai-context-status-empty-");
        const before = yield* fileSystem.readDirectory(fixture.projectRoot);

        const report = yield* inspect(fixture);

        expect(report.registry._tag).toBe("Empty");
        expect(report.source._tag).toBe("NotRecorded");
        expect(report.toolboxes).toEqual([]);
        expect(report.routing._tag).toBe("Current");
        expect(report.synchronization._tag).toBe("Synchronized");
        expect(yield* fileSystem.readDirectory(fixture.projectRoot)).toEqual(before);
      }),
  );

  platformIt.effect(
    "reports current, retired, drifted, and source-unavailable state while preserving local health",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("dotai-context-status-health-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
          description: "Alpha description",
          name: "alpha",
        });
        yield* writeSkillFixture(fixture.sourceRoot, "beta", {
          description: "Beta description",
          name: "beta",
        });
        yield* synchronize(fixture, ["alpha", "beta"]);

        const healthy = yield* inspect(fixture);
        expect(healthy.managedCurrent).toEqual(["alpha", "beta"]);
        expect(healthy.managedRetired).toEqual([]);
        expect(healthy.toolboxes.map((toolbox) => toolbox._tag)).toEqual(["Current", "Current"]);
        expect(healthy.synchronization._tag).toBe("Synchronized");

        const sourceChangePath = path.join(fixture.sourceRoot, "alpha", "source-change.txt");
        yield* fileSystem.writeFileString(sourceChangePath, "changed at source");
        const sourceDrift = yield* inspect(fixture);
        expect(sourceDrift.sourceDrift).toEqual(["alpha"]);
        expect(sourceDrift.synchronization._tag).toBe("OutOfSync");
        yield* fileSystem.remove(sourceChangePath);

        yield* fileSystem.remove(path.join(fixture.sourceRoot, "beta"), { recursive: true });
        const retired = yield* inspect(fixture);
        expect(retired.managedCurrent).toEqual(["alpha"]);
        expect(retired.managedRetired).toEqual(["beta"]);

        yield* fileSystem.writeFileString(
          path.join(
            fixture.projectRoot,
            ".agents",
            "context",
            "project-skills",
            "alpha",
            "local.txt",
          ),
          "local drift",
        );
        const drifted = yield* inspect(fixture);
        expect(drifted.toolboxes.find((toolbox) => toolbox.name === "alpha")?._tag).toBe("Drifted");
        expect(drifted.synchronization._tag).toBe("OutOfSync");

        yield* fileSystem.remove(
          path.join(fixture.projectRoot, ".agents", "context", "project-skills", "beta"),
          { recursive: true },
        );
        const missing = yield* inspect(fixture);
        expect(missing.toolboxes.find((toolbox) => toolbox.name === "beta")?._tag).toBe("Missing");

        yield* fileSystem.remove(fixture.sourceRoot, { recursive: true });
        const unavailable = yield* inspect(fixture);
        expect(unavailable.registry._tag).toBe("Valid");
        expect(unavailable.source._tag).toBe("Unavailable");
        expect(unavailable.managedUnclassified).toEqual(["alpha", "beta"]);
        expect(unavailable.toolboxes.find((toolbox) => toolbox.name === "alpha")?._tag).toBe(
          "Drifted",
        );
        expect(unavailable.synchronization._tag).toBe("Unknown");
      }),
  );

  platformIt.effect(
    "reports malformed routing, unmanaged conflicts, and ignored managed paths as read-only status",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("dotai-context-status-advisory-");
        yield* fileSystem.writeFileString(
          path.join(fixture.projectRoot, ".gitignore"),
          "/.agents/\n",
        );
        yield* initializeGitRepository(fixture.projectRoot);
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
          description: "Alpha description",
          name: "alpha",
        });
        yield* synchronize(fixture, ["alpha"]);
        yield* writeSkillFixture(fixture.sourceRoot, "beta", {
          description: "Beta description",
          name: "beta",
        });
        yield* fileSystem.makeDirectory(
          path.join(fixture.projectRoot, ".agents", "context", "project-skills", "beta"),
          { recursive: true },
        );
        yield* fileSystem.writeFileString(
          path.join(fixture.projectRoot, "AGENTS.md"),
          "<!-- dotai context start -->\nmalformed\n",
        );
        const beforeRegistry = yield* fileSystem.readFileString(
          path.join(fixture.projectRoot, ".agents", "context", "project-skills.json"),
        );

        const report = yield* inspect(fixture);

        expect(report.routing._tag).toBe("Malformed");
        expect(report.conflicts).toEqual(["beta"]);
        expect(report.ignoredPaths).toEqual([
          ".agents/context/project-skills.json",
          ".agents/context/project-skills",
        ]);
        expect(report.synchronization._tag).toBe("OutOfSync");
        expect(
          yield* fileSystem.readFileString(
            path.join(fixture.projectRoot, ".agents", "context", "project-skills.json"),
          ),
        ).toBe(beforeRegistry);
      }),
  );

  platformIt.effect("reports an invalid registry without claiming or mutating its contents", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeDotaiFixturePaths("dotai-context-status-invalid-");
      const registryPath = path.join(
        fixture.projectRoot,
        ".agents",
        "context",
        "project-skills.json",
      );
      yield* fileSystem.makeDirectory(path.dirname(registryPath), { recursive: true });
      yield* fileSystem.writeFileString(registryPath, "{ invalid\n");

      const report = yield* inspect(fixture);

      expect(report.registry._tag).toBe("Invalid");
      expect(report.synchronization._tag).toBe("Unknown");
      expect(yield* fileSystem.readFileString(registryPath)).toBe("{ invalid\n");
    }),
  );
});
