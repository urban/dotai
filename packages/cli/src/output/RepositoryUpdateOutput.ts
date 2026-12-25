import { renderCompletedBatch, renderProgress } from "./ProgressOutput.js";
import { danger, heading, indent, muted, nameText } from "./Output.js";

type ProgressRow = import("./ProgressOutput.js").ProgressRow;
type Result = import("@urban/dotai-core/Repos").ReposUpdateResult;
type Progress = import("@urban/dotai-core/Repos").RepositoryUpdateProgress;
type Row = Progress | { readonly name: string; readonly status: "Checking" };

const skipped = {
  NoRemote: "no remote",
  NoUpstream: "no upstream",
  CheckFailed: "check failed",
  CheckoutChanged: "checkout changed",
  PullFailed: "fast-forward failed",
} satisfies Record<Extract<Result, { status: "Skip" }>["reason"], string>;

const summary = (rows: ReadonlyArray<Row>): string => {
  let checking = 0;
  let queued = 0;
  let active = 0;
  let updated = 0;
  let current = 0;
  let skips = 0;
  for (const row of rows) {
    switch (row.status) {
      case "Checking":
        checking++;
        break;
      case "Queued":
        queued++;
        break;
      case "Updating":
        active++;
        break;
      case "Skip":
        skips++;
        break;
      case "Ok":
        if (row.changed) {
          updated++;
        } else {
          current++;
        }
        break;
    }
  }
  if (checking > 0) {
    return "Checking repos…  " + muted(`${rows.length - checking}/${rows.length}`);
  }
  const parts: Array<string> = [];
  if (active > 0 || (updated > 0 && queued > 0)) {
    parts.push(`${updated} of ${updated + active + queued} updated`);
  } else if (queued > 0) {
    parts.push(queued === 1 ? "1 update available" : `${queued} updates available`);
  }
  if (current > 0) {
    parts.push(`${current} up to date`);
  }
  if (skips > 0) {
    parts.push(danger(`${skips} skipped`));
  }
  return parts.join(muted("  ·  "));
};

const renderLive = (rows: ReadonlyArray<Row>, frame: string): string =>
  renderProgress({
    frame,
    summary: summary(rows),
    rows: rows.map((row): ProgressRow => {
      const { name } = row;
      switch (row.status) {
        case "Checking":
          return { name, status: "Pending" };
        case "Queued":
          return { name, status: "Queued" };
        case "Updating":
          return { name, status: "Active", label: "updating" };
        case "Ok":
          return row.changed
            ? { name, status: "Changed", label: "updated" }
            : { name, status: "Current" };
        case "Skip":
          return { name, status: "Skipped", label: "skipped · " + skipped[row.reason] };
        default: {
          const exhaustive: never = row;
          return exhaustive;
        }
      }
    }),
  });

export const renderReposUpdate = ({
  results,
  columns = process.stdout.columns,
}: {
  readonly results: ReadonlyArray<Result>;
  readonly columns?: number;
}): string =>
  [
    heading({ label: "Repository updates", count: results.length }),
    results.length === 0
      ? indent({
          text: "No checkouts to update. Add one with " + nameText("dotai repos add REPO") + ".",
          spaces: 2,
          columns,
        })
      : renderCompletedBatch({
          columns,
          verb: "updated",
          entries: results.map((result) =>
            result.status === "Skip"
              ? { name: result.name, skipReason: skipped[result.reason] }
              : {
                  name: result.name,
                  changed: result.changed,
                  label: result.changed ? "Updated" : "Already up to date",
                },
          ),
        }),
  ].join("\n");

export const repositoryUpdateDisplay = (names: ReadonlyArray<string>) => {
  const rows = new Map<string, Row>();
  for (const name of names) {
    rows.set(name, { name, status: "Checking" });
  }
  return {
    update: (row: Progress) => {
      rows.set(row.name, row);
    },
    render: (frame: string) => {
      const items = [...rows.values()];
      // The command prints the durable result once after the indicator closes.
      return items.some((item) => item.status !== "Ok" && item.status !== "Skip")
        ? renderLive(items, frame)
        : "";
    },
  };
};
