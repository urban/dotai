import { styleText } from "node:util";
import { CliOutput } from "effect/cli";
import { Console, Option } from "effect";

import { heading, indent, detail, nameText, success, muted, problem } from "./Output.js";

const defaults = CliOutput.defaultFormatter({ colors: false });
type Doc = Parameters<typeof defaults.formatHelpDoc>[0];

const flags = (label: string, items: Doc["flags"] = []) => {
  if (items.length === 0) {
    return [];
  }
  return [
    "",
    heading(label),
    ...items.flatMap((item) => {
      const flag = success(["--" + item.name, ...item.aliases].join(", "));
      const value = item.type === "boolean" ? "" : " " + muted(item.type);
      const description = Option.getOrElse(item.description, () => "").replace(
        / \(choices: .*\)$/,
        "",
      );
      const suffix =
        item.defaultValue === undefined || item.defaultValue === false
          ? ""
          : " (default: " + JSON.stringify(item.defaultValue) + ")";
      return [
        indent(flag + value),
        ...(description.length > 0 ? [detail(description + suffix)] : []),
      ];
    }),
  ];
};

const formatter: CliOutput.Formatter = {
  formatCliError: defaults.formatCliError,
  formatError: defaults.formatError,
  formatVersion: defaults.formatVersion,
  formatErrors: (errors) => problem(errors.map(defaults.formatCliError).join("\n")),
  formatHelpDoc: (doc) =>
    [
      heading("Usage"),
      indent(nameText(doc.usage)),
      ...(doc.description.length > 0 ? ["", indent(doc.description)] : []),
      ...(doc.subcommands ?? []).flatMap((group) => [
        "",
        heading(group.group ?? "Subcommands"),
        ...group.commands.flatMap((cmd) => {
          const left = cmd.name + (cmd.alias !== undefined ? ", " + cmd.alias : "");
          const desc = cmd.shortDescription ?? cmd.description;
          return left.length <= 16 && desc.length + 20 <= (process.stdout.columns || 96)
            ? ["  " + nameText(left.padEnd(18)) + desc]
            : [indent(nameText(left)), detail(desc)];
        }),
      ]),
      ...(doc.args !== undefined && doc.args.length > 0
        ? [
            "",
            heading("Arguments"),
            ...doc.args.flatMap((arg) => [
              indent(
                nameText(arg.name + (arg.variadic ? "..." : "")) +
                  "  " +
                  muted(arg.type + (arg.required ? "" : " (optional)")),
              ),
              ...(Option.isSome(arg.description) ? [detail(arg.description.value)] : []),
            ]),
          ]
        : []),
      ...flags("Flags", doc.flags),
      ...flags("Inherited flags", doc.inheritedFlags),
      ...(doc.examples !== undefined && doc.examples.length > 0
        ? [
            "",
            heading("Examples"),
            ...doc.examples.flatMap((example) => [
              indent(nameText(example.command)),
              ...(example.description !== undefined ? [detail(example.description)] : []),
            ]),
          ]
        : []),
      ...flags("Global flags", doc.globalFlags),
    ]
      .join("\n")
      .replaceAll(/\n\n\n+/g, "\n\n"),
};

// Parse failures belong on stderr. Offer the exact help command instead of
// printing the entire manual before the offending argument.
export const presenter: CliOutput.Presenter = {
  present: (event) => {
    if (event._tag === "Help") {
      return Console.log(formatter.formatHelpDoc(event.helpDoc));
    }
    if (event._tag === "Version") {
      return Console.log(formatter.formatVersion(event.name, event.version));
    }
    const stream = process.stderr;
    const usage = (title: string, command: string) =>
      [
        styleText("bold", title, { stream }),
        indent({
          text: styleText("cyan", command, { stream }),
          spaces: 2,
          columns: stream.columns || 0,
        }),
      ].join("\n");
    return Console.error(
      [
        formatter.formatErrors(event.errors),
        usage("USAGE", event.helpDoc.usage),
        usage("HELP", event.commandPath.join(" ") + " --help"),
      ].join("\n\n"),
    );
  },
};
