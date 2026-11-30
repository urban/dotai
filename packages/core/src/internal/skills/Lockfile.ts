import { Schema } from "effect";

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

export class LockfileParseError extends Schema.TaggedError<
  LockfileParseError,
  { readonly brand: unique symbol }
>()("LockfileParseError", {
  lockfilePath: Schema.String,
  reason: Schema.String,
}) {}

export class LockfileWriteError extends Schema.TaggedError<
  LockfileWriteError,
  { readonly brand: unique symbol }
>()("LockfileWriteError", {
  lockfilePath: Schema.String,
  reason: Schema.String,
}) {}
