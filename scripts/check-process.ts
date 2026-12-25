import { Effect, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/** Drain both pipes while waiting and reap the child on timeout or interruption. */
export const capture = Effect.fnUntraced(
  function* (
    executable: string,
    args: ReadonlyArray<string>,
    options: {
      readonly cwd: string;
      readonly env?: Readonly<Record<string, string>>;
    },
  ) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(
      ChildProcess.make(executable, args, {
        ...options,
        extendEnv: options.env === undefined,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        forceKillAfter: "2 seconds",
      }),
    );
    return yield* Effect.all(
      {
        code: child.exitCode,
        stdout: child.stdout.pipe(Stream.decodeText(), Stream.mkString),
        stderr: child.stderr.pipe(Stream.decodeText(), Stream.mkString),
      },
      { concurrency: "unbounded" },
    );
  },
  Effect.scoped,
  Effect.timeout("15 seconds"),
);
