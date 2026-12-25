import { styleText } from "node:util";
import { CliOutput } from "effect/cli";
import wrapAnsi from "wrap-ansi";
import manifest from "@urban/dotai/package.json" with { type: "json" };

type PlatformError = import("effect/PlatformError").PlatformError;

export const cliVersion = manifest.version;

export const renderPlatformFailureReason = (error: PlatformError): string => {
  const parts = [error.reason.message];

  if ("pathOrDescriptor" in error.reason && typeof error.reason.pathOrDescriptor === "string") {
    parts.push(`Path: ${error.reason.pathOrDescriptor}`);
  }

  return parts.join(" ");
};

// User-selected names and paths can contain line breaks and terminal controls.
export const printableName = (value: string) => value.replaceAll(/\p{Cc}/gu, "�");
export const nameText = (value: string) => styleText("cyan", value);
export const muted = (value: string) => styleText("gray", value);
export const success = (value: string) => styleText("green", value);
export const warn = (value: string) => styleText("yellow", value);
export const danger = (value: string) => styleText("red", value);

export const heading = (input: string | { readonly label: string; readonly count: number }) => {
  const label = typeof input === "string" ? input : input.label;
  const count = typeof input === "string" ? "" : "  " + muted(String(input.count));
  return styleText("bold", label.toUpperCase()) + count;
};

// Wrap prose only when the destination has a known width. Piped diagnostics
// and paths must remain usable without stitching terminal lines back together.
export const indent = (
  input: string | { readonly text: string; readonly spaces: number; readonly columns: number },
): string => {
  const { text, spaces, columns } =
    typeof input === "string" ? { text: input, spaces: 2, columns: process.stdout.columns } : input;
  const prefix = " ".repeat(spaces);
  const body = columns > 0 ? wrapAnsi(text, Math.max(1, columns - spaces), { hard: true }) : text;
  return body
    .split("\n")
    .map((line) => prefix + line)
    .join("\n");
};

export const detail = (text: string) =>
  indent({ text, spaces: 4, columns: process.stdout.columns });

// Column widths include a two-space gutter. Long names and narrow terminals
// fall back to an indented continuation instead of merging adjacent fields.
type Column = readonly [value: string, width: number];
export const row = ({
  cells,
  last,
  columns = process.stdout.columns,
}: {
  readonly cells: readonly [Column, ...Array<Column>];
  readonly last: string;
  readonly columns?: number;
}) => {
  let line = "  ";
  for (const [value, width] of cells) {
    line += value + " ".repeat(Math.max(2, width - CliOutput.displayWidth(value)));
  }
  if (columns > 0 && CliOutput.displayWidth(line + last) > columns) {
    return [
      indent({ text: cells[0][0], spaces: 2, columns }),
      indent({
        text: [...cells.slice(1).map(([value]) => value), last].join("  "),
        spaces: 4,
        columns,
      }),
    ].join("\n");
  }
  return line + last;
};

export const noChange = (reason: string) => [heading("No changes"), indent(reason)].join("\n");
export const cancelled = "\n\n  Cancelled. No changes made.";
export const retained = (item: { readonly path: string; readonly reason: string }) =>
  ["", warn(heading("Backup retained")), indent(item.path), detail(item.reason)].join("\n");

export const problem = (
  input: string | { readonly reason: string; readonly retry: string | undefined },
) => {
  const { reason, retry } = typeof input === "string" ? { reason: input, retry: undefined } : input;
  const stream = process.stderr;
  const section = (label: string) => styleText("bold", label, { stream });
  return [
    styleText("red", section("ERROR"), { stream }),
    indent({ text: reason, spaces: 2, columns: stream.columns || 0 }),
    ...(retry === undefined
      ? []
      : [
          "",
          section("TRY"),
          indent({
            text: styleText("cyan", retry, { stream }),
            spaces: 2,
            columns: stream.columns || 0,
          }),
        ]),
  ].join("\n");
};
