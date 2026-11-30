/**
 * Scans authored TypeScript and JavaScript for forbidden diagnostic directives and coverage gaps.
 * This exists so inline bypasses fail before formatting, linting, typechecking, or tests can pass.
 * Use through `bun run check:static-analysis` or execute this script directly with Bun.
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, FileSystem, ManagedRuntime, Path, Runtime, Schema, Stdio, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/unstable/process";
import { findSourceViolations } from "./static-analysis-source-core";

class SourceCheckFailed extends Schema.TaggedError<
  SourceCheckFailed,
  { readonly brand: unique symbol }
>()("SourceCheckFailed", {}) {
  override readonly [Runtime.errorReported] = false;
}

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const stdio = yield* Stdio.Stdio;
  const root = yield* path.fromFileUrl(new URL("../", import.meta.url));
  const gitFiles = yield* spawner.spawn(
    ChildProcess.make("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
      cwd: root,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    }),
  );
  const result = yield* Effect.all(
    {
      code: gitFiles.exitCode,
      output: gitFiles.stdout.pipe(Stream.decodeText(), Stream.mkString),
      error: gitFiles.stderr.pipe(Stream.decodeText(), Stream.mkString),
    },
    { concurrency: "unbounded" },
  );
  const authoredPaths = result.output.split("\n").filter((entry) => entry.length > 0);
  const existingAuthoredPaths = yield* Effect.filter(authoredPaths, (entry) =>
    fs.exists(path.join(root, entry)),
  );
  const authoredFiles = yield* Effect.forEach(existingAuthoredPaths, (entry) =>
    fs
      .readFileString(path.join(root, entry))
      .pipe(Effect.map((content) => ({ content, path: entry }))),
  );
  const gitViolations =
    result.code === 0
      ? []
      : [
          {
            location: "git",
            message: `Unable to enumerate authored files: ${result.error.trim()}`,
          },
        ];
  const violations = [...findSourceViolations(authoredFiles), ...gitViolations];

  if (violations.length > 0) {
    const report = violations
      .map(({ location, message }) => `- ${location}: ${message}`)
      .join("\n");
    yield* Stream.make(`Static-analysis source check failed:\n${report}\n`).pipe(
      Stream.run(stdio.stderr()),
    );
    return yield* SourceCheckFailed.make();
  }
}).pipe(Effect.scoped);

const runtime = ManagedRuntime.make(BunServices.layer);

BunRuntime.runMain(
  runtime.contextEffect.pipe(
    Effect.flatMap((context) => Effect.provideContext(main, context)),
    Effect.ensuring(runtime.disposeEffect),
  ),
);
