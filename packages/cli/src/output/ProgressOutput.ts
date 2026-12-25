import { CliOutput } from "effect/cli";
import { danger, indent, muted, printableName, success, warn } from "./Output.js";

export type ProgressRow = { readonly name: string; readonly details?: ReadonlyArray<string> } & (
  | { readonly status: "Pending" | "Queued" }
  | { readonly status: "Current"; readonly label?: string }
  | { readonly status: "Active" | "Changed" | "Skipped"; readonly label: string }
);

export const renderProgress = ({
  rows,
  frame,
  summary,
  columns = 0,
}: {
  readonly rows: ReadonlyArray<ProgressRow>;
  readonly frame: string;
  readonly summary?: string | undefined;
  readonly columns?: number | undefined;
}) => {
  const entries = rows.map((row) => {
    const name = printableName(row.name);
    const width = CliOutput.displayWidth(name);
    const display =
      columns > 0 && width + 2 > columns
        ? indent({ text: name, spaces: 2, columns }).slice(2)
        : name;
    return { row, name: display, width };
  });
  const longest = entries.reduce((max, entry) => Math.max(max, entry.width), 0);
  const line = ({ row, name, width }: (typeof entries)[number]) => {
    const label = (text: string) =>
      columns > 0 && 2 + longest + 4 + CliOutput.displayWidth(text) > columns
        ? "\n" + indent({ text, spaces: 4, columns })
        : " ".repeat(longest - width + 4) + text;
    switch (row.status) {
      case "Pending":
        return muted("○ " + name);
      case "Queued":
        return danger("↓ " + name + label("queued"));
      case "Active":
        return warn(frame + " " + name + label(row.label));
      case "Current":
        return muted("✓ " + name + (row.label === undefined ? "" : label(row.label)));
      case "Changed":
        return success("✓ " + name + label(row.label));
      case "Skipped":
        return danger("! " + name + label(row.label));
      default: {
        const exhaustive: never = row;
        return exhaustive;
      }
    }
  };
  const lines = entries.flatMap((entry) => [line(entry), ...(entry.row.details ?? [])]);
  return summary === undefined ? lines.join("\n") : [...lines, "", summary].join("\n");
};

export type CompletedEntry = {
  readonly name: string;
  readonly details?: ReadonlyArray<string>;
} & ({ readonly changed: boolean; readonly label: string } | { readonly skipReason: string });

/** Single results and read-only inspections have no change totals. */
export const renderCompletedBatch = ({
  entries,
  verb,
  columns = process.stdout.columns,
}: {
  readonly entries: ReadonlyArray<CompletedEntry>;
  readonly verb?: string;
  readonly columns?: number;
}) => {
  const rows = entries.map((entry): ProgressRow =>
    "skipReason" in entry
      ? { ...entry, status: "Skipped", label: "Skipped · " + entry.skipReason }
      : { ...entry, status: entry.changed ? "Changed" : "Current" },
  );
  const changed = rows.filter((row) => row.status === "Changed").length;
  const skipped = rows.filter((row) => row.status === "Skipped").length;
  const current = entries.length - changed - skipped;
  const counts = [
    ...(changed > 0 && verb !== undefined ? [success(`${changed} ${verb}`)] : []),
    ...(current > 0 ? [muted(`${current} unchanged`)] : []),
    ...(skipped > 0 ? [danger(`${skipped} skipped`)] : []),
  ];
  return renderProgress({
    rows,
    frame: "",
    columns,
    summary: entries.length > 1 && verb !== undefined ? counts.join(muted("  ·  ")) : undefined,
  });
};
