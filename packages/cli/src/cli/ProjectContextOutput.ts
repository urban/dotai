type PreparedProjectContextSync =
  import("../project-context/ProjectContextSync").PreparedProjectContextSync;
type ProjectContextApplyReceipt =
  import("../project-context/ProjectContextSync").ProjectContextApplyReceipt;
type ProjectContextSyncPreview =
  import("../project-context/ProjectContextSync").ProjectContextSyncPreview;
type ProjectContextPlan = import("../project-context/ProjectContextPlan").ProjectContextPlan;
type ProjectContextTarget = import("../project-context/ProjectContextTarget").ProjectContextTarget;
type ProjectContextStatusReport =
  import("../project-context/ProjectContextStatus").ProjectContextStatusReport;
type ProjectContextStatusInspectionError =
  import("../project-context/ProjectContextStatus").ProjectContextStatusInspectionError;
type ProjectContextCliError =
  | import("../project-context/ProjectContextSync").ProjectContextApplicationError
  | import("../project-context/ProjectContextSync").ProjectContextDesiredSetInvalidError
  | import("../project-context/ProjectContextSync").ProjectContextPreflightError
  | import("../runtime/RuntimeDirectories").MissingHomeDirectoryError;
type SkillSnapshot = import("../source/SkillSnapshot").SkillSnapshot;
export const renderProjectContextVersion = (snapshot: SkillSnapshot): string =>
  (snapshot.kind === "git" ? snapshot.commit + "; " : "") + "sha256:" + snapshot.digest.sha256;
const renderNames = (names: ReadonlyArray<string>): ReadonlyArray<string> =>
  names.length === 0 ? ["- (none)"] : names.map((name) => `- ${name}`);
const renderPlanSections = (plan: ProjectContextPlan): ReadonlyArray<string> => [
  "Skills to add:",
  ...renderNames(plan.steps.filter((step) => step._tag === "Add").map((step) => step.skill.name)),
  "Skills to update:",
  ...renderNames(
    plan.steps.filter((step) => step._tag === "Replace").map((step) => step.skill.name),
  ),
  "Skills to remove:",
  ...renderNames(
    plan.steps.filter((step) => step._tag === "Delete").map((step) => step.skill.name),
  ),
  ...(plan.sourceChanged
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
    ...renderPlanSections(input.preview.plan),
    ...input.prepared.diagnostics.map(
      (diagnostic) => `Blocked/unavailable: ${diagnostic.name}: ${diagnostic.reason}`,
    ),
  ].join("\n");
export const renderProjectContextReceipt = (receipt: ProjectContextApplyReceipt): string =>
  [
    "Project context applied",
    `Target: ${receipt.target.rootPath}`,
    ...renderPlanSections(receipt.plan),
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
    "Manifest: " + (report.registry._tag === "Empty" ? "empty" : "valid v2"),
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
    | import("../runtime/RuntimeDirectories").MissingHomeDirectoryError
    | ProjectContextStatusInspectionError,
): string =>
  error._tag === "MissingHomeDirectoryError"
    ? `error: ${error.message}`
    : `error: ${error.operation} failed for ${error.path}: ${error.reason}`;
