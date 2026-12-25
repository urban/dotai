import { renderCompletedBatch } from "./ProgressOutput.js";
import {
  heading,
  nameText,
  success,
  warn,
  muted,
  indent,
  detail,
  danger,
  row,
  problem,
  noChange,
} from "./Output.js";
type PreparedProjectContextSync = import("@urban/dotai-core/ProjectContext").PreparedContext;
type ProjectContextApplyReceipt = import("@urban/dotai-core/ProjectContext").ContextReceipt;
type ProjectContextSyncPreview = import("@urban/dotai-core/ProjectContext").ContextPreview;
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
const renderProjectContextVersion = (snapshot: SkillSnapshot): string =>
  (snapshot.kind === "git" ? snapshot.commit + "; " : "") + "sha256:" + snapshot.digest.sha256;
const planGroup = (title: string, items: ReadonlyArray<string>) =>
  items.length === 0
    ? []
    : [
        "",
        heading({ label: title, count: items.length }),
        ...items.map((name) => "  " + nameText(name)),
      ];
export const renderProjectContextPreview = (input: {
  readonly prepared: PreparedProjectContextSync;
  readonly preview: ProjectContextSyncPreview;
}): string => {
  const changes = input.preview.changes;
  const src = input.prepared.source;
  return [
    heading("Project context preview"),
    indent("Project   " + input.prepared.target.rootPath),
    indent(
      "Source    " +
        (src.kind === "registry"
          ? "Registry"
          : src.kind === "source"
            ? src.source
            : "Installed context"),
    ),
    ...planGroup("Add", changes.added),
    ...planGroup("Update", changes.updated),
    ...planGroup("Remove", changes.removed),
    ...(changes.catalogChanged
      ? ["", indent(warn("The project will use a different catalog."))]
      : []),
    ...input.prepared.diagnostics.map(
      (d) => indent(danger("Blocked") + "  " + nameText(d.name)) + "\n" + detail(d.reason),
    ),
    ...(changes.added.length > 0
      ? ["", indent("Copy these skills into .agents/context/ and update AGENTS.md.")]
      : changes.removed.length > 0
        ? ["", indent("Remove these project copies and their AGENTS.md routes.")]
        : ["", indent("Update selected copies in .agents/context/.")]),
    "",
  ].join("\n");
};
export const renderProjectContextReceipt = ({
  changes,
  target,
}: ProjectContextApplyReceipt): string => {
  const groups = [
    { label: "Added", names: changes.added },
    { label: "Updated", names: changes.updated },
    { label: "Removed", names: changes.removed },
  ].filter((group) => group.names.length > 0);
  const entries = groups.flatMap(({ label, names }) =>
    names.map((name) => ({ name, label, changed: true })),
  );
  if (entries.length === 0) {
    if (!changes.catalogChanged) {
      return "\n" + noChange("No changes applied.");
    }
    entries.push({ name: "Catalog", label: "Updated", changed: true });
  }
  return [
    "",
    heading({ label: "Project context", count: entries.length }),
    indent(target.rootPath),
    "",
    renderCompletedBatch({
      entries,
      verb:
        groups.length === 1 && groups[0] !== undefined ? groups[0].label.toLowerCase() : "changed",
    }),
    ...(changes.added.length > 0 || changes.removed.length > 0
      ? ["", indent("Updated AGENTS.md.")]
      : []),
    ...(changes.catalogChanged && groups.length > 0 ? ["", indent("Updated the catalog.")] : []),
    "",
    heading("Next step"),
    indent("Review and commit the project changes."),
    "  " + nameText("git status --short -- AGENTS.md .agents/context"),
  ].join("\n");
};
export const renderProjectContextNoop = (prepared: PreparedProjectContextSync): string => {
  const reason =
    prepared.diagnostics.length > 0
      ? "No eligible changes."
      : {
          remove: "No project skills installed.",
          sync: "No pending updates.",
          add: "No new skills to add.",
        }[prepared.mode];
  return [
    ...prepared.diagnostics.flatMap((diagnostic) => [
      danger(heading("Blocked")),
      indent(nameText(diagnostic.name)),
      detail(diagnostic.reason),
      "",
    ]),
    heading("No changes"),
    prepared.diagnostics.length === 0
      ? renderCompletedBatch({
          entries: [{ name: prepared.target.rootPath, changed: false, label: reason }],
        })
      : [indent(reason), indent(muted(prepared.target.rootPath))].join("\n"),
  ].join("\n");
};

export const renderProjectContextDeclined = (target: ProjectContextTarget): string =>
  "\n" + noChange("Plan declined. " + target.rootPath + " is unchanged.");
export const renderProjectContextError = (
  error: ProjectContextCliError | ProjectContextStatusInspectionError,
): string => {
  switch (error._tag) {
    case "MissingHomeDirectoryError":
      return problem(error.message);
    case "ProjectContextDesiredSetInvalidError":
      return problem(error.reason);
    default:
      return problem(
        [
          error.reason,
          `Could not ${error.operation} for ${error.path}.`,
          ...(error._tag === "ProjectContextApplicationError" && error.partialState
            ? [
                "The working tree may contain partial changes. Preserve edits and review Git recovery before retrying.",
              ]
            : []),
        ].join("\n"),
      );
  }
};
export const renderProjectContextStatus = ({
  report,
  verbose,
}: {
  readonly report: ProjectContextStatusReport;
  readonly verbose: boolean;
}): string => {
  const output = [
    heading("Project context"),
    indent(report.target.rootPath),
    ...(verbose
      ? [
          indent("Manifest         " + (report.hasContext ? "Valid v2" : "Empty")),
          indent("Synchronization  " + report.synchronization.state),
        ]
      : []),
    "",
    heading({ label: "Project skills", count: report.toolboxes.length }),
  ];
  if (report.toolboxes.length === 0) {
    output.push(
      indent(
        "No project guidance installed. Start with " +
          nameText("dotai context add --registry") +
          ".",
      ),
    );
  }
  const sources = new Map(report.sources.map((source) => [source.name, source]));
  for (const box of report.toolboxes) {
    const src = sources.get(box.name);
    const local =
      box._tag === "Current"
        ? success("Copy intact")
        : warn(box._tag === "Drifted" ? "Local edits" : "Copy " + box._tag.toLowerCase());
    const upstream =
      src?.state === "current"
        ? success("Source matches")
        : warn(
            src !== undefined
              ? {
                  "update-available": "Update available",
                  retired: "Source retired",
                  unavailable: "Source unavailable",
                  unverified: "Source unverified",
                  "identity-conflict": "Source conflict",
                }[src.state]
              : "Source unknown",
          );
    output.push(
      row({
        cells: [
          [nameText(box.name), 22],
          [local, 18],
        ],
        last: upstream,
      }),
    );
    if (box._tag === "Invalid") {
      output.push(detail(box.reason));
    }
    if (box._tag === "Drifted") {
      output.push(detail("Back up your edits before syncing."));
    }
    if (src !== undefined) {
      if ("reason" in src) {
        output.push(detail(src.reason));
      }
      if (verbose) {
        output.push(
          detail("Source     " + src.sourceLabel),
          detail("Installed  " + renderProjectContextVersion(src.snapshot)),
        );
        if ("available" in src) {
          output.push(detail("Available  " + renderProjectContextVersion(src.available)));
        }
      }
    }
  }
  if (report.synchronization.state === "unknown") {
    output.push(
      "",
      indent(warn(verbose ? report.synchronization.reason : "Some sources could not be compared.")),
    );
  }
  if (report.conflicts.length > 0) {
    output.push(
      "",
      warn(heading("Unmanaged paths")),
      ...report.conflicts.map((path) => indent(path)),
    );
  }
  if (report.git.state === "unavailable") {
    output.push("", heading("Git"), indent(warn("Git status unavailable.")));
  } else {
    const { ignoredPaths, untrackedPaths } = report.git;
    if (ignoredPaths.length > 0) {
      output.push("", warn(heading("Ignored by Git")), ...ignoredPaths.map((path) => indent(path)));
    }
    if (untrackedPaths.length > 0) {
      output.push(
        "",
        heading("Git") +
          "  " +
          warn(
            untrackedPaths.length +
              (untrackedPaths.length === 1 ? " untracked path" : " untracked paths"),
          ),
        ...untrackedPaths.map((path) => indent(path)),
        "",
        indent("Review and commit these paths to share the guidance with your team."),
      );
    }
    if (ignoredPaths.length === 0 && untrackedPaths.length === 0 && report.hasContext) {
      output.push("", heading("Git"), indent(success("No untracked or ignored context paths.")));
    }
  }
  return output.join("\n");
};
