import { expect, layer } from "@effect/vitest";
import { Console, Effect, FileSystem, Layer, Path } from "effect";
import { runDotaiCli } from "../src/commands/root.js";
import { WorkIndicator } from "../src/runtime/WorkIndicator.js";
import {
  initializeGitRepository,
  makeConsoleOutput,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makePromptTerminalLayer,
  nodeCliTestLayer,
  nodeCoreLayer,
  writeSkillFixture,
} from "./dotai-test-kit.js";

const setup = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const fixture = yield* makeDotaiFixturePaths("activity-");
  yield* Effect.addFinalizer(() =>
    fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
  );
  const terminal: Array<string> = [];
  const services = yield* Layer.build(
    makeDotaiCommandTestLayer(fixture, { workIndicatorLayer: WorkIndicator.layer }).pipe(
      Layer.provideMerge(Layer.mergeAll(nodeCliTestLayer, makePromptTerminalLayer([], terminal))),
    ),
  );
  const run = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
    terminal.length = 0;
    const captured = yield* makeConsoleOutput;
    const code = yield* runDotaiCli(args).pipe(
      Effect.provideService(Console.Console, captured.console),
      Effect.provideContext(services),
      Effect.match({ onFailure: (error) => error.exitCode, onSuccess: () => 0 }),
    );
    const output = captured.stdout.join("\n");
    return { code, output, error: captured.stderr.join("\n"), frames: terminal.join("") };
  });
  for (const name of ["alpha", "beta"]) {
    yield* writeSkillFixture(fixture.sourceRoot, name, { name, description: name });
  }
  return { fixture, run };
});

layer(nodeCoreLayer)("command progress", (it) => {
  it.effect("distinguishes a new checkout from a repeat pull and clears both indicators", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { fixture, run } = yield* setup;
        const path = yield* Path.Path;
        yield* initializeGitRepository(fixture.sourceRoot);
        const source = (yield* path.toFileUrl(fixture.sourceRoot)).href;
        const args = ["repos", "add", source, "sample"];
        const clone = yield* run(args);
        expect(clone.code).toBe(0);
        expect(clone.frames).toContain("sample    cloning");
        expect(clone.frames.endsWith("\r\u001B[2K\r")).toBe(true);
        const pull = yield* run(args);
        expect(pull.frames).toContain("sample    updating");
        expect(pull.output).toContain("Already up to date");
        expect(pull.frames.endsWith("\r\u001B[2K\r")).toBe(true);
      }),
    ),
  );

  it.effect(
    "shows acquisition, a stable queue and confirmed registry changes in selection order",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { fixture, run } = yield* setup;
          const source = fixture.sourceRoot;
          const discovery = yield* run(["registry", "discover", source]);
          expect(discovery.frames).toContain("Inspecting source…");
          expect(discovery.output).toContain("AVAILABLE SKILLS");
          const register = yield* run(["registry", "register", source, "beta", "alpha"]);
          expect(register.frames).toContain("○ beta\n○ alpha\n\nChecking skills…  0/2");
          expect(register.frames).toMatch(/beta +registering\n↓ alpha +queued/);
          expect(register.frames).toMatch(/✓ beta +registered\n. alpha +registering/);
          expect(register.output).toContain("2 registered");
          yield* writeSkillFixture(source, "alpha", { name: "alpha", description: "Revised" });
          const update = yield* run(["registry", "update", "beta", "alpha"]);
          expect(update.frames).toMatch(/✓ beta\n↓ alpha +queued/);
          expect(update.frames).toMatch(/✓ beta\n. alpha +updating/);
          expect(update.output).toContain("1 updated  ·  1 unchanged");
          expect(update.output).toContain("Recorded local changes");
          expect(update.output).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]|↓ |○ /);
          expect(update.error).toBe("");
          const current = yield* run(["registry", "update", "--all"]);
          expect(current.frames).not.toContain("queued");
          expect(current.output).toContain("2 unchanged");
          const unregister = yield* run(["registry", "unregister", "--all"]);
          expect(unregister.frames).toContain("unregistering");
          expect(unregister.output).toContain("2 unregistered");
        }),
      ),
  );

  it.effect("checks every target before showing removals and reports each target once", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { fixture, run } = yield* setup;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* run(["registry", "register", fixture.sourceRoot, "alpha"]);
        yield* run(["skills", "add", "alpha"]);
        yield* run(["skills", "--global", "add", "alpha"]);
        const result = yield* run(["skills", "remove", "alpha", "--all-targets"]);
        expect(result.code).toBe(0);
        expect(result.frames).toContain("Checking targets…  0/2");
        expect(result.frames).toContain("0 of 2 removed");
        expect(result.frames).toContain("1 of 2 removed");
        expect(result.output).toContain("REMOVAL TARGETS  2");
        expect(result.output).toMatch(/✓ .+ +Removed 1 skill\n {4}Global {2}· {2}alpha/);
        expect(result.output).toMatch(/✓ .+ +Removed 1 skill\n {4}Project {2}· {2}alpha/);
        expect(result.output).toContain("2 updated");
        expect(yield* fs.exists(path.join(fixture.localSkillsRoot, "alpha"))).toBe(false);
        expect(yield* fs.exists(path.join(fixture.globalSkillsRoot, "alpha"))).toBe(false);
      }),
    ),
  );

  it.effect("keeps edits safe on a blocked batch and shows only verified copy changes", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { fixture, run } = yield* setup;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* run(["registry", "register", fixture.sourceRoot, "--all"]);
        const copy = yield* run(["skills", "add", "--copy", "--all"]);
        expect(copy.frames).toMatch(/alpha +copying\n↓ beta +queued/);
        expect(copy.output).toContain("2 copied");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
          name: "alpha",
          description: "New",
        });
        const refresh = yield* run(["skills", "refresh", "--all"]);
        expect(refresh.frames).toMatch(/alpha +refreshing\n✓ beta/);
        expect(refresh.output).toContain("1 refreshed  ·  1 unchanged");
        const file = path.join(fixture.localSkillsRoot, "beta", "SKILL.md");
        yield* fs.writeFileString(file, "Personal edits");
        const blocked = yield* run(["skills", "remove", "alpha", "beta"]);
        expect(blocked.code).toBe(1);
        expect(blocked.frames).toContain("↓ alpha");
        expect(blocked.frames).not.toContain("removing");
        expect(blocked.frames.endsWith("\r\u001B[3A\u001B[J")).toBe(true);
        expect(blocked.output).toBe("");
        expect(blocked.error).toContain("edits");
        expect(yield* fs.readFileString(file)).toBe("Personal edits");
        expect(yield* fs.exists(path.join(fixture.localSkillsRoot, "alpha"))).toBe(true);
        const removed = yield* run(["skills", "remove", "alpha"]);
        expect(removed.frames).toContain("alpha    removing");
        expect(removed.output).toContain("Removed");
      }),
    ),
  );
});
