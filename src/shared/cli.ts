import { dual } from "effect/Function";

type PlatformError = import("effect/PlatformError").PlatformError;

import { renderNoMutationNoop, renderReadOnlyFailure } from "../OutputFormatter";

export const cliVersion = "0.0.0";

export const formatActionLabel = (action: "install" | "uninstall" | "update"): string =>
  `${action.slice(0, 1).toUpperCase()}${action.slice(1)}`;

type Action = "install" | "uninstall" | "update";
type SelectionTarget = {
  readonly lockfilePath: string;
  readonly rootPath: string;
  readonly targetKind: "local" | "global";
};

const renderSelectionCancelledImpl = (
  action: Action,
  target: SelectionTarget,
  source?: string,
): string =>
  renderNoMutationNoop(`${formatActionLabel(action)} selection was cancelled.`, {
    lockfilePath: target.lockfilePath,
    source,
    target,
  });

export const renderSelectionCancelled: {
  (target: SelectionTarget, source?: string): (action: Action) => string;
  (action: Action, target: SelectionTarget, source?: string): string;
} = dual((args) => typeof args[0] === "string", renderSelectionCancelledImpl);

const renderNoEligibleSelectionImpl = (
  action: Action,
  target: SelectionTarget,
  source?: string,
): string =>
  renderNoMutationNoop(`No operator-visible skills are available to ${action}.`, {
    lockfilePath: target.lockfilePath,
    source,
    target,
  });

export const renderNoEligibleSelection: {
  (target: SelectionTarget, source?: string): (action: Action) => string;
  (action: Action, target: SelectionTarget, source?: string): string;
} = dual((args) => typeof args[0] === "string", renderNoEligibleSelectionImpl);

export const renderPlatformFailureReason = (error: PlatformError): string => {
  const parts = [error.reason.message];

  if ("pathOrDescriptor" in error.reason && typeof error.reason.pathOrDescriptor === "string") {
    parts.push(`Path: ${error.reason.pathOrDescriptor}`);
  }

  return parts.join(" ");
};

type ReadFailureContext = Parameters<typeof renderReadOnlyFailure>[1];

export const renderReadFailure: {
  (context: ReadFailureContext, error: PlatformError): (headline: string) => string;
  (headline: string, context: ReadFailureContext, error: PlatformError): string;
} = dual(3, (headline: string, context: ReadFailureContext, error: PlatformError): string =>
  renderReadOnlyFailure(headline, context, [renderPlatformFailureReason(error)]),
);
