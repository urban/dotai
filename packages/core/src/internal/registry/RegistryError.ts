import { isPlatformError } from "effect/PlatformError";

export { RegistryError, RegistryInputError } from "../../Registry.js";

/** Retain the affected path without exposing the adapter's exception or method name. */
export const registryFailureReason = (error: { readonly message: string }): string => {
  if (!isPlatformError(error)) {
    return error.message;
  }
  const { reason } = error;
  const path =
    "pathOrDescriptor" in reason && typeof reason.pathOrDescriptor === "string"
      ? reason.pathOrDescriptor
      : undefined;
  const message =
    reason._tag === "NotFound"
      ? "Path not found"
      : reason._tag === "PermissionDenied"
        ? "Permission denied"
        : reason.message;
  return path === undefined ? message : `${message}: ${path}`;
};

export const manualRecovery = (paths: ReadonlyArray<string>): string =>
  `Manual inspection required for: ${paths.join(", ")}. Stop Dotai writers and verify none is active. Preserve edits and back up current central state, affected ownership manifests and paths. Inspect only these paths and their ownership records; restore verified retained content or reconcile the affected records before retrying. Preserve unrelated state; never restore an entire old central-state backup over later updates. A stale writer lock may be removed only after verifying no writer remains active.`;
