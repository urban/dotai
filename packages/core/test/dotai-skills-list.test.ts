import { Effect, FileSystem, Layer, ManagedRuntime } from "effect";
import { describe, expect, layer } from "@effect/vitest";

import { renderDiscoverWorkflowResult, renderListWorkflowResult } from "./legacy-output";
import { SkillWorkflows } from "../src/internal/skills/SkillWorkflows";
import {
  bunCoreLayer,
  makeDotaiTestLayer,
  makeDotaiFixturePaths,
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
            makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
            makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
  });
});
