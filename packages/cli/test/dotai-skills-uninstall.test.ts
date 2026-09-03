import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { describe, expect, layer } from "@effect/vitest";

import { runDotaiCli } from "../src/cli/commands/root";
import { LockfileWriteError } from "../src/skills/Lockfile";
import { LockfileStore } from "../src/skills/LockfileStore";
import { MutationExecutionError } from "../src/skills/Mutation";
import { MutationExecutor } from "../src/skills/MutationExecutor";
import {
  renderUninstallWorkflowFailure,
  renderUninstallWorkflowResult,
} from "../src/cli/SkillsOutput";
import { SkillWorkflows } from "../src/skills/SkillWorkflows";
type DotaiLockfile = import("../src/skills/Lockfile").DotaiLockfile;
type ResolvedTarget = import("../src/skills/SkillTarget").ResolvedTarget;
import {
  bunCliTestLayer,
  bunCommandLayer,
  bunCoreLayer,
  decodeJson,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  makePromptTerminalLayer,
  promptInput,
  writeSkillFixture,
} from "./dotai-test-kit";

describe("dotai skills uninstall", () => {
  layer(bunCoreLayer)("Bun platform", (platformIt) => {
    platformIt.effect(
      "blocks uninstall when installed dependents still require the skill and preserves bytes on disk",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-uninstall-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            name: "beta",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: ["beta"],
            description: "Alpha skill description",
            name: "alpha",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "gamma-skill", {
            dependencies: ["beta"],
            description: "Gamma skill description",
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

          const alphaManifestPath = path.join(
            fixturePaths.projectRoot,
            ".agents",
            "skills",
            "alpha",
            "SKILL.md",
          );
          const betaManifestPath = path.join(
            fixturePaths.projectRoot,
            ".agents",
            "skills",
            "beta",
            "SKILL.md",
          );
          const alphaManifestBefore = yield* fileSystem.readFileString(alphaManifestPath, "utf8");
          const betaManifestBefore = yield* fileSystem.readFileString(betaManifestPath, "utf8");
          const lockfileBefore = yield* fileSystem.readFileString(
            fixturePaths.lockfilePath,
            "utf8",
          );

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;
                const result = yield* workflows.uninstall({
                  global: false,
                  requestedSkillName: "beta",
                });
                const rendered = renderUninstallWorkflowResult(result);

                expect(rendered).toContain("Uninstall blocked");
                expect(rendered).toContain("Requested skill:");
                expect(rendered).toContain("- beta");
                expect(rendered).toContain("Blocking skills:");
                expect(rendered).toContain("- alpha");
                expect(rendered).toContain("- gamma");
                expect(rendered).toContain("No files or lock file were changed.");
              }),
            ),
          );

          expect(yield* fileSystem.exists(alphaManifestPath)).toBe(true);
          expect(yield* fileSystem.exists(betaManifestPath)).toBe(true);
          expect(yield* fileSystem.readFileString(alphaManifestPath, "utf8")).toBe(
            alphaManifestBefore,
          );
          expect(yield* fileSystem.readFileString(betaManifestPath, "utf8")).toBe(
            betaManifestBefore,
          );
          expect(yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8")).toBe(
            lockfileBefore,
          );
        }),
    );

    platformIt.effect(
      "routes the remove alias through uninstall and reports the exact blocker set",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-uninstall-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            name: "beta",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: ["beta"],
            description: "Alpha skill description",
            name: "alpha",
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
              }),
            ),
          );

          const lockfileBefore = yield* fileSystem.readFileString(
            fixturePaths.lockfilePath,
            "utf8",
          );

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const output: Array<string> = [];
                const originalConsoleLog = console.log;

                console.log = (...args: ReadonlyArray<unknown>) => {
                  output.push(args.map((value) => String(value)).join(" "));
                };

                try {
                  yield* runDotaiCli(["skills", "remove", "beta"]);
                } finally {
                  console.log = originalConsoleLog;
                }

                const rendered = output.join("\n");

                expect(rendered).toContain("Uninstall blocked");
                expect(rendered).toContain("- beta");
                expect(rendered).toContain("- alpha");
                expect(rendered).toContain("No files or lock file were changed.");
              }),
            ),
          );

          expect(yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8")).toBe(
            lockfileBefore,
          );
          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "beta", "SKILL.md"),
            ),
          ).toBe(true);
        }),
    );

    platformIt.effect(
      "prompts from operator-visible installed skills when uninstall is invoked without a skill name",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-uninstall-");
          const terminalOutput: Array<string> = [];

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            name: "beta",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: ["beta", "hidden-helper"],
            description: "Alpha skill description",
            name: "alpha",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "hidden-skill", {
            description: "Hidden helper skill",
            internal: true,
            name: "hidden-helper",
          });

          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(
              Layer.provideMerge(
                Layer.mergeAll(
                  bunCliTestLayer,
                  makePromptTerminalLayer([promptInput.enter()], terminalOutput),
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
              }),
            ),
          );

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const output: Array<string> = [];
                const originalConsoleLog = console.log;

                console.log = (...args: ReadonlyArray<unknown>) => {
                  output.push(args.map((value) => String(value)).join(" "));
                };

                try {
                  yield* runDotaiCli(["skills", "uninstall"]);
                } finally {
                  console.log = originalConsoleLog;
                }

                const rendered = output.join("\n");
                const prompted = terminalOutput.join("");

                expect(prompted).toContain("Select a skill to uninstall:");
                expect(prompted).toContain("alpha");
                expect(prompted).toContain("beta");
                expect(prompted).not.toContain("hidden-helper");
                expect(rendered).toContain("Removed skills");
                expect(rendered).toContain("Removed:");
                expect(rendered).toContain("- alpha");
              }),
            ),
          );

          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "alpha", "SKILL.md"),
            ),
          ).toBe(false);
          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "beta", "SKILL.md"),
            ),
          ).toBe(true);
        }),
    );

    platformIt.effect(
      "removes an unblocked skill, refreshes lock relationships, and reports prune candidates",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-uninstall-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            name: "beta",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: ["beta"],
            description: "Alpha skill description",
            name: "alpha",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "gamma-skill", {
            dependencies: ["beta"],
            description: "Gamma skill description",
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

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                yield* workflows.uninstall({
                  global: false,
                  requestedSkillName: "alpha",
                });
              }),
            ),
          );

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;
                const result = yield* workflows.uninstall({
                  global: false,
                  requestedSkillName: "gamma",
                });
                const rendered = renderUninstallWorkflowResult(result);

                expect(rendered).toContain("Removed skills");
                expect(rendered).toContain("Removed:");
                expect(rendered).toContain("- gamma");
                expect(rendered).toContain("Prune candidates:");
                expect(rendered).toContain("- beta");
                expect(rendered).toContain("Lock file updated.");
              }),
            ),
          );

          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "alpha", "SKILL.md"),
            ),
          ).toBe(false);
          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "gamma"),
            ),
          ).toBe(false);
          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "beta", "SKILL.md"),
            ),
          ).toBe(true);

          const lockfile = yield* decodeJson(
            yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8"),
          );

          expect(lockfile).toEqual({
            skills: {
              beta: {
                implicit: true,
                requiredBy: [],
                source: {
                  _tag: "LocalSource",
                  filepath: fixturePaths.sourceRoot,
                },
              },
            },
            version: 1,
          });
        }),
    );

    platformIt.effect(
      "restores the removed skill when lock persistence fails during uninstall",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-uninstall-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            name: "beta",
          });

          const baseRuntime = ManagedRuntime.make(makeDotaiTestLayer(fixturePaths));

          yield* Effect.promise(() =>
            baseRuntime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["beta"],
                  source: fixturePaths.sourceRoot,
                });
              }),
            ),
          );

          const lockfileBeforeText = yield* fileSystem.readFileString(
            fixturePaths.lockfilePath,
            "utf8",
          );
          const betaManifestPath = path.join(
            fixturePaths.projectRoot,
            ".agents",
            "skills",
            "beta",
            "SKILL.md",
          );
          const installedSkillBefore = yield* fileSystem.readFileString(betaManifestPath, "utf8");
          const target: ResolvedTarget = {
            lockfilePath: fixturePaths.lockfilePath,
            rootPath: fixturePaths.projectRoot,
            skillsPath: path.join(fixturePaths.projectRoot, ".agents", "skills"),
            stagingPath: path.join(fixturePaths.projectRoot, ".agents", ".dotai-stage"),
            targetKind: "local",
          };
          const lockfileBefore: DotaiLockfile = {
            skills: {
              beta: {
                requiredBy: [],
                source: {
                  _tag: "LocalSource",
                  filepath: fixturePaths.sourceRoot,
                },
              },
            },
            version: 1,
          };

          const failingLockfileStoreLayer = Layer.succeed(
            LockfileStore,
            LockfileStore.of({
              read: () => Effect.succeed(lockfileBefore),
              write: (lockfilePath) =>
                Effect.fail(
                  LockfileWriteError.make({
                    lockfilePath,
                    reason: "Injected lock write failure.",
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
                  .uninstall({
                    global: false,
                    requestedSkillName: "beta",
                  })
                  .pipe(
                    Effect.match({
                      onFailure: (error) =>
                        error._tag === "PlatformError"
                          ? error.reason.message
                          : renderUninstallWorkflowFailure(error, target),
                      onSuccess: () => "unexpected success",
                    }),
                  );
              }),
            ),
          );

          expect(rendered).toContain("Error: failed to write lock file");
          expect(rendered).toContain("Injected lock write failure.");
          expect(rendered).toContain(
            "Staged filesystem changes were rolled back. The previously committed state was restored.",
          );
          expect(yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8")).toBe(
            lockfileBeforeText,
          );
          expect(yield* fileSystem.readFileString(betaManifestPath, "utf8")).toBe(
            installedSkillBefore,
          );
        }),
    );

    platformIt.effect(
      "reports a no-mutation failure when uninstall staging fails before the commit boundary",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-uninstall-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            name: "beta",
          });

          const baseRuntime = ManagedRuntime.make(makeDotaiTestLayer(fixturePaths));

          yield* Effect.promise(() =>
            baseRuntime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["beta"],
                  source: fixturePaths.sourceRoot,
                });
              }),
            ),
          );

          const lockfileBeforeText = yield* fileSystem.readFileString(
            fixturePaths.lockfilePath,
            "utf8",
          );
          const betaManifestPath = path.join(
            fixturePaths.projectRoot,
            ".agents",
            "skills",
            "beta",
            "SKILL.md",
          );
          const installedSkillBefore = yield* fileSystem.readFileString(betaManifestPath, "utf8");
          const target: ResolvedTarget = {
            lockfilePath: fixturePaths.lockfilePath,
            rootPath: fixturePaths.projectRoot,
            skillsPath: path.join(fixturePaths.projectRoot, ".agents", "skills"),
            stagingPath: path.join(fixturePaths.projectRoot, ".agents", ".dotai-stage"),
            targetKind: "local",
          };

          const failingMutationExecutorLayer = Layer.succeed(
            MutationExecutor,
            MutationExecutor.of({
              commitStagedSkillRemoval: () => Effect.void,
              installSkill: () => Effect.void,
              removeSkill: () => Effect.void,
              rollbackStagedSkillRemoval: () => Effect.void,
              stageSkillRemoval: (_target, _skillName) =>
                Effect.fail(
                  MutationExecutionError.make({
                    path: betaManifestPath,
                    reason: "Injected rename failure.",
                  }),
                ),
            }),
          );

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
                  .uninstall({
                    global: false,
                    requestedSkillName: "beta",
                  })
                  .pipe(
                    Effect.match({
                      onFailure: (error) =>
                        error._tag === "PlatformError"
                          ? error.reason.message
                          : renderUninstallWorkflowFailure(error, target),
                      onSuccess: () => "unexpected success",
                    }),
                  );
              }),
            ),
          );

          expect(rendered).toContain("Error: failed to uninstall skill");
          expect(rendered).toContain("Injected rename failure.");
          expect(rendered).toContain("No files or lock file were changed.");
          expect(yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8")).toBe(
            lockfileBeforeText,
          );
          expect(yield* fileSystem.readFileString(betaManifestPath, "utf8")).toBe(
            installedSkillBefore,
          );
        }),
    );
  });
});
