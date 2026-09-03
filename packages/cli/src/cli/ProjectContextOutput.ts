type MissingHomeDirectoryError = import("../runtime/RuntimeDirectories").MissingHomeDirectoryError;
type NormalizedSource = import("../source/Source").NormalizedSource;
type ProjectContextApplicationError =
  import("../project-context/ProjectContextSync").ProjectContextApplicationError;
type ProjectContextApplyReceipt =
  import("../project-context/ProjectContextSync").ProjectContextApplyReceipt;
type ProjectContextDesiredSetInvalidError =
  import("../project-context/ProjectContextSync").ProjectContextDesiredSetInvalidError;
type ProjectContextPlan = import("../project-context/ProjectContextPlan").ProjectContextPlan;
type ProjectContextPreflightError =
  import("../project-context/ProjectContextSync").ProjectContextPreflightError;
type ProjectContextSyncPreview =
  import("../project-context/ProjectContextSync").ProjectContextSyncPreview;
type ProjectContextTarget = import("../project-context/ProjectContextTarget").ProjectContextTarget;
type ProjectContextStatusReport =
  import("../project-context/ProjectContextStatus").ProjectContextStatusReport;
type ProjectContextStatusInspectionError =
  import("../project-context/ProjectContextStatus").ProjectContextStatusInspectionError;

type ProjectContextCliError =
  | MissingHomeDirectoryError
  | ProjectContextApplicationError
  | ProjectContextDesiredSetInvalidError
  | ProjectContextPreflightError;

const renderNames = (names: ReadonlyArray<string>): ReadonlyArray<string> =>
  names.length === 0 ? ["- (none)"] : names.map((name) => `- ${name}`);

const namesFor = (
  plan: ProjectContextPlan,
  tag: ProjectContextPlan["steps"][number]["_tag"],
): ReadonlyArray<string> =>
  plan.steps.filter((step) => step._tag === tag).map((step) => step.skill.name);

const renderSource = (source: NormalizedSource): string => {
  if (source._tag === "LocalSource") {
    return source.filepath;
  }

  const details = [
    source.URL,
    ...(source.ref === undefined ? [] : [`ref ${source.ref}`]),
    ...(source.subpath === undefined ? [] : [`path ${source.subpath}`]),
  ];

  return details.join("; ");
};

const renderToolboxStatus = (toolbox: ProjectContextStatusReport["toolboxes"][number]): string => {
  switch (toolbox._tag) {
    case "Current":
      return `- ${toolbox.name}: current`;
    case "Drifted":
      return `- ${toolbox.name}: drifted (${toolbox.actualDigest})`;
    case "Missing":
      return `- ${toolbox.name}: missing`;
    case "Invalid":
      return `- ${toolbox.name}: invalid (${toolbox.reason})`;
  }
};

const renderRoutingStatus = (routing: ProjectContextStatusReport["routing"]): string => {
  switch (routing._tag) {
    case "Current":
      return "current";
    case "Drifted":
      return "drifted";
    case "Malformed":
      return `malformed (${routing.reason})`;
  }
};

const renderSynchronizationStatus = (
  synchronization: ProjectContextStatusReport["synchronization"],
): string => {
  switch (synchronization._tag) {
    case "Synchronized":
      return "synchronized";
    case "OutOfSync":
      return "out of sync";
    case "Unknown":
      return `unknown (${synchronization.reason})`;
  }
};

export const renderProjectContextStatus = (report: ProjectContextStatusReport): string => {
  const registryLines =
    report.registry._tag === "Empty"
      ? ["Registry: empty", "No managed project context."]
      : report.registry._tag === "Invalid"
        ? [`Registry: invalid (${report.registry.reason})`, "Recorded source: unavailable"]
        : [
            "Registry: valid",
            `Recorded source: ${renderSource(report.registry.registry.source)}`,
            `Source availability: ${report.source._tag === "Available" ? "available" : "unavailable"}`,
            ...(report.source._tag === "Unavailable"
              ? [`Source warning: ${report.source.reason}`]
              : []),
          ];

  return [
    "Project context status",
    `Target: ${report.target.rootPath}`,
    ...registryLines,
    "Managed current skills:",
    ...renderNames(report.managedCurrent),
    "Managed retired skills:",
    ...renderNames(report.managedRetired),
    ...(report.managedUnclassified.length === 0
      ? []
      : [
          "Managed skills with unavailable classification:",
          ...renderNames(report.managedUnclassified),
        ]),
    "Local toolboxes:",
    ...(report.toolboxes.length === 0 ? ["- (none)"] : report.toolboxes.map(renderToolboxStatus)),
    "Registry entries drifted from source:",
    ...renderNames(report.sourceDrift),
    `Routing: ${renderRoutingStatus(report.routing)}`,
    "Unmanaged destination conflicts:",
    ...renderNames(report.conflicts),
    "Ignored managed paths (advisory):",
    ...renderNames(report.ignoredPaths),
    `Synchronization: ${renderSynchronizationStatus(report.synchronization)}`,
    ...renderPaths(report.target),
  ].join("\n");
};

export const renderProjectContextStatusError = (
  error: MissingHomeDirectoryError | ProjectContextStatusInspectionError,
): string => {
  switch (error._tag) {
    case "MissingHomeDirectoryError":
      return `error: ${error.message}`;
    case "ProjectContextStatusInspectionError":
      return `error: ${error.operation} failed for ${error.path}: ${error.reason}`;
  }
};

const renderPaths = (target: ProjectContextTarget): ReadonlyArray<string> => [
  `Routing path: ${target.routingPath}`,
  `Registry path: ${target.registryPath}`,
  `Installed project-skills path: ${target.skillsPath}`,
];

const renderPlanSections = (plan: ProjectContextPlan): ReadonlyArray<string> => [
  "Skills to add:",
  ...renderNames(namesFor(plan, "Add")),
  "Current skills to replace from source:",
  ...renderNames(namesFor(plan, "Replace")),
  "Retired skills to retain from tracked local copies:",
  ...renderNames(namesFor(plan, "RetainRetired")),
  "Managed skills to delete:",
  ...renderNames(namesFor(plan, "Delete")),
];

export const renderProjectContextPreview = (input: {
  readonly prepared: {
    readonly registry: { readonly source: NormalizedSource };
    readonly source: NormalizedSource;
    readonly target: ProjectContextTarget;
  };
  readonly preview: ProjectContextSyncPreview;
}): string =>
  [
    "Project context synchronization preview",
    `Target: ${input.prepared.target.rootPath}`,
    `Source: ${renderSource(input.prepared.source)}`,
    ...(input.preview.plan.sourceChanged
      ? [
          `Source change: ${renderSource(input.prepared.registry.source)} -> ${renderSource(input.prepared.source)}`,
        ]
      : []),
    ...renderPlanSections(input.preview.plan),
    ...renderPaths(input.prepared.target),
  ].join("\n");

export const renderProjectContextReceipt = (receipt: ProjectContextApplyReceipt): string =>
  [
    "Project context synchronized",
    `Target: ${receipt.target.rootPath}`,
    `Source: ${renderSource(receipt.registry.source)}`,
    "Added skills:",
    ...renderNames(namesFor(receipt.plan, "Add")),
    "Replaced current skills:",
    ...renderNames(namesFor(receipt.plan, "Replace")),
    "Retained retired skills:",
    ...renderNames(namesFor(receipt.plan, "RetainRetired")),
    "Deleted skills:",
    ...renderNames(namesFor(receipt.plan, "Delete")),
    ...renderPaths(receipt.target),
    "Review and commit the resulting Git changes.",
  ].join("\n");

export const renderProjectContextNoop = (target: ProjectContextTarget): string =>
  ["No changes", `Target: ${target.rootPath}`, "Project context is already synchronized."].join(
    "\n",
  );

export const renderProjectContextDeclined = (target: ProjectContextTarget): string =>
  ["Synchronization declined", `Target: ${target.rootPath}`, "No changes were made."].join("\n");

export const renderProjectContextCancelled = (): string =>
  "Project context synchronization cancelled.\nNo changes were made.";

export const renderProjectContextError = (error: ProjectContextCliError): string => {
  switch (error._tag) {
    case "MissingHomeDirectoryError":
      return `error: ${error.message}`;
    case "ProjectContextDesiredSetInvalidError":
      return `error: ${error.reason}`;
    case "ProjectContextPreflightError":
      return `error: ${error.operation} failed for ${error.path}: ${error.reason}`;
    case "ProjectContextApplicationError":
      return [
        `error: ${error.operation} failed for ${error.path}: ${error.reason}`,
        ...(error.partialState
          ? ["The project working tree may contain partial changes; review it before retrying."]
          : ["No changes were made."]),
      ].join("\n");
  }
};
