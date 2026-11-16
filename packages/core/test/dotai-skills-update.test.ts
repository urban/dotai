import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { describe, expect, layer } from "@effect/vitest";

import { LockfileWriteError } from "../src/internal/skills/Lockfile";
import { LockfileStore } from "../src/internal/skills/LockfileStore";
import { MutationExecutionError } from "../src/internal/skills/Mutation";
import { MutationExecutor } from "../src/internal/skills/MutationExecutor";
import { renderUpdateWorkflowFailure, renderUpdateWorkflowResult } from "./legacy-output";
import { SkillWorkflows } from "../src/internal/skills/SkillWorkflows";
import {
  bunCoreLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit";

describe("dotai skills update", () => {
  layer(bunCoreLayer)("Bun platform", (platformIt) => {
    platformIt.effect(
      "refreshes all direct installs from recorded provenance and updates affected dependencies",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-update-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            extraFiles: {
              "version.txt": "beta-v1\n",
            },
            name: "beta",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: ["beta"],
            description: "Alpha skill description",
            extraFiles: {
              "version.txt": "alpha-v1\n",
            },
            name: "alpha",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "gamma-skill", {
            description: "Gamma skill description",
            extraFiles: {
              "version.txt": "gamma-v1\n",
            },
            name: "gamma",
          });

          const runtime = ManagedRuntime.make(makeDotaiTestLayer(fixturePaths));

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["alpha"],
                  source: fixturePaths.sourceRoot,
                });
                yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["gamma"],
                  source: fixturePaths.sourceRoot,
                });
              }),
            ),
          );

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description updated",
            extraFiles: {
              "version.txt": "beta-v2\n",
            },
            name: "beta",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: ["beta"],
            description: "Alpha skill description updated",
            extraFiles: {
              "version.txt": "alpha-v2\n",
            },
            name: "alpha",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "gamma-skill", {
            description: "Gamma skill description updated",
            extraFiles: {
              "version.txt": "gamma-v2\n",
            },
            name: "gamma",
          });

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;
                const result = yield* workflows.update({
                  global: false,
                });
                const rendered = renderUpdateWorkflowResult(result);

                expect(rendered).toContain("Updated skills");
                expect(rendered).toContain("Updated roots:");
                expect(rendered).toContain("- alpha");
                expect(rendered).toContain("- gamma");
                expect(rendered).toContain("Dependencies updated:");
                expect(rendered).toContain("- beta");
                expect(rendered).toContain(`Lock file: ${fixturePaths.lockfilePath}`);
              }),
            ),
          );

          expect(yield* fileSystem.readFileString(fixturePaths.alphaVersionPath, "utf8")).toBe(
            "alpha-v2\n",
          );
          expect(yield* fileSystem.readFileString(fixturePaths.betaVersionPath, "utf8")).toBe(
            "beta-v2\n",
          );
          expect(yield* fileSystem.readFileString(fixturePaths.gammaVersionPath, "utf8")).toBe(
            "gamma-v2\n",
          );
        }),
    );

    platformIt.effect(
      "fails with explicit skill and source context when a recorded source can no longer be refreshed",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-update-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            description: "Alpha skill description",
            extraFiles: {
              "version.txt": "alpha-v1\n",
            },
            name: "alpha",
          });

          const runtime = ManagedRuntime.make(makeDotaiTestLayer(fixturePaths));

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["alpha"],
                  source: fixturePaths.sourceRoot,
                });
              }),
            ),
          );

          const installedSkillBefore = yield* fileSystem.readFileString(
            fixturePaths.alphaVersionPath,
            "utf8",
          );
          const lockfileBefore = yield* fileSystem.readFileString(
            fixturePaths.lockfilePath,
            "utf8",
          );

          yield* fileSystem.remove(fixturePaths.sourceRoot, {
            force: true,
            recursive: true,
          });

          const rendered = yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                return yield* workflows
                  .update({
                    global: false,
                    requestedSkillName: "alpha",
                  })
                  .pipe(
                    Effect.match({
                      onFailure: (error) =>
                        error._tag === "PlatformError"
                          ? error.reason.message
                          : renderUpdateWorkflowFailure(error, {
                              global: false,
                              requestedSkillName: "alpha",
                            }),
                      onSuccess: () => "unexpected success",
                    }),
                  );
              }),
            ),
          );

          expect(rendered).toContain("Error: failed to refresh recorded source");
          expect(rendered).toContain(`Source: ${fixturePaths.sourceRoot}`);
          expect(rendered).toContain("Skill: alpha");
          expect(rendered).toContain("No files or lock file were changed.");
          expect(yield* fileSystem.exists(fixturePaths.alphaVersionPath)).toBe(true);
          expect(yield* fileSystem.readFileString(fixturePaths.alphaVersionPath, "utf8")).toBe(
            installedSkillBefore,
          );
          expect(yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8")).toBe(
            lockfileBefore,
          );
        }),
    );

    platformIt.effect(
      "rolls back staged updates when a refreshed skill copy fails after prior removals",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-update-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            extraFiles: {
              "version.txt": "beta-v1\n",
            },
            name: "beta",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: ["beta"],
            description: "Alpha skill description",
            extraFiles: {
              "version.txt": "alpha-v1\n",
            },
            name: "alpha",
          });

          const baseRuntime = ManagedRuntime.make(makeDotaiTestLayer(fixturePaths));

          yield* Effect.promise(() =>
            baseRuntime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["alpha"],
                  source: fixturePaths.sourceRoot,
                });
              }),
            ),
          );

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description updated",
            extraFiles: {
              "version.txt": "beta-v2\n",
            },
            name: "beta",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: ["beta"],
            description: "Alpha skill description updated",
            extraFiles: {
              "version.txt": "alpha-v2\n",
            },
            name: "alpha",
          });

          const lockfileBefore = yield* fileSystem.readFileString(
            fixturePaths.lockfilePath,
            "utf8",
          );
          const alphaBefore = yield* fileSystem.readFileString(
            fixturePaths.alphaVersionPath,
            "utf8",
          );
          const betaBefore = yield* fileSystem.readFileString(fixturePaths.betaVersionPath, "utf8");

          const failingMutationExecutorLayer = Layer.effect(
            MutationExecutor,
            Effect.gen(function* () {
              const mutationExecutor = yield* MutationExecutor;

              return MutationExecutor.of({
                ...mutationExecutor,
                installSkill: (target, skill) =>
                  skill.skillName === "alpha"
                    ? Effect.fail(
                        MutationExecutionError.make({
                          path: path.join(target.skillsPath, skill.skillName),
                          reason: "Injected copy failure.",
                        }),
                      )
                    : mutationExecutor.installSkill(target, skill),
              });
            }),
          ).pipe(Layer.provide(MutationExecutor.layer), Layer.provide(bunCoreLayer));

          const failingRuntime = ManagedRuntime.make(
            makeDotaiTestLayer(fixturePaths, {
              mutationExecutorLayer: failingMutationExecutorLayer,
            }),
          );

          const rendered = yield* Effect.promise(() =>
            failingRuntime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                return yield* workflows
                  .update({
                    global: false,
                    requestedSkillName: "alpha",
                  })
                  .pipe(
                    Effect.match({
                      onFailure: (error) =>
                        error._tag === "PlatformError"
                          ? error.reason.message
                          : renderUpdateWorkflowFailure(error, {
                              global: false,
                              requestedSkillName: "alpha",
                            }),
                      onSuccess: () => "unexpected success",
                    }),
                  );
              }),
            ),
          );

          expect(rendered).toContain("Error: failed to refresh installed skill");
          expect(rendered).toContain("Injected copy failure.");
          expect(rendered).toContain(
            "Staged filesystem changes were rolled back. The previously committed state was restored.",
          );
          expect(yield* fileSystem.readFileString(fixturePaths.alphaVersionPath, "utf8")).toBe(
            alphaBefore,
          );
          expect(yield* fileSystem.readFileString(fixturePaths.betaVersionPath, "utf8")).toBe(
            betaBefore,
          );
          expect(yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8")).toBe(
            lockfileBefore,
          );
        }),
    );

    platformIt.effect(
      "rolls back staged updates when lock persistence fails after refreshed files were installed",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-update-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            description: "Alpha skill description",
            extraFiles: {
              "version.txt": "alpha-v1\n",
            },
            name: "alpha",
          });

          const baseRuntime = ManagedRuntime.make(makeDotaiTestLayer(fixturePaths));

          yield* Effect.promise(() =>
            baseRuntime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["alpha"],
                  source: fixturePaths.sourceRoot,
                });
              }),
            ),
          );

          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            description: "Alpha skill description updated",
            extraFiles: {
              "version.txt": "alpha-v2\n",
            },
            name: "alpha",
          });

          const lockfileBefore = yield* fileSystem.readFileString(
            fixturePaths.lockfilePath,
            "utf8",
          );
          const alphaBefore = yield* fileSystem.readFileString(
            fixturePaths.alphaVersionPath,
            "utf8",
          );

          const failingLockfileStoreLayer = Layer.succeed(
            LockfileStore,
            LockfileStore.of({
              read: () =>
                Effect.succeed({
                  skills: {
                    alpha: {
                      requiredBy: [],
                      source: {
                        _tag: "LocalSource",
                        filepath: fixturePaths.sourceRoot,
                      },
                    },
                  },
                  version: 1,
                }),
              write: (lockfilePath) =>
                Effect.fail(
                  LockfileWriteError.make({
                    lockfilePath,
                    reason: "Injected update lock write failure.",
                  }),
                ),
            }),
          );

          const failingRuntime = ManagedRuntime.make(
            makeDotaiTestLayer(fixturePaths, {
              lockfileStoreLayer: failingLockfileStoreLayer,
            }),
          );

          const rendered = yield* Effect.promise(() =>
            failingRuntime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                return yield* workflows
                  .update({
                    global: false,
                    requestedSkillName: "alpha",
                  })
                  .pipe(
                    Effect.match({
                      onFailure: (error) =>
                        error._tag === "PlatformError"
                          ? error.reason.message
                          : renderUpdateWorkflowFailure(error, {
                              global: false,
                              requestedSkillName: "alpha",
                            }),
                      onSuccess: () => "unexpected success",
                    }),
                  );
              }),
            ),
          );

          expect(rendered).toContain("Error: failed to write lock file");
          expect(rendered).toContain("Injected update lock write failure.");
          expect(rendered).toContain(
            "Staged filesystem changes were rolled back. The previously committed state was restored.",
          );
          expect(yield* fileSystem.readFileString(fixturePaths.alphaVersionPath, "utf8")).toBe(
            alphaBefore,
          );
          expect(yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8")).toBe(
            lockfileBefore,
          );
        }),
    );
  });
});
