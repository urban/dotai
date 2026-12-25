import { renderCompletedBatch } from "./ProgressOutput.js";
import {
  heading,
  indent,
  detail,
  muted,
  nameText,
  noChange,
  retained,
  row,
  success,
  warn,
} from "./Output.js";

type Entry = import("@urban/dotai-core/Skills").ActivationListEntry;
type List = import("@urban/dotai-core/Skills").ListSkillsResult;
type Added = import("@urban/dotai-core/Skills").AddSkillsResult;
type Maintained = import("@urban/dotai-core/Skills").MaintainSkillsResult;
type Target = import("@urban/dotai-core/Skills").SkillTarget;

const title = (target: Target, count: number) =>
  heading({ label: target.kind === "global" ? "Global skills" : "Project skills", count });

const moved = "Updated the registered location of this project.";
const preserved = "Registrations and source files are unchanged.";

const targetFlags = (target: Target, explicit: boolean) => {
  if (target.kind === "global") {
    return " --global";
  }
  if (!explicit) {
    return "";
  }
  return " --target '" + target.rootPath.replaceAll("'", String.raw`'\''`) + "'";
};

const activation = (entry: Entry, flags: string, verbose: boolean) => {
  const name = nameText(entry.name + (entry.internal ? " [internal]" : ""));
  const state =
    entry.state === "current"
      ? success("Current")
      : warn(
          entry.state === "available"
            ? "Update available"
            : entry.state.charAt(0).toUpperCase() + entry.state.slice(1),
        );
  const lines = [
    entry.mode === "unmanaged"
      ? row({ cells: [[name, 33]], last: state })
      : row({
          cells: [
            [name, 23],
            [entry.mode === "copy" ? "Copied" : "Linked", 10],
          ],
          last: state,
        }),
  ];
  if (entry.description.length > 0) {
    lines.push(detail(entry.description));
  }
  if (entry.state === "current") {
    lines.push(
      detail(
        muted(
          entry.mode === "link"
            ? "Source edits affect every project linked to this skill."
            : "Refresh this copy to pick up changes.",
        ),
      ),
    );
  } else if (entry.mode === "copy" && entry.state === "available") {
    lines.push(
      detail("To update this copy, run " + nameText("dotai skills refresh " + entry.name + flags)),
    );
  } else if (entry.state === "locally modified") {
    lines.push(detail("Back up your edits before refreshing or removing this copy."));
  } else if (entry.detail.length > 0) {
    lines.push(detail(entry.detail));
  }
  if (verbose && entry.sourceLabel.length > 0) {
    lines.push(detail("Source    " + entry.sourceLabel));
  }
  return lines.join("\n");
};

export const renderSkillsList = (options: {
  readonly result: List;
  readonly all: boolean;
  readonly verbose: boolean;
  readonly explicitTarget: boolean;
}) => {
  const { result } = options;
  const entries = result.entries.filter((entry) => options.all || !entry.internal);
  const flags = targetFlags(result.target, options.explicitTarget);
  const lines = [title(result.target, entries.length)];
  if (result.target.kind === "local" || options.verbose) {
    lines.push(indent(result.target.rootPath));
  }
  if (result.reconciled) {
    lines.push(indent(moved));
  }
  if (entries.length === 0) {
    lines.push(
      indent(
        "No active skills here. Run " + nameText("dotai skills add" + flags) + " to choose skills.",
      ),
    );
  } else {
    if (lines.length > 1) {
      lines.push("");
    }
    lines.push(entries.map((entry) => activation(entry, flags, options.verbose)).join("\n\n"));
  }
  return lines.join("\n");
};

const outcome = (entry: Added["outcomes"][number] | Maintained["outcomes"][number]) => {
  const label =
    "mode" in entry
      ? (entry.mode === "link" ? "Linked" : "Copied") +
        (entry.status === "unchanged" ? "  Unchanged" : "")
      : {
          removed: "Removed",
          refreshed: "Refreshed",
          absent: "Already absent",
          unchanged: "Unchanged",
        }[entry.status];
  return {
    name: entry.name,
    changed: entry.status !== "unchanged" && entry.status !== "absent",
    label,
  };
};

export const renderActivationReceipt = ({
  result,
  action,
}: {
  readonly result: Added | Maintained;
  readonly action: "add" | "refresh" | "remove";
}) => {
  const { target, outcomes } = result;
  if (outcomes.length === 0) {
    return noChange("No skills selected.");
  }
  const activated = outcomes.find((entry) => entry.status === "added");
  const verb =
    action === "remove"
      ? "removed"
      : action === "refresh"
        ? "refreshed"
        : activated !== undefined && "mode" in activated && activated.mode === "link"
          ? "linked"
          : "copied";
  const lines = [
    title(target, outcomes.length),
    ...(target.kind === "global" ? [] : [indent(target.rootPath), ""]),
    renderCompletedBatch({ entries: outcomes.map(outcome), verb }),
  ];
  if (result.reconciled) {
    lines.push(indent(moved));
  }
  if (activated !== undefined && "mode" in activated) {
    lines.push(
      "",
      indent(
        activated.mode === "copy"
          ? "Copies stay independent. Refresh them to pick up changes."
          : "Edits affect the shared source. Links work on this machine only. You may need to reload your agent.",
      ),
    );
  }
  if (action === "remove") {
    lines.push("", indent(muted(preserved)));
  }
  return [...lines, ...result.retained.map(retained)].join("\n");
};

export const renderAllTargets = (results: ReadonlyArray<Maintained>) => {
  if (results.length === 0) {
    return noChange("No matching skills in known targets.");
  }
  return [
    heading({ label: "Removal targets", count: results.length }),
    renderCompletedBatch({
      verb: "updated",
      entries: results.map(({ target, outcomes, retained: backups }) => {
        const removed = outcomes.filter((entry) => entry.status === "removed").length;
        const names = outcomes.map((entry) =>
          entry.status === "removed" ? entry.name : `${entry.name} (${outcome(entry).label})`,
        );
        return {
          name: target.rootPath,
          changed: removed > 0,
          label:
            removed === 0
              ? "Unchanged"
              : `Removed ${removed} ${removed === 1 ? "skill" : "skills"}`,
          details: [
            detail((target.kind === "global" ? "Global" : "Project") + "  ·  " + names.join(", ")),
            ...backups.map(retained),
          ],
        };
      }),
    }),
    "",
    indent(muted(preserved)),
  ].join("\n");
};
