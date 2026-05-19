import type { PlatformError } from "effect/PlatformError";

import { renderNoMutationNoop, renderReadOnlyFailure } from "../OutputFormatter";

export const cliVersion = "0.0.0";

export const formatActionLabel = (action: "install" | "uninstall" | "update"): string =>
  `${action.slice(0, 1).toUpperCase()}${action.slice(1)}`;

export const renderSelectionCancelled = (
  action: "install" | "uninstall" | "update",
  target: {
    readonly lockfilePath: string;
    readonly rootPath: string;
    readonly targetKind: "local" | "global";
  },
  source?: string,
): string =>
  renderNoMutationNoop(`${formatActionLabel(action)} selection was cancelled.`, {
    lockfilePath: target.lockfilePath,
    source,
    target,
  });

export const renderNoEligibleSelection = (
  action: "install" | "uninstall" | "update",
  target: {
    readonly lockfilePath: string;
    readonly rootPath: string;
    readonly targetKind: "local" | "global";
  },
  source?: string,
): string =>
  renderNoMutationNoop(`No operator-visible skills are available to ${action}.`, {
    lockfilePath: target.lockfilePath,
    source,
    target,
  });

export const renderPlatformFailureReason = (error: PlatformError): string => {
  const parts = [error.reason.message];

  if ("pathOrDescriptor" in error.reason && typeof error.reason.pathOrDescriptor === "string") {
    parts.push(`Path: ${error.reason.pathOrDescriptor}`);
  }

  return parts.join(" ");
};

export const renderReadFailure = (
  headline: string,
  context: Parameters<typeof renderReadOnlyFailure>[1],
  error: PlatformError,
): string => renderReadOnlyFailure(headline, context, [renderPlatformFailureReason(error)]);
