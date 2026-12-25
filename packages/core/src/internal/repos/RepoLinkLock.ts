import { ByteSize, Clock, Effect, Option } from "effect";
import { RepoTrackingError } from "../../Repos.js";

type FileSystem = import("effect/FileSystem").FileSystem;
type File = import("effect/FileSystem").File;

export const withRepoLinkLock = <A, E>(options: {
  readonly fs: FileSystem;
  readonly lockPath: string;
  readonly operation: RepoTrackingError["operation"];
  readonly use: (verify: Effect.Effect<void, RepoTrackingError>) => Effect.Effect<A, E>;
}) => {
  const { fs, lockPath, operation, use } = options;
  const lockError = (reason: string) =>
    RepoTrackingError.make({
      operation,
      reason: `${reason} at ${lockPath}. Stop repository writers and verify none is active before removing a stale lock. Inspect affected links before retrying.`,
    });

  const timeout = () => lockError("Repository writer lock not acquired within five seconds");
  const acquire = Effect.gen(function* () {
    const deadline = (yield* Clock.monotonicTimeNanos) + 5_000_000_000n;
    while ((yield* Clock.monotonicTimeNanos) < deadline) {
      const lock = yield* fs.open(lockPath, { flag: "wx", mode: 0o600 }).pipe(
        Effect.catchIf(
          (error) => error.reason._tag === "AlreadyExists",
          () => Effect.undefined,
        ),
        Effect.mapError((error) =>
          lockError(`Cannot acquire repository writer lock (${error.reason.message})`),
        ),
      );
      if (lock !== undefined) {
        return { lock, deadline };
      }
      if ((yield* Clock.monotonicTimeNanos) >= deadline) {
        break;
      }
      yield* Effect.interruptible(Effect.sleep("50 millis"));
    }
    return yield* timeout();
  });

  // Keep the descriptor open through release so its inode cannot be reused.
  const requireOwner = (lock: File) =>
    Effect.gen(function* () {
      const owned = yield* lock.stat;
      const current = yield* fs.lstat(lockPath);
      if (
        current.type !== "File" ||
        ByteSize.toBigInt(current.size) !== 0n ||
        current.dev !== owned.dev ||
        Option.isNone(owned.ino) ||
        Option.isNone(current.ino) ||
        current.ino.value !== owned.ino.value
      ) {
        return yield* lockError("Repository writer lock ownership changed");
      }
    }).pipe(
      Effect.catchTag("PlatformError", () =>
        Effect.fail(lockError("Cannot verify repository writer lock")),
      ),
    );

  return Effect.scoped(
    Effect.acquireUseRelease(
      acquire,
      ({ lock, deadline }) =>
        Effect.gen(function* () {
          // Check inside the bracket so a late successful open still gets released.
          if ((yield* Clock.monotonicTimeNanos) >= deadline) {
            return yield* timeout();
          }
          return yield* use(requireOwner(lock));
        }),
      ({ lock }) =>
        requireOwner(lock).pipe(
          Effect.andThen(fs.remove(lockPath)),
          Effect.catchTag("PlatformError", () =>
            Effect.fail(lockError("Cannot release repository writer lock")),
          ),
        ),
    ),
  );
};
