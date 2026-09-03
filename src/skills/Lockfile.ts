import { Runtime, Schema } from "effect";

type NormalizedSource = import("../source/Source").NormalizedSource;

export interface LockEntry {
  readonly requiredBy: ReadonlyArray<string>;
  readonly implicit?: true;
  readonly source: NormalizedSource;
}

export interface DotaiLockfile {
  readonly skills: Readonly<Record<string, LockEntry>>;
  readonly version: 1;
}

export class LockfileParseError extends Schema.TaggedError<LockfileParseError>()(
  "LockfileParseError",
  {
    lockfilePath: Schema.String,
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class LockfileWriteError extends Schema.TaggedError<LockfileWriteError>()(
  "LockfileWriteError",
  {
    lockfilePath: Schema.String,
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}
