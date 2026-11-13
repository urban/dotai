import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { describe, expect, layer } from "@effect/vitest";

import { runDotaiCli } from "../src/cli/commands/root";
import { renderDiscoverWorkflowResult, renderListWorkflowResult } from "../src/cli/SkillsOutput";
import { SkillWorkflows } from "../src/skills/SkillWorkflows";
import {
  bunCommandLayer,
  bunCoreLayer,
  initializeGitRepository,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeInstalledSkillFixture,
  writeSkillFixture,
} from "./dotai-test-kit";
describe("dotai skills list", () => {
  layer(bunCoreLayer)("Bun platform", (platformIt) => {
    platformIt.effect("lists locally installed skills with explicit target context", () =>
      Effect.gen(function* () {
        const listFixture = yield* makeDotaiFixturePaths("dotai-skills-list-layer-");
        yield* writeInstalledSkillFixture(listFixture.localSkillsRoot, "alpha");
        yield* writeInstalledSkillFixture(listFixture.localSkillsRoot, "beta");
        const runtime = ManagedRuntime.make(makeDotaiTestLayer(listFixture));

        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              const workflows = yield* SkillWorkflows;
              const result = yield* workflows.list({
                global: false,
              });
              const rendered = renderListWorkflowResult(result);

              expect(rendered).toContain("Target: local");
              expect(rendered).toContain(`Target root: ${listFixture.projectRoot}`);
              expect(rendered).toContain("- alpha");
              expect(rendered).toContain("- beta");
              expect(rendered).not.toContain(".dotai-lock.json");
            }),
          ),
        );
      }),
    );

    platformIt.effect("routes dotai skills list --global through the command tree", () =>
      Effect.gen(function* () {
        const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-list-");
        yield* writeInstalledSkillFixture(fixturePaths.globalSkillsRoot, "global-skill");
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
                yield* runDotaiCli(["skills", "list", "--global"]);
              } finally {
                console.log = originalConsoleLog;
              }

              const rendered = output.join("\n");

              expect(rendered).toContain("Target: global");
              expect(rendered).toContain(
                `Target root: ${yield* (yield* FileSystem.FileSystem).realPath(fixturePaths.homeRoot)}`,
              );
              expect(rendered).toContain("- global-skill");
            }),
          ),
        );
      }),
    );

    platformIt.effect(
      "discovers local-path source skills while hiding internal helpers from operator output",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-list-");
          yield* fileSystem.makeDirectory(fixturePaths.sourceRoot, { recursive: true });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "visible-directory", {
            description: "Visible source skill",
            name: "visible-skill",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "hidden-directory", {
            description: "Hidden helper skill",
            internal: true,
            name: "hidden-helper",
          });
          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;
                const result = yield* workflows.discover({
                  global: false,
                  source: fixturePaths.sourceRoot,
                });
                const rendered = renderDiscoverWorkflowResult(result);

                expect(result.visibleSkills.map((skill) => skill.skillName)).toEqual([
                  "visible-skill",
                ]);
                expect(result.allSkills.map((skill) => skill.skillName)).toEqual([
                  "hidden-helper",
                  "visible-skill",
                ]);
                expect(rendered).toContain("Discovered skills");
                expect(rendered).toContain(`Source: ${fixturePaths.sourceRoot}`);
                expect(rendered).toContain("- visible-skill");
                expect(rendered).not.toContain("hidden-helper");
              }),
            ),
          );
        }),
    );

    platformIt.effect(
      "discovers source skills from the supported repo search locations in precedence order",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-list-");
          yield* fileSystem.makeDirectory(fixturePaths.sourceRoot, { recursive: true });

          yield* writeSkillFixture(fixturePaths.sourceRoot, ".", {
            description: "Root skill",
            name: "root-skill",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "skills/visible-skill", {
            description: "Visible skill under skills",
            name: "visible-skill",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "skills/.curated/curated-skill", {
            description: "Curated skill",
            name: "curated-skill",
          });
          yield* writeSkillFixture(
            fixturePaths.sourceRoot,
            "skills/.experimental/experimental-skill",
            {
              description: "Experimental skill",
              name: "experimental-skill",
            },
          );
          yield* writeSkillFixture(fixturePaths.sourceRoot, "skills/.system/system-helper", {
            description: "System helper skill",
            internal: true,
            name: "system-helper",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, ".agents/skills/agent-skill", {
            description: "Agent skill",
            name: "agent-skill",
          });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "skills/root-skill-shadow", {
            description: "Shadowed duplicate skill",
            name: "root-skill",
          });

          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const workflows = yield* SkillWorkflows;
                const result = yield* workflows.discover({
                  global: false,
                  source: fixturePaths.sourceRoot,
                });

                expect(result.visibleSkills.map((skill) => skill.skillName)).toEqual([
                  "agent-skill",
                  "curated-skill",
                  "experimental-skill",
                  "root-skill",
                  "visible-skill",
                ]);
                expect(result.allSkills.map((skill) => skill.skillName)).toEqual([
                  "agent-skill",
                  "curated-skill",
                  "experimental-skill",
                  "root-skill",
                  "system-helper",
                  "visible-skill",
                ]);
                expect(
                  result.allSkills.find((skill) => skill.skillName === "root-skill")?.skillPath,
                ).toBe(fixturePaths.sourceRoot);
              }),
            ),
          );
        }),
    );

    platformIt.effect(
      "routes git-backed discovery through the command tree and keeps target inventory untouched",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-list-");
          yield* fileSystem.makeDirectory(fixturePaths.sourceRoot, { recursive: true });
          yield* writeSkillFixture(fixturePaths.sourceRoot, "git-visible", {
            description: "Git-backed visible skill",
            name: "git-visible",
          });
          yield* initializeGitRepository(fixturePaths.sourceRoot);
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
                    "discover",
                    (yield* path.toFileUrl(fixturePaths.sourceRoot)).href,
                  ]);
                } finally {
                  console.log = originalConsoleLog;
                }

                const rendered = output.join("\n");

                expect(rendered).toContain("Discovered skills");
                expect(rendered).toContain("Source: file://");
                expect(rendered).toContain("- git-visible");
                expect(rendered).not.toContain("hidden-helper");
                expect(rendered).toContain(`Target root: ${fixturePaths.projectRoot}`);
              }),
            ),
          );
        }),
    );

    platformIt.effect(
      "fails discovery for an unsupported source locator with a no-mutation footer",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-list-");
          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const output: Array<string> = [];
                const originalConsoleError = console.error;

                console.error = (...args: ReadonlyArray<unknown>) => {
                  output.push(args.map((value) => String(value)).join(" "));
                };

                try {
                  yield* runDotaiCli(["skills", "discover", "ftp://example.com/skills"]);
                } finally {
                  console.error = originalConsoleError;
                }

                const rendered = output.join("\n");

                expect(rendered).toContain("Error: invalid source locator");
                expect(rendered).toContain("Source: ftp://example.com/skills");
                expect(rendered).toContain("No files or lock file were changed.");
                expect(yield* fileSystem.readDirectory(fixturePaths.localSkillsRoot)).toEqual([]);
                expect(
                  yield* fileSystem.exists(path.join(fixturePaths.projectRoot, "dotai-lock.json")),
                ).toBe(false);
              }),
            ),
          );
        }),
    );

    platformIt.effect(
      "fails discovery for a missing local source root with path context and no mutation",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-list-");
          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const output: Array<string> = [];
                const originalConsoleError = console.error;
                const missingPath = path.join(fixturePaths.projectRoot, "missing-source");

                console.error = (...args: ReadonlyArray<unknown>) => {
                  output.push(args.map((value) => String(value)).join(" "));
                };

                try {
                  yield* runDotaiCli(["skills", "discover", "./missing-source"]);
                } finally {
                  console.error = originalConsoleError;
                }

                const rendered = output.join("\n");

                expect(rendered).toContain("Error: missing discovery root");
                expect(rendered).toContain(`Path: ${missingPath}`);
                expect(rendered).toContain("No files or lock file were changed.");
                expect(yield* fileSystem.readDirectory(fixturePaths.localSkillsRoot)).toEqual([]);
                expect(
                  yield* fileSystem.exists(path.join(fixturePaths.projectRoot, "dotai-lock.json")),
                ).toBe(false);
              }),
            ),
          );
        }),
    );

    platformIt.effect(
      "fails discovery for a malformed source manifest instead of silently skipping it",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-list-");
          const brokenSkillRoot = path.join(fixturePaths.sourceRoot, "broken-skill");
          yield* fileSystem.makeDirectory(brokenSkillRoot, { recursive: true });
          yield* fileSystem.writeFileString(path.join(brokenSkillRoot, "SKILL.md"), "# broken\n");
          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );

          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const output: Array<string> = [];
                const originalConsoleError = console.error;

                console.error = (...args: ReadonlyArray<unknown>) => {
                  output.push(args.map((value) => String(value)).join(" "));
                };

                try {
                  yield* runDotaiCli(["skills", "discover", fixturePaths.sourceRoot]);
                } finally {
                  console.error = originalConsoleError;
                }

                const rendered = output.join("\n");

                expect(rendered).toContain("Error: invalid skill manifest");
                expect(rendered).toContain(`Manifest: ${path.join(brokenSkillRoot, "SKILL.md")}`);
                expect(rendered).toContain("No files or lock file were changed.");
                expect(yield* fileSystem.readDirectory(fixturePaths.localSkillsRoot)).toEqual([]);
              }),
            ),
          );
        }),
    );

    platformIt.effect(
      "lists malformed unmanaged skill paths without adopting or changing them",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-list-");
          const brokenSkillRoot = path.join(fixturePaths.localSkillsRoot, "broken-installed");
          yield* fileSystem.makeDirectory(brokenSkillRoot, { recursive: true });
          yield* fileSystem.writeFileString(path.join(brokenSkillRoot, "SKILL.md"), "# broken\n");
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
                  yield* runDotaiCli(["skills", "list"]);
                } finally {
                  console.log = originalConsoleLog;
                }

                const rendered = output.join("\n");

                expect(rendered).toContain("broken-installed (unmanaged): unmanaged");
                expect(rendered).toContain("Not owned by Dotai; preserved.");
                expect(
                  yield* fileSystem.exists(path.join(fixturePaths.projectRoot, "dotai-lock.json")),
                ).toBe(false);
              }),
            ),
          );
        }),
    );
  });
});
