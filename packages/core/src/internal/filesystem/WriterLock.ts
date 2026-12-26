import { ByteSize, Clock, Effect, Option } from "effect";

type FileSystem = import("effect/FileSystem").FileSystem;
type File = import("effect/FileSystem").File;
type Scope = import("effect/Scope").Scope;

// A busy attempt returns undefined. Every acquired lock must go through release,
// including one that finished opening after its admission deadline.
export const withWriterAdmission = <Lock, L, A, E, R>(options: {
  readonly attempt: Effect.Effect<Lock | undefined, L, Scope>;
  readonly timeout: () => L;
  readonly use: (lock: Lock) => Effect.Effect<A, E, R>;
  readonly release: (lock: Lock) => Effect.Effect<void, L>;
}) => {
  const { attempt, timeout, use, release } = options;
  const acquire = Effect.gen(function* () {
    const deadline = (yield* Clock.monotonicTimeNanos) + 5_000_000_000n;
    while ((yield* Clock.monotonicTimeNanos) < deadline) {
      const lock = yield* attempt;
      if (lock !== undefined) {
        return { lock, deadline };
      }
      if ((yield* Clock.monotonicTimeNanos) >= deadline) {
        break;
      }
      yield* Effect.interruptible(Effect.sleep("50 millis"));
    }
    return yield* Effect.fail(timeout());
  });

  return Effect.scoped(
    Effect.acquireUseRelease(
      acquire,
      ({ lock, deadline }) =>
        Effect.gen(function* () {
          if ((yield* Clock.monotonicTimeNanos) >= deadline) {
            return yield* Effect.fail(timeout());
          }
          return yield* use(lock);
        }),
      ({ lock }) => release(lock),
    ),
  );
};

export const withWriterLock = <A, E, L>(options: {
  readonly fs: FileSystem;
  readonly lockPath: string;
  readonly resource: string;
  readonly lockError: (reason: string) => L;
  readonly use: (verify: Effect.Effect<void, L>) => Effect.Effect<A, E>;
}) => {
  const { fs, lockPath, resource, lockError, use } = options;
  const name = `${resource.toLowerCase()} writer lock`;
  // Keep the descriptor open through release so its inode cannot be reused.
  const requireOwner = Effect.fnUntraced(function* (lock: File) {
    const [owned, current] = yield* Effect.all([lock.stat, fs.lstat(lockPath)]).pipe(
      Effect.mapError(() => lockError(`Cannot verify ${name}`)),
    );
    if (
      current.type !== "File" ||
      ByteSize.toBigInt(current.size) !== 0n ||
      current.dev !== owned.dev ||
      Option.isNone(owned.ino) ||
      Option.isNone(current.ino) ||
      current.ino.value !== owned.ino.value
    ) {
      return yield* Effect.fail(lockError(`${resource} writer lock ownership changed`));
    }
  });

  return withWriterAdmission({
    attempt: fs.open(lockPath, { flag: "wx", mode: 0o600 }).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "AlreadyExists",
        () => Effect.undefined,
      ),
      Effect.mapError((error) => lockError(`Cannot acquire ${name} (${error.reason.message})`)),
    ),
    timeout: () => lockError(`${resource} writer lock not acquired within five seconds`),
    use: (lock) => use(requireOwner(lock)),
    release: (lock) =>
      Effect.gen(function* () {
        yield* requireOwner(lock);
        yield* fs.remove(lockPath).pipe(Effect.mapError(() => lockError(`Cannot release ${name}`)));
      }),
  });
};
