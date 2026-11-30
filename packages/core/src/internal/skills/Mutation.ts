import { Schema } from "effect";

export class MutationExecutionError extends Schema.TaggedError<
  MutationExecutionError,
  { readonly brand: unique symbol }
>()("MutationExecutionError", {
  path: Schema.String,
  reason: Schema.String,
}) {}
