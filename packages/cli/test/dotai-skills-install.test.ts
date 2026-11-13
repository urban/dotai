import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { describe, expect, layer } from "@effect/vitest";

import { runDotaiCli } from "../src/cli/commands/root";
import { LockfileWriteError } from "../src/skills/Lockfile";
import { LockfileStore } from "../src/skills/LockfileStore";
import { renderInstallWorkflowFailure, renderInstallWorkflowResult } from "../src/cli/SkillsOutput";
import { SkillWorkflows } from "../src/skills/SkillWorkflows";
type DotaiLockfile = import("../src/skills/Lockfile").DotaiLockfile;
import {
  bunCliTestLayer,
  bunCommandLayer,
  bunCoreLayer,
  createBareGitSkillSource,
  decodeJson,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  makePromptTerminalLayer,
  promptInput,
  writeSkillFixture,
} from "./dotai-test-kit";

const renderUnexpectedInstallFailure = (error: { readonly reason: { readonly message: string } }) =>
  error.reason.message;

describe("dotai skills install", () => {
  layer(bunCoreLayer)("Bun platform", (platformIt) => {
    platformIt.effect(
      "installs one direct skill from an explicit source and persists the first lock entry",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "skill-directory", {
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
                const result = yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["alpha"],
                  source: fixturePaths.sourceRoot,
                });
                const rendered = renderInstallWorkflowResult(result);

                expect(rendered).toContain("Installed skills");
                expect(rendered).toContain(`Source: ${fixturePaths.sourceRoot}`);
                expect(rendered).toContain("Directly installed:");
                expect(rendered).toContain("- alpha");
                expect(rendered).toContain(`Lock file: ${fixturePaths.lockfilePath}`);
                expect(rendered).toContain("Lock file updated.");
              }),
            ),
          );

          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "alpha", "SKILL.md"),
            ),
          ).toBe(true);

          const lockfile = yield* decodeJson(
            yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8"),
          );

          expect(lockfile).toEqual({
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
          });
          expect(lockfile).not.toHaveProperty("skills.alpha.implicit");
        }),
    );

    platformIt.effect("rolls back the copied skill when lock persistence fails", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");

        yield* writeSkillFixture(fixturePaths.sourceRoot, "skill-directory", {
          description: "Alpha skill description",
          name: "alpha",
        });

        const emptyLockfile: DotaiLockfile = {
          skills: {},
          version: 1,
        };

        const failingLockfileStoreLayer = Layer.succeed(
          LockfileStore,
          LockfileStore.of({
            read: () => Effect.succeed(emptyLockfile),
            write: (lockfilePath) =>
              Effect.fail(
                LockfileWriteError.make({
                  lockfilePath,
                  reason: "Injected lock write failure.",
                }),
              ),
          }),
        );

        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixturePaths, {
            lockfileStoreLayer: failingLockfileStoreLayer,
          }),
        );

        yield* Effect.promise(() =>
          expect(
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
          ).rejects.toMatchObject({
            _tag: "LockfileWriteError",
          }),
        );

        expect(
          yield* fileSystem.exists(
            path.join(fixturePaths.projectRoot, ".agents", "skills", "alpha"),
          ),
        ).toBe(false);
        expect(yield* fileSystem.exists(fixturePaths.lockfilePath)).toBe(false);
      }),
    );

    platformIt.effect("installs same-source dependencies including hidden helper skills", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");

        yield* writeSkillFixture(fixturePaths.sourceRoot, "helper-skill", {
          description: "Helper skill description",
          internal: true,
          name: "helper",
        });
        yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
          dependencies: ["helper"],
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
              const result = yield* workflows.install({
                global: false,
                requestedSkillNames: ["alpha"],
                source: fixturePaths.sourceRoot,
              });
              const rendered = renderInstallWorkflowResult(result);

              expect(rendered).toContain("Directly installed:");
              expect(rendered).toContain("- alpha");
              expect(rendered).toContain("Dependencies installed:");
              expect(rendered).toContain("- helper");
            }),
          ),
        );

        expect(
          yield* fileSystem.exists(
            path.join(fixturePaths.projectRoot, ".agents", "skills", "alpha", "SKILL.md"),
          ),
        ).toBe(true);
        expect(
          yield* fileSystem.exists(
            path.join(fixturePaths.projectRoot, ".agents", "skills", "helper", "SKILL.md"),
          ),
        ).toBe(true);

        const lockfile = yield* decodeJson(
          yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8"),
        );

        expect(lockfile).toEqual({
          skills: {
            alpha: {
              requiredBy: [],
              source: {
                _tag: "LocalSource",
                filepath: fixturePaths.sourceRoot,
              },
            },
            helper: {
              implicit: true,
              requiredBy: ["alpha"],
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

    platformIt.effect("installs multiple selected roots and deduplicates shared dependencies", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");

        yield* writeSkillFixture(fixturePaths.sourceRoot, "helper-skill", {
          description: "Helper skill description",
          internal: true,
          name: "helper",
        });
        yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
          dependencies: ["helper"],
          description: "Alpha skill description",
          name: "alpha",
        });
        yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
          dependencies: ["helper"],
          description: "Beta skill description",
          name: "beta",
        });

        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              const workflows = yield* SkillWorkflows;
              const result = yield* workflows.install({
                global: false,
                requestedSkillNames: ["alpha", "beta"],
                source: fixturePaths.sourceRoot,
              });
              const rendered = renderInstallWorkflowResult(result);

              expect(rendered).toContain("Directly installed:");
              expect(rendered).toContain("- alpha");
              expect(rendered).toContain("- beta");
              expect(rendered).toContain("Dependencies installed:");
              expect(rendered).toContain("- helper");
            }),
          ),
        );

        const lockfile = yield* decodeJson(
          yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8"),
        );

        expect(lockfile).toEqual({
          skills: {
            alpha: {
              requiredBy: [],
              source: {
                _tag: "LocalSource",
                filepath: fixturePaths.sourceRoot,
              },
            },
            beta: {
              requiredBy: [],
              source: {
                _tag: "LocalSource",
                filepath: fixturePaths.sourceRoot,
              },
            },
            helper: {
              implicit: true,
              requiredBy: ["alpha", "beta"],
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
      "promotes an implicit dependency to a direct install without reinstalling files",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            name: "beta",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: ["beta"],
            description: "Alpha skill description",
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

          const installedHelperPath = path.join(
            fixturePaths.projectRoot,
            ".agents",
            "skills",
            "beta",
            "local-note.txt",
          );

          yield* fileSystem.writeFileString(installedHelperPath, "preserve me\n");

          const rendered = yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;
                const result = yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["beta"],
                  source: fixturePaths.sourceRoot,
                });

                return renderInstallWorkflowResult(result);
              }),
            ),
          );

          expect(rendered).toContain("Directly installed:");
          expect(rendered).toContain("- beta");
          expect(yield* fileSystem.readFileString(installedHelperPath, "utf8")).toBe(
            "preserve me\n",
          );

          const lockfile = yield* decodeJson(
            yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8"),
          );

          expect(lockfile.skills["beta"]).toEqual({
            requiredBy: ["alpha"],
            source: {
              _tag: "LocalSource",
              filepath: fixturePaths.sourceRoot,
            },
          });
        }),
    );

    platformIt.effect(
      "reports already-direct roots separately when a mixed selection installs new skills",
      () =>
        Effect.gen(function* () {
          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            description: "Alpha skill description",
            name: "alpha",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            name: "beta",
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

          const rendered = yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;
                const result = yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["alpha", "beta"],
                  source: fixturePaths.sourceRoot,
                });

                return renderInstallWorkflowResult(result);
              }),
            ),
          );

          expect(rendered).toContain("Directly installed:");
          expect(rendered).toContain("- beta");
          expect(rendered).toContain("Already direct:");
          expect(rendered).toContain("- alpha");
        }),
    );

    platformIt.effect(
      "installs URL-based dependencies from a git source before mutating the target",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");
          const betaSourceUrl = yield* createBareGitSkillSource({
            fixtureRoot: fixturePaths.fixtureRoot,
            repositoryName: "beta-source",
            writeSkills: (workingTreePath) =>
              writeSkillFixture(workingTreePath, "beta-skill", {
                description: "Beta skill description",
                name: "beta",
              }),
          });

          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: [betaSourceUrl],
            description: "Alpha skill description",
            name: "alpha",
          });

          const runtime = ManagedRuntime.make(makeDotaiTestLayer(fixturePaths));

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;
                const result = yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["alpha"],
                  source: fixturePaths.sourceRoot,
                });
                const rendered = renderInstallWorkflowResult(result);

                expect(rendered).toContain("Directly installed:");
                expect(rendered).toContain("- alpha");
                expect(rendered).toContain("Dependencies installed:");
                expect(rendered).toContain("- beta");
              }),
            ),
          );

          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "beta", "SKILL.md"),
            ),
          ).toBe(true);

          const lockfile = yield* decodeJson(
            yield* fileSystem.readFileString(fixturePaths.lockfilePath, "utf8"),
          );

          expect(lockfile.skills["beta"]).toEqual({
            implicit: true,
            requiredBy: ["alpha"],
            source: {
              URL: betaSourceUrl,
              _tag: "GitSource",
            },
          });
        }),
    );

    platformIt.effect("fails before mutation when a dependency source locator is unsupported", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");

        yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
          dependencies: ["https://example.com/skills"],
          description: "Alpha skill description",
          name: "alpha",
        });

        const runtime = ManagedRuntime.make(makeDotaiTestLayer(fixturePaths));

        const rendered = yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              const workflows = yield* SkillWorkflows;

              return yield* workflows
                .install({
                  global: false,
                  requestedSkillNames: ["alpha"],
                  source: fixturePaths.sourceRoot,
                })
                .pipe(
                  Effect.match({
                    onFailure: (error) =>
                      error._tag === "PlatformError"
                        ? renderUnexpectedInstallFailure(error)
                        : renderInstallWorkflowFailure(error, {
                            global: false,
                            requestedSkillNames: ["alpha"],
                            source: fixturePaths.sourceRoot,
                          }),
                    onSuccess: () => "unexpected success",
                  }),
                );
            }),
          ),
        );

        expect(rendered).toContain("Error: failed to resolve dependency source");
        expect(rendered).toContain("Dependency: https://example.com/skills");
        expect(rendered).toContain("Required by: alpha");
        expect(rendered).toContain("No files or lock file were changed.");
        expect(
          yield* fileSystem.exists(
            path.join(fixturePaths.projectRoot, ".agents", "skills", "alpha"),
          ),
        ).toBe(false);
        expect(yield* fileSystem.exists(fixturePaths.lockfilePath)).toBe(false);
      }),
    );

    platformIt.effect(
      "fails before mutation when dependency planning detects a cycle across sources",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");
          const betaSourceRoot = path.join(fixturePaths.fixtureRoot, "beta-source");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            dependencies: [betaSourceRoot],
            description: "Alpha skill description",
            name: "alpha",
          });
          yield* writeSkillFixture(betaSourceRoot, "beta-skill", {
            dependencies: [fixturePaths.sourceRoot],
            description: "Beta skill description",
            name: "beta",
          });

          const runtime = ManagedRuntime.make(makeDotaiTestLayer(fixturePaths));

          const rendered = yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;

                return yield* workflows
                  .install({
                    global: false,
                    requestedSkillNames: ["alpha"],
                    source: fixturePaths.sourceRoot,
                  })
                  .pipe(
                    Effect.match({
                      onFailure: (error) =>
                        error._tag === "PlatformError"
                          ? renderUnexpectedInstallFailure(error)
                          : renderInstallWorkflowFailure(error, {
                              global: false,
                              requestedSkillNames: ["alpha"],
                              source: fixturePaths.sourceRoot,
                            }),
                      onSuccess: () => "unexpected success",
                    }),
                  );
              }),
            ),
          );

          expect(rendered).toContain("Error: dependency cycle detected");
          expect(rendered).toContain("alpha [");
          expect(rendered).toContain("beta [");
          expect(rendered).toContain("No files or lock file were changed.");
          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "alpha"),
            ),
          ).toBe(false);
          expect(yield* fileSystem.exists(fixturePaths.lockfilePath)).toBe(false);
        }),
    );

    platformIt.effect(
      "prompts from operator-visible skills when install is invoked without a skill name",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");
          const terminalOutput: Array<string> = [];

          yield* writeSkillFixture(fixturePaths.sourceRoot, "visible-alpha", {
            description: "Visible alpha skill",
            name: "alpha",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "visible-beta", {
            description: "Visible beta skill",
            name: "beta",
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
                  makePromptTerminalLayer(
                    [promptInput.space(), promptInput.enter()],
                    terminalOutput,
                  ),
                ),
              ),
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
                  yield* runDotaiCli(["skills", "install", fixturePaths.sourceRoot]);
                } finally {
                  console.log = originalConsoleLog;
                }

                const rendered = output.join("\n");
                const prompted = terminalOutput.join("");

                expect(prompted).toContain("Select skills to install:");
                expect(prompted).toContain("alpha");
                expect(prompted).toContain("beta");
                expect(prompted).not.toContain("hidden-helper");
                expect(rendered).toContain("Installed skills");
                expect(rendered).toContain("Directly installed:");
                expect(rendered).toContain("- alpha");
                expect(rendered).toContain("- beta");
              }),
            ),
          );

          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "alpha", "SKILL.md"),
            ),
          ).toBe(true);
          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "beta", "SKILL.md"),
            ),
          ).toBe(true);
          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "hidden-helper"),
            ),
          ).toBe(false);
        }),
    );

    platformIt.effect(
      "prompts for installable skills discovered from a git repo skills directory",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");
          const terminalOutput: Array<string> = [];
          const sourceUrl = yield* createBareGitSkillSource({
            fixtureRoot: fixturePaths.fixtureRoot,
            repositoryName: "skill-catalog",
            writeSkills: (workingTreePath) =>
              Effect.gen(function* () {
                yield* writeSkillFixture(workingTreePath, "skills/alpha-skill", {
                  description: "Alpha skill description",
                  name: "alpha",
                });
                yield* writeSkillFixture(workingTreePath, "skills/.system/hidden-helper", {
                  description: "Hidden helper skill",
                  internal: true,
                  name: "hidden-helper",
                });
              }),
          });

          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(
              Layer.provideMerge(
                Layer.mergeAll(
                  bunCliTestLayer,
                  makePromptTerminalLayer(
                    [promptInput.space(), promptInput.enter()],
                    terminalOutput,
                  ),
                ),
              ),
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
                  yield* runDotaiCli(["skills", "install", sourceUrl]);
                } finally {
                  console.log = originalConsoleLog;
                }

                const rendered = output.join("\n");
                const prompted = terminalOutput.join("");

                expect(prompted).toContain("Select skills to install:");
                expect(prompted).toContain("alpha");
                expect(prompted).not.toContain("hidden-helper");
                expect(rendered).toContain("Installed skills");
                expect(rendered).toContain("- alpha");
              }),
            ),
          );

          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "alpha", "SKILL.md"),
            ),
          ).toBe(true);
        }),
    );

    platformIt.effect(
      "renders an explicit no-op when the selected skill is already installed directly",
      () =>
        Effect.gen(function* () {
          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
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

                const result = yield* workflows.install({
                  global: false,
                  requestedSkillNames: ["alpha"],
                  source: fixturePaths.sourceRoot,
                });
                const rendered = renderInstallWorkflowResult(result);

                expect(rendered).toContain("No changes");
                expect(rendered).toContain(`Lock file: ${fixturePaths.lockfilePath}`);
                expect(rendered).toContain("already installed directly");
                expect(rendered).toContain("No files or lock file were changed.");
              }),
            ),
          );
        }),
    );

    platformIt.effect(
      "routes the legacy install command through the multi-root install workflow",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-install-");

          yield* writeSkillFixture(fixturePaths.sourceRoot, "alpha-skill", {
            description: "Alpha skill description",
            name: "alpha",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "beta-skill", {
            description: "Beta skill description",
            name: "beta",
          });

          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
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
                  yield* runDotaiCli([
                    "skills",
                    "install",
                    fixturePaths.sourceRoot,
                    "alpha",
                    "beta",
                  ]);
                } finally {
                  console.log = originalConsoleLog;
                }

                const rendered = output.join("\n");

                expect(rendered).toContain("Installed skills");
                expect(rendered).toContain("Directly installed:");
                expect(rendered).toContain("- alpha");
                expect(rendered).toContain("- beta");
              }),
            ),
          );

          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "alpha", "SKILL.md"),
            ),
          ).toBe(true);
          expect(
            yield* fileSystem.exists(
              path.join(fixturePaths.projectRoot, ".agents", "skills", "beta", "SKILL.md"),
            ),
          ).toBe(true);
        }),
    );
  });
});
