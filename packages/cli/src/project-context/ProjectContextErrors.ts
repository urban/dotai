import { Runtime, Schema } from "effect";
export class ProjectContextPreflightError extends Schema.TaggedError<ProjectContextPreflightError>()(
  "ProjectContextPreflightError",
  { operation: Schema.String, path: Schema.String, reason: Schema.String },
) {
  override readonly [Runtime.errorExitCode] = 1;
}
export class ProjectContextDesiredSetInvalidError extends Schema.TaggedError<ProjectContextDesiredSetInvalidError>()(
  "ProjectContextDesiredSetInvalidError",
  { reason: Schema.String, skillName: Schema.optional(Schema.String) },
) {
  override readonly [Runtime.errorExitCode] = 1;
}
export class ProjectContextApplicationError extends Schema.TaggedError<ProjectContextApplicationError>()(
  "ProjectContextApplicationError",
  {
    operation: Schema.String,
    partialState: Schema.Boolean,
    path: Schema.String,
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}
