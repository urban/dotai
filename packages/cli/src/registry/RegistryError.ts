import { Runtime, Schema } from "effect";

export class RegistryError extends Schema.TaggedError<RegistryError>()("RegistryError", {
  reason: Schema.String,
  path: Schema.optionalKey(Schema.String),
}) {
  override readonly [Runtime.errorExitCode] = 1;
  override get message(): string {
    return this.path === undefined ? this.reason : `${this.path}: ${this.reason}`;
  }
}
export class RegistryInputError extends Schema.TaggedError<RegistryInputError>()(
  "RegistryInputError",
  {
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 2;
  override get message(): string {
    return this.reason;
  }
}

export const manualRecovery = (paths: ReadonlyArray<string>): string =>
  `Manual inspection required for: ${paths.join(", ")}. Stop Dotai writers and verify none is active. Preserve edits and back up current central state, affected ownership manifests and paths. Inspect only these paths and their ownership records; restore verified retained content or reconcile the affected records before retrying. Preserve unrelated state; never restore an entire old central-state backup over later updates. A stale writer lock may be removed only after verifying no writer remains active.`;
