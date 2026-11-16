import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { describe, expect, layer } from "@effect/vitest";

import { runDotaiCli } from "../src/commands/root";

import {
  bunCommandLayer,
  bunCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  writeInstalledSkillFixture,
} from "./dotai-test-kit";
describe("dotai skills list", () => {
  layer(bunCoreLayer)("Bun platform", (platformIt) => {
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
