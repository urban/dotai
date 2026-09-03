import { Effect, FileSystem, Layer, ManagedRuntime, Path, Stream } from "effect";
import { expect, layer } from "@effect/vitest";
import * as ChildProcess from "effect/unstable/process/ChildProcess";
import * as ChildProcessSpawner from "effect/unstable/process/ChildProcessSpawner";

import { runDotaiCli } from "../src/cli/commands/root";
import {
  bunCliTestLayer,
  bunCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makePromptTerminalLayer,
  promptInput,
  writeSkillFixture,
} from "./dotai-test-kit";

const captureConsoleLog = (run: () => Promise<void>) => {
  const output: Array<string> = [];
  const original = console.log;

  return Effect.acquireUseRelease(
    Effect.sync(() => {
      console.log = (...args: ReadonlyArray<unknown>) => {
        output.push(args.map((value) => String(value)).join(" "));
      };
    }),
    () => Effect.promise(run).pipe(Effect.as(output)),
    () =>
      Effect.sync(() => {
        console.log = original;
      }),
  ).pipe(Effect.map((lines) => lines.join("\n")));
};

layer(bunCoreLayer)("dotai context sync CLI", (platformIt) => {
  platformIt.effect(
    "selects the complete categorized set, previews it, confirms, and prints a receipt",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("dotai-context-cli-");
        const terminalOutput: Array<string> = [];

        yield* writeSkillFixture(path.join(fixture.sourceRoot, "skills"), "alpha", {
          description: "Alpha complete description",
          name: "alpha",
        });
        yield* writeSkillFixture(path.join(fixture.sourceRoot, "skills", "in-progress"), "beta", {
          description: "Beta draft complete description",
          name: "beta",
        });

        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixture).pipe(
            Layer.provideMerge(
              Layer.mergeAll(
                bunCliTestLayer,
                makePromptTerminalLayer(
                  [
                    promptInput.space(),
                    promptInput.down(),
                    promptInput.down(),
                    promptInput.down(),
                    promptInput.enter(),
                    promptInput.yes(),
                  ],
                  terminalOutput,
                ),
              ),
            ),
          ),
        );
        const rendered = yield* captureConsoleLog(() =>
          runtime.runPromise(
            runDotaiCli(["context", "sync", fixture.projectRoot, "--source", fixture.sourceRoot]),
          ),
        );
        const prompted = terminalOutput.join("");

        expect(prompted).toContain("Select every project skill to keep.");
        expect(prompted).toContain("Unselected managed skills will be deleted.");
        expect(prompted).toContain("alpha [uncategorized]");
        expect(prompted).toContain("Alpha complete description");
        expect(prompted).toContain("beta [uncategorized, draft]");
        expect(prompted).toContain("Beta draft complete description");
        expect(prompted).toContain("Apply this project context synchronization?");
        expect(rendered).toContain("Project context synchronization preview");
        expect(rendered).toContain("Skills to add:\n- alpha\n- beta");
        expect(rendered).toContain("Managed skills to delete:\n- (none)");
        expect(rendered).toContain("Project context synchronized");
        expect(rendered).toContain("Review and commit the resulting Git changes.");
        expect(
          yield* fileSystem.exists(
            path.join(fixture.projectRoot, ".agents", "context", "project-skills", "alpha"),
          ),
        ).toBe(true);
        expect(
          yield* fileSystem.exists(
            path.join(fixture.projectRoot, ".agents", "context", "project-skills", "beta"),
          ),
        ).toBe(true);
      }),
  );

  platformIt.effect("declines delete-all without mutation and skips confirmation for a no-op", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeDotaiFixturePaths("dotai-context-cli-decline-");
      yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
        description: "Alpha description",
        name: "alpha",
      });

      const runWithInputs = (inputs: ReadonlyArray<ReturnType<typeof promptInput.enter>>) => {
        const terminalOutput: Array<string> = [];
        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixture).pipe(
            Layer.provideMerge(
              Layer.mergeAll(bunCliTestLayer, makePromptTerminalLayer(inputs, terminalOutput)),
            ),
          ),
        );

        return captureConsoleLog(() =>
          runtime.runPromise(runDotaiCli(["context", "sync", "--source", fixture.sourceRoot])),
        ).pipe(Effect.map((rendered) => ({ prompted: terminalOutput.join(""), rendered })));
      };

      yield* runWithInputs([promptInput.space(), promptInput.enter(), promptInput.yes()]);
      const installedPath = path.join(
        fixture.projectRoot,
        ".agents",
        "context",
        "project-skills",
        "alpha",
      );
      const declined = yield* runWithInputs([
        promptInput.space(),
        promptInput.enter(),
        promptInput.enter(),
      ]);

      expect(declined.rendered).toContain("Managed skills to delete:\n- alpha");
      expect(declined.prompted).toContain("delete all 1 managed project skills");
      expect(declined.rendered).toContain("Synchronization declined");
      expect(declined.rendered).toContain("No changes were made.");
      expect(yield* fileSystem.exists(installedPath)).toBe(true);

      const noOp = yield* runWithInputs([promptInput.enter()]);
      expect(noOp.rendered).toContain("No changes");
      expect(noOp.rendered).toContain("Project context is already synchronized.");
      expect(noOp.prompted).not.toContain("Apply this project context synchronization?");

      const routingPath = path.join(fixture.projectRoot, "AGENTS.md");
      yield* fileSystem.remove(routingPath);
      const repairDeclined = yield* runWithInputs([promptInput.enter(), promptInput.enter()]);
      expect(repairDeclined.prompted).toContain("Apply this project context synchronization?");
      expect(repairDeclined.rendered).toContain("Synchronization declined");
      expect(yield* fileSystem.exists(routingPath)).toBe(false);
    }),
  );

  platformIt.effect(
    "shows retainable retired skills and treats selector quit as cancellation",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("dotai-context-cli-retired-");
        const sourceSkillPath = path.join(fixture.sourceRoot, "alpha");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
          description: "Retirable complete description",
          name: "alpha",
        });

        const synchronizeRuntime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixture).pipe(
            Layer.provideMerge(
              Layer.mergeAll(
                bunCliTestLayer,
                makePromptTerminalLayer(
                  [promptInput.space(), promptInput.enter(), promptInput.yes()],
                  [],
                ),
              ),
            ),
          ),
        );
        yield* captureConsoleLog(() =>
          synchronizeRuntime.runPromise(
            runDotaiCli(["context", "sync", "--source", fixture.sourceRoot]),
          ),
        );
        yield* fileSystem.remove(sourceSkillPath, { recursive: true });

        const retiredPrompt: Array<string> = [];
        const retiredRuntime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixture).pipe(
            Layer.provideMerge(
              Layer.mergeAll(
                bunCliTestLayer,
                makePromptTerminalLayer(
                  [promptInput.down(), promptInput.down(), promptInput.enter()],
                  retiredPrompt,
                ),
              ),
            ),
          ),
        );
        const retiredRendered = yield* captureConsoleLog(() =>
          retiredRuntime.runPromise(
            runDotaiCli(["context", "sync", "--source", fixture.sourceRoot]),
          ),
        );

        expect(retiredPrompt.join("")).toContain("alpha [retired]");
        expect(retiredPrompt.join("")).toContain("Retirable complete description");
        expect(retiredRendered).toContain("Retired skills to retain from tracked local copies:");
        expect(retiredRendered).toContain("No changes");

        yield* writeSkillFixture(fixture.sourceRoot, "beta", {
          description: "Beta description",
          name: "beta",
        });
        const quitRuntime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixture).pipe(
            Layer.provideMerge(Layer.mergeAll(bunCliTestLayer, makePromptTerminalLayer([], []))),
          ),
        );
        const cancelled = yield* captureConsoleLog(() =>
          quitRuntime.runPromise(runDotaiCli(["context", "sync", "--source", fixture.sourceRoot])),
        );

        expect(cancelled).toContain("Project context synchronization cancelled.");
        expect(cancelled).toContain("No changes were made.");
        expect(
          yield* fileSystem.exists(
            path.join(fixture.projectRoot, ".agents", "context", "project-skills", "beta"),
          ),
        ).toBe(false);
      }),
  );

  platformIt.effect(
    "exposes context help and expected failure status through the real process",
    () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const childProcessSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        const fixture = yield* makeDotaiFixturePaths("dotai-context-process-");
        const cliPath = path.resolve(import.meta.dirname, "..", "src", "cli.ts");
        const runProcess = (arguments_: ReadonlyArray<string>) =>
          Effect.scoped(
            Effect.gen(function* () {
              const child = yield* childProcessSpawner.spawn(
                ChildProcess.make("bun", ["run", cliPath, ...arguments_], {
                  cwd: fixture.projectRoot,
                  env: { HOME: fixture.homeRoot },
                  extendEnv: true,
                  stderr: "pipe",
                  stdout: "pipe",
                }),
              );

              return yield* Effect.all(
                {
                  exitCode: child.exitCode,
                  output: Stream.mkString(Stream.decodeText(child.all)),
                },
                { concurrency: "unbounded" },
              );
            }),
          );

        const help = yield* runProcess(["context"]);
        expect(help.exitCode).toBe(0);
        expect(help.output).toContain("Manage tracked project context");
        expect(help.output).toContain("sync");
        expect(help.output).toContain("status");

        const status = yield* runProcess(["context", "status"]);
        expect(status.exitCode).toBe(0);
        expect(status.output).toContain("Project context status");
        expect(status.output).toContain("Registry: empty");
        expect(status.output).toContain("No managed project context.");

        const missingSource = yield* runProcess(["context", "sync"]);
        expect(missingSource.exitCode).toBe(1);
        expect(missingSource.output).toContain("Missing required flag: --source");

        const failure = yield* runProcess([
          "context",
          "sync",
          "--source",
          path.join(fixture.fixtureRoot, "missing-source"),
        ]);
        expect(failure.exitCode).toBe(1);
        expect(failure.output).toContain("error: stage source failed");
        expect(failure.output).not.toContain("ProjectContextPreflightError:");
      }),
  );
});
