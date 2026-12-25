import { Effect, Stream } from "effect";
import { ChildProcess } from "effect/process";

type Spawner = import("effect/process/ChildProcessSpawner").ChildProcessSpawner["Service"];

/** Read one Git response together with its exit code. Never mix diagnostics into data. */
export const gitOutput = Effect.fnUntraced(function* (
  spawner: Spawner,
  cwd: string,
  args: ReadonlyArray<string>,
) {
  const child = yield* spawner.spawn(
    ChildProcess.make("git", args, {
      cwd,
      stdin: "ignore",
      stderr: "ignore",
      stdout: "pipe",
      env: { GIT_TERMINAL_PROMPT: "0" },
      extendEnv: true,
    }),
  );
  const output = yield* child.stdout.pipe(Stream.decodeText(), Stream.mkString);
  return { exitCode: yield* child.exitCode, output };
}, Effect.scoped);
