import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { describe, expect, layer } from "@effect/vitest";

import { runDotaiCli } from "../src/cli/commands/root";
import { LockfileWriteError } from "../src/skills/Lockfile";
import { LockfileStore } from "../src/skills/LockfileStore";
import { MutationExecutionError } from "../src/skills/Mutation";
import { MutationExecutor } from "../src/skills/MutationExecutor";
import { renderUpdateWorkflowFailure, renderUpdateWorkflowResult } from "../src/cli/SkillsOutput";
import { SkillWorkflows } from "../src/skills/SkillWorkflows";
import {
  bunCliTestLayer,
  bunCommandLayer,
  bunCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  makePromptTerminalLayer,
  promptInput,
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
      "refreshes only the requested root plus affected dependencies when invoked selectively",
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

          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );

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
                const output: Array<string> = [];
                const originalConsoleLog = console.log;

                console.log = (...args: ReadonlyArray<unknown>) => {
                  output.push(args.map((value) => String(value)).join(" "));
                };

                try {
                  yield* runDotaiCli(["skills", "update", "alpha"]);
                } finally {
                  console.log = originalConsoleLog;
                }

                const rendered = output.join("\n");

                expect(rendered).toContain("Updated skills");
                expect(rendered).toContain("Updated roots:");
                expect(rendered).toContain("- alpha");
                expect(rendered).toContain("Dependencies updated:");
                expect(rendered).toContain("- beta");
                expect(rendered).not.toContain("- gamma");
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
            "gamma-v1\n",
          );
        }),
    );

    platformIt.effect(
      "prompts only direct operator-visible installed skills when update is invoked without a skill name",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-update-");
          const terminalOutput: Array<string> = [];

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
          yield* writeSkillFixture(fixturePaths.sourceRoot, "hidden-skill", {
            description: "Hidden helper skill",
            extraFiles: {
              "version.txt": "hidden-v1\n",
            },
            internal: true,
            name: "hidden-helper",
          });

          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(
              Layer.provideMerge(
                Layer.mergeAll(
                  bunCliTestLayer,
                  makePromptTerminalLayer(
                    [promptInput.down(), promptInput.enter()],
                    terminalOutput,
                  ),
                ),
              ),
            ),
          );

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
            dependencies: ["beta", "hidden-helper"],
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
          yield* writeSkillFixture(fixturePaths.sourceRoot, "hidden-skill", {
            description: "Hidden helper skill updated",
            extraFiles: {
              "version.txt": "hidden-v2\n",
            },
            internal: true,
            name: "hidden-helper",
          });

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const output: Array<string> = [];
                const originalConsoleLog = console.log;

                console.log = (...args: ReadonlyArray<unknown>) => {
                  output.push(args.map((value) => String(value)).join(" "));
                };

                try {
                  yield* runDotaiCli(["skills", "update"]);
                } finally {
                  console.log = originalConsoleLog;
                }

                const rendered = output.join("\n");
                const prompted = terminalOutput.join("");

                expect(prompted).toContain("Select a skill to update:");
                expect(prompted).toContain("alpha");
                expect(prompted).toContain("gamma");
                expect(prompted).not.toContain("beta");
                expect(prompted).not.toContain("hidden-helper");
                expect(rendered).toContain("Updated skills");
                expect(rendered).toContain("Updated roots:");
                expect(rendered).toContain("- gamma");
                expect(rendered).not.toContain("- alpha");
              }),
            ),
          );

          expect(yield* fileSystem.readFileString(fixturePaths.alphaVersionPath, "utf8")).toBe(
            "alpha-v1\n",
          );
          expect(yield* fileSystem.readFileString(fixturePaths.betaVersionPath, "utf8")).toBe(
            "beta-v1\n",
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
