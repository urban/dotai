type PlatformError = import("effect/PlatformError").PlatformError;

export const cliVersion = "0.0.0";

export const renderPlatformFailureReason = (error: PlatformError): string => {
  const parts = [error.reason.message];

  if ("pathOrDescriptor" in error.reason && typeof error.reason.pathOrDescriptor === "string") {
    parts.push(`Path: ${error.reason.pathOrDescriptor}`);
  }

  return parts.join(" ");
};
