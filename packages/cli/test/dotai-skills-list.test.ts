import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { describe, expect, layer } from "@effect/vitest";
import { stripVTControlCharacters } from "node:util";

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

              expect(stripVTControlCharacters(rendered)).toBe(
                `Root: ${yield* (yield* FileSystem.FileSystem).realPath(fixturePaths.homeRoot)}\n- global-skill (unmanaged)`,
              );
            }),
          ),
        );
      }),
    );

    for (const global of [false, true])
      platformIt.effect(
        `ignores invalid unmanaged entries while retaining valid skills for the ${global ? "global" : "local"} target`,
        () =>
          Effect.gen(function* () {
            const fileSystem = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;

            const fixturePaths = yield* makeDotaiFixturePaths("dotai-skills-list-");
            const skillsRoot = global
              ? fixturePaths.globalSkillsRoot
              : fixturePaths.localSkillsRoot;
            const brokenSkillRoot = path.join(skillsRoot, "broken-installed");
            yield* fileSystem.makeDirectory(brokenSkillRoot, { recursive: true });
            yield* fileSystem.writeFileString(path.join(brokenSkillRoot, "SKILL.md"), "# broken\n");
            yield* fileSystem.writeFileString(path.join(skillsRoot, ".DS_Store"), "metadata");
            yield* fileSystem.writeFileString(path.join(skillsRoot, "README.md"), "# Notes\n");
            yield* fileSystem.makeDirectory(path.join(skillsRoot, "empty"));
            yield* fileSystem.makeDirectory(
              path.join(skillsRoot, "directory-manifest", "SKILL.md"),
              { recursive: true },
            );
            yield* fileSystem.makeDirectory(path.join(skillsRoot, "invalid-fields"));
            yield* fileSystem.writeFileString(
              path.join(skillsRoot, "invalid-fields", "SKILL.md"),
              "---\nname: invalid-fields\n---\n",
            );
            yield* writeInstalledSkillFixture(skillsRoot, "valid-skill");
            yield* writeInstalledSkillFixture(fixturePaths.sourceRoot, "linked-skill");
            yield* fileSystem.symlink(
              path.join(fixturePaths.sourceRoot, "linked-skill"),
              path.join(skillsRoot, "linked-skill"),
            );
            yield* fileSystem.symlink(
              path.join(fixturePaths.sourceRoot, "missing"),
              path.join(skillsRoot, "broken-link"),
            );
            yield* fileSystem.symlink(
              path.join(skillsRoot, "README.md"),
              path.join(skillsRoot, "file-link"),
            );
            const before = yield* fileSystem.readDirectory(skillsRoot);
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
                    yield* runDotaiCli(["skills", "list", ...(global ? ["--global"] : [])]);
                  } finally {
                    console.log = originalConsoleLog;
                  }

                  const rendered = output.join("\n");

                  expect(stripVTControlCharacters(rendered)).toBe(
                    `Root: ${yield* fileSystem.realPath(global ? fixturePaths.homeRoot : fixturePaths.projectRoot)}\n- linked-skill (unmanaged)\n- valid-skill (unmanaged)`,
                  );
                  expect(rendered).toContain("(\u001b[31munmanaged\u001b[39m)");
                  for (const name of [
                    ".DS_Store",
                    "README.md",
                    "empty",
                    "directory-manifest",
                    "invalid-fields",
                    "broken-installed",
                    "broken-link",
                    "file-link",
                  ])
                    expect(rendered).not.toContain(name);
                  expect(yield* fileSystem.readDirectory(skillsRoot)).toEqual(before);
                  expect(
                    yield* fileSystem.readFileString(path.join(brokenSkillRoot, "SKILL.md")),
                  ).toBe("# broken\n");
                  expect(yield* fileSystem.readFileString(path.join(skillsRoot, ".DS_Store"))).toBe(
                    "metadata",
                  );
                  expect(
                    yield* fileSystem.exists(
                      path.join(fixturePaths.projectRoot, "dotai-lock.json"),
                    ),
                  ).toBe(false);
                  expect(
                    yield* fileSystem.exists(
                      path.join(fixturePaths.homeRoot, ".agents", ".dotai-lock.json"),
                    ),
                  ).toBe(false);
                }),
              ),
            ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
            yield* fileSystem.remove(fixturePaths.fixtureRoot, { recursive: true });
          }),
      );
  });
});
