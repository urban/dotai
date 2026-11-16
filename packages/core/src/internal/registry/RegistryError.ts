export { RegistryError, RegistryInputError } from "../../Registry";

export const manualRecovery = (paths: ReadonlyArray<string>): string =>
  `Manual inspection required for: ${paths.join(", ")}. Stop Dotai writers and verify none is active. Preserve edits and back up current central state, affected ownership manifests and paths. Inspect only these paths and their ownership records; restore verified retained content or reconcile the affected records before retrying. Preserve unrelated state; never restore an entire old central-state backup over later updates. A stale writer lock may be removed only after verifying no writer remains active.`;
