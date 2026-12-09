import { Effect, Console, FileSystem, Layer, Path } from "effect";
import { expect, layer } from "@effect/vitest";
import { stripVTControlCharacters } from "node:util";
import { runDotaiCli } from "../src/commands/root";
import {
  bunCoreLayer,
  bunCliTestLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makePromptTerminalLayer,
  makeConsoleOutput,
  writeInstalledSkillFixture,
} from "./dotai-test-kit";

layer(bunCoreLayer)("dotai skills list", (it) => {
  it.effect(
    "lists valid global skills, ignores invalid entries and leaves user content untouched",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* makeDotaiFixturePaths("dotai-skills-list-");
          yield* Effect.addFinalizer(() =>
            fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
          );
          yield* writeInstalledSkillFixture(fixture.localSkillsRoot, "local-only");
          yield* writeInstalledSkillFixture(fixture.globalSkillsRoot, "valid-skill");
          yield* writeInstalledSkillFixture(fixture.sourceRoot, "linked-skill");
          const broken = path.join(fixture.globalSkillsRoot, "broken-installed");
          yield* fs.makeDirectory(broken);
          yield* fs.writeFileString(path.join(broken, "SKILL.md"), "# broken\n");
          yield* fs.writeFileString(path.join(fixture.globalSkillsRoot, "README.md"), "# Notes\n");
          yield* fs.symlink(
            path.join(fixture.sourceRoot, "linked-skill"),
            path.join(fixture.globalSkillsRoot, "linked-skill"),
          );
          yield* fs.symlink(
            path.join(fixture.sourceRoot, "missing"),
            path.join(fixture.globalSkillsRoot, "broken-link"),
          );
          const before = yield* fs.readDirectory(fixture.globalSkillsRoot);
          const captured = yield* makeConsoleOutput;
          const services = yield* Layer.build(
            makeDotaiCommandTestLayer(fixture).pipe(
              Layer.provideMerge(Layer.mergeAll(bunCliTestLayer, makePromptTerminalLayer([], []))),
            ),
          );
          yield* runDotaiCli(["skills", "list", "--global"]).pipe(
            Effect.provideContext(services),
            Effect.provideService(Console.Console, captured.console),
          );
          expect(stripVTControlCharacters(captured.stdout.join("\n")).trimEnd()).toBe(
            `Root: ${yield* fs.realPath(fixture.homeRoot)}\n- linked-skill (unmanaged)\n- valid-skill (unmanaged)`,
          );
          expect(yield* fs.readDirectory(fixture.globalSkillsRoot)).toEqual(before);
          expect(yield* fs.readFileString(path.join(broken, "SKILL.md"))).toBe("# broken\n");
          expect(yield* fs.readFileString(path.join(fixture.globalSkillsRoot, "README.md"))).toBe(
            "# Notes\n",
          );
          expect(yield* fs.readLink(path.join(fixture.globalSkillsRoot, "linked-skill"))).toBe(
            path.join(fixture.sourceRoot, "linked-skill"),
          );
          expect(yield* fs.exists(fixture.lockfilePath)).toBe(false);
          expect(yield* fs.exists(path.join(fixture.homeRoot, ".agents", ".dotai-lock.json"))).toBe(
            false,
          );
        }),
      ),
  );
});
