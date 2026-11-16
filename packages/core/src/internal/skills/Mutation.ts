import { Schema } from "effect";

export class MutationExecutionError extends Schema.TaggedError<MutationExecutionError>()(
  "MutationExecutionError",
  {
    path: Schema.String,
    reason: Schema.String,
  },
) {}
