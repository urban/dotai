import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { Registry } from "../src/internal/registry/Registry.js";
import { RegistryError } from "../src/internal/registry/RegistryError.js";
import { ProjectContextStatus } from "../src/internal/project-context/ProjectContextStatus.js";
import { ProjectContextSync } from "../src/internal/project-context/ProjectContextSync.js";
import {
  nodeCoreLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit.js";
const withContext = <A, E, R>(
  fixture: import("./dotai-test-kit.js").DotaiFixturePaths,
  effect: Effect.Effect<A, E, R>,
) =>
  Effect.scoped(
    makeDotaiTestLayer(fixture).pipe(
      Layer.build,
      Effect.flatMap((context) => Effect.provideContext(effect, context)),
    ),
  );
layer(nodeCoreLayer)("context v2 local status", (platformIt) => {
  platformIt.effect("reports empty context without creating state", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeDotaiFixturePaths("context-status-empty-");
      const before = yield* fs.readDirectory(fixture.projectRoot);
      const report = yield* withContext(
        fixture,
        Effect.scoped(
          Effect.gen(function* () {
            return yield* (yield* ProjectContextStatus).inspect({
              invocationWorkingDirectory: fixture.projectRoot,
            });
          }),
        ),
      );
      expect(report.registry._tag).toBe("Empty");
      expect(report.toolboxes).toEqual([]);
      expect(yield* fs.readDirectory(fixture.projectRoot)).toEqual(before);
    }),
  );
  platformIt.effect(
    "distinguishes current, local drift, and missing toolboxes without rewriting v2 ownership",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-status-health-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
          name: "alpha",
          description: "Alpha",
        });
        yield* writeSkillFixture(fixture.sourceRoot, "beta", { name: "beta", description: "Beta" });
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const sync = yield* ProjectContextSync;
              const status = yield* ProjectContextStatus;
              yield* (yield* sync.preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                catalog: { kind: "source", source: fixture.sourceRoot },
                mode: "add",
              })).apply(["alpha", "beta"]);
              const root = path.join(fixture.projectRoot, ".agents", "context");
              const before = yield* fs.readFileString(path.join(root, "project-skills.json"));
              expect(
                (yield* status.inspect({
                  invocationWorkingDirectory: fixture.projectRoot,
                })).toolboxes.map((item) => item._tag),
              ).toEqual(["Current", "Current"]);
              yield* fs.writeFileString(
                path.join(root, "project-skills", "alpha", "local-edit"),
                "user bytes",
              );
              yield* fs.remove(path.join(root, "project-skills", "beta"), { recursive: true });
              expect(
                (yield* status.inspect({
                  invocationWorkingDirectory: fixture.projectRoot,
                })).toolboxes.map((item) => item._tag),
              ).toEqual(["Drifted", "Missing"]);
              expect(yield* fs.readFileString(path.join(root, "project-skills.json"))).toBe(before);
            }),
          ),
        );
      }),
  );
  platformIt.effect(
    "rejects unsupported manifests and malformed route ownership without rewriting them",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-status-invalid-");
        const root = path.join(fixture.projectRoot, ".agents", "context");
        yield* fs.makeDirectory(root, { recursive: true });
        const manifest = path.join(root, "project-skills.json");
        yield* fs.writeFileString(manifest, '{"version":1,"skills":[]}');
        const failure = yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              return yield* (yield* ProjectContextStatus).inspect({
                invocationWorkingDirectory: fixture.projectRoot,
              });
            }),
          ),
        ).pipe(Effect.flip);
        expect(failure.reason).toContain("Only context v2");
        expect(yield* fs.readFileString(manifest)).toBe('{"version":1,"skills":[]}');
        yield* fs.remove(manifest);
        const routing = path.join(fixture.projectRoot, "AGENTS.md");
        const malformed = "Unmanaged text\n<!-- dotai context start -->\n";
        yield* fs.writeFileString(routing, malformed);
        const routingFailure = yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              return yield* (yield* ProjectContextStatus).inspect({
                invocationWorkingDirectory: fixture.projectRoot,
              });
            }),
          ),
        ).pipe(Effect.flip);
        expect(routingFailure.reason).toContain("malformed");
        expect(yield* fs.readFileString(routing)).toBe(malformed);
      }),
  );
  platformIt.effect(
    "reports corrupt registry authority as unavailable rather than retiring valid context",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-status-central-invalid-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
          name: "alpha",
          description: "Alpha",
        });
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const registry = yield* Registry;
              const sync = yield* ProjectContextSync;
              const options = { invocationWorkingDirectory: fixture.projectRoot };
              yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
              yield* (yield* sync.preflight({
                ...options,
                mode: "add",
                catalog: { kind: "registry" },
              })).apply(["alpha"]);
              const ownership = path.join(
                fixture.projectRoot,
                ".agents",
                "context",
                "project-skills.json",
              );
              const before = yield* fs.readFileString(ownership);
              const invalid = Registry.of({
                ...registry,
                status: () =>
                  Effect.fail(RegistryError.make({ reason: "Unsupported central authority" })),
              });
              const context = yield* Layer.fresh(ProjectContextStatus.layer).pipe(
                Layer.provide(Layer.succeed(Registry, invalid)),
                Layer.build,
              );
              const report = yield* Effect.provideContext(
                Effect.gen(function* () {
                  return yield* (yield* ProjectContextStatus).inspect(options);
                }),
                context,
              );
              expect(report.sources[0]?.state).toBe("unavailable");
              expect(report.toolboxes[0]?._tag).toBe("Current");
              expect(report.synchronization.state).toBe("unknown");
              expect(yield* fs.readFileString(ownership)).toBe(before);
            }),
          ),
        );
      }),
  );
});
