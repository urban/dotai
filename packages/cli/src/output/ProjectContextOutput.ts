type PreparedProjectContextSync = import("@urban/dotai-core/ProjectContext").PreparedContext;
type ProjectContextApplyReceipt = import("@urban/dotai-core/ProjectContext").ContextReceipt;
type ProjectContextSyncPreview = import("@urban/dotai-core/ProjectContext").ContextPreview;
type ProjectContextPlan = import("@urban/dotai-core/ProjectContext").ContextChanges;
type ProjectContextTarget = import("@urban/dotai-core/ProjectContext").ContextTarget;
type ProjectContextStatusReport = import("@urban/dotai-core/ProjectContext").ContextStatus;
type ProjectContextStatusInspectionError =
  import("@urban/dotai-core/ProjectContext").ProjectContextStatusInspectionError;
type ProjectContextCliError =
  | import("@urban/dotai-core/ProjectContext").ProjectContextApplicationError
  | import("@urban/dotai-core/ProjectContext").ProjectContextDesiredSetInvalidError
  | import("@urban/dotai-core/ProjectContext").ProjectContextPreflightError
  | import("@urban/dotai-core/CoreConfig").MissingHomeDirectoryError;
type SkillSnapshot = import("@urban/dotai-core/Registry").SkillVersion;
export const renderProjectContextVersion = (snapshot: SkillSnapshot): string =>
  (snapshot.kind === "git" ? snapshot.commit + "; " : "") + "sha256:" + snapshot.digest.sha256;
const renderNames = (names: ReadonlyArray<string>): ReadonlyArray<string> =>
  names.length === 0 ? ["- (none)"] : names.map((name) => `- ${name}`);
const renderPlanSections = (plan: ProjectContextPlan): ReadonlyArray<string> => [
  "Skills to add:",
  ...renderNames(plan.added),
  "Skills to update:",
  ...renderNames(plan.updated),
  "Skills to remove:",
  ...renderNames(plan.removed),
  ...(plan.catalogChanged
    ? ["Selected entries change catalog input while preserving matching original identity."]
    : []),
];
export const renderProjectContextPreview = (input: {
  readonly prepared: PreparedProjectContextSync;
  readonly preview: ProjectContextSyncPreview;
}): string =>
  [
    "Project context preview",
    `Target: ${input.prepared.target.rootPath}`,
    `Catalog: ${input.prepared.source.kind === "registry" ? "registered skills" : input.prepared.source.kind === "source" ? input.prepared.source.source : "owned project context"}`,
    ...renderPlanSections(input.preview.changes),
    ...input.prepared.diagnostics.map(
      (diagnostic) => `Blocked/unavailable: ${diagnostic.name}: ${diagnostic.reason}`,
    ),
  ].join("\n");
export const renderProjectContextReceipt = (receipt: ProjectContextApplyReceipt): string =>
  [
    "Project context applied",
    `Target: ${receipt.target.rootPath}`,
    ...renderPlanSections(receipt.changes),
    "Review and commit the resulting Git changes.",
  ].join("\n");
export const renderProjectContextNoop = (target: ProjectContextTarget): string =>
  `No changes\nTarget: ${target.rootPath}\nNo selected eligible context changes.`;
export const renderProjectContextDeclined = (target: ProjectContextTarget): string =>
  `Context changes declined\nTarget: ${target.rootPath}\nNo changes were made.`;
export const renderProjectContextCancelled = (): string =>
  "Project context cancelled.\nNo changes were made.";
export const renderProjectContextError = (error: ProjectContextCliError): string =>
  error._tag === "MissingHomeDirectoryError"
    ? `error: ${error.message}`
    : error._tag === "ProjectContextDesiredSetInvalidError"
      ? `error: ${error.reason}`
      : `error: ${error.operation} failed for ${error.path}: ${error.reason}${error._tag === "ProjectContextApplicationError" && error.partialState ? "\nThe working tree may contain partial changes; preserve edits and review Git/manual recovery before retrying." : ""}`;
export const renderProjectContextStatus = (report: ProjectContextStatusReport): string =>
  [
    "Project context status",
    "Target: " + report.target.rootPath,
    "Manifest: " + (!report.hasContext ? "empty" : "valid v2"),
    "Local toolboxes:",
    ...report.toolboxes.map(
      (toolbox) =>
        "- " +
        toolbox.name +
        ": " +
        toolbox._tag.toLowerCase() +
        (toolbox._tag === "Invalid" ? " (" + toolbox.reason + ")" : ""),
    ),
    "Recorded sources:",
    ...report.sources.flatMap((source) => [
      "- " + source.name + ": " + source.state + " (" + source.sourceLabel + ")",
      "  Installed: " + renderProjectContextVersion(source.snapshot),
      ...("available" in source
        ? ["  Available: " + renderProjectContextVersion(source.available)]
        : ["  " + source.reason]),
    ]),
    "Unmanaged context paths:",
    ...renderNames(report.conflicts),
    ...(report.git.state === "repository"
      ? [
          "Ignored managed paths (advisory):",
          ...renderNames(report.git.ignoredPaths),
          "Managed paths not tracked by Git (advisory):",
          ...renderNames(report.git.untrackedPaths),
        ]
      : ["Git tracking advisory: unavailable for this target."]),
    "Synchronization: " +
      report.synchronization.state +
      (report.synchronization.state === "unknown"
        ? " (" + report.synchronization.reason + ")"
        : ""),
  ].join("\n");
export const renderProjectContextStatusError = (
  error:
    | import("@urban/dotai-core/CoreConfig").MissingHomeDirectoryError
    | ProjectContextStatusInspectionError,
): string =>
  error._tag === "MissingHomeDirectoryError"
    ? `error: ${error.message}`
    : `error: ${error.operation} failed for ${error.path}: ${error.reason}`;
