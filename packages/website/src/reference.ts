import assert from "node:assert/strict";
import { Schema } from "effect";
import { notes } from "./command-notes.js";
import { article } from "./content.js";

const name = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/u));
const parameter = {
  name,
  description: Schema.NonEmptyString,
  type: Schema.NonEmptyString,
  required: Schema.Boolean,
  repeatable: Schema.Boolean,
  default: Schema.optionalKey(Schema.Union([Schema.Boolean, Schema.String, Schema.Finite])),
};
const Command = Schema.Struct({
  name,
  summary: Schema.NonEmptyString,
  examples: Schema.Array(
    Schema.Struct({
      command: Schema.NonEmptyString,
      description: Schema.optionalKey(Schema.String),
    }),
  ),
  arguments: Schema.Array(Schema.Struct(parameter)),
  flags: Schema.Array(
    Schema.Struct({
      ...parameter,
      scope: Schema.Literals(["Local", "Inherited", "Global"]),
      aliases: Schema.Array(name),
      metavar: Schema.optionalKey(Schema.String),
    }),
  ),
});
const Groups = Schema.NonEmptyArray(
  Schema.Struct({ name, commands: Schema.NonEmptyArray(Command) }),
);
export const decodeCommands = Schema.decodeEffect(Schema.fromJsonString(Groups));

const section = "Reference";
const href = (key: string) => `/docs/reference/${key.replace(" ", "/")}/`;
const sentences = (text: string) =>
  text
    .split("; ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(". ");
const block = (language: "sh" | "text", line: string) => ["```" + language, line, "```"].join("\n");

const describe = (input: (typeof Command.Type.arguments)[number], label: string) => {
  const details = [
    input.type,
    input.required ? "required" : "optional",
    ...(input.repeatable ? ["repeatable"] : []),
    ...(input.default === undefined || input.default === false
      ? []
      : [`\`${input.default}\` when omitted`]),
  ];
  return `- \`${label}\` (${details.join(", ")})  \n  ${sentences(input.description)}`;
};

const commandPage = (group: string, command: typeof Command.Type) => {
  const key = `${group} ${command.name}`;
  const title = `dotai ${key}`;
  const note = notes[key];
  assert.ok(note, `Add command notes for ${title}`);
  const args = command.arguments.map((arg) => {
    const value = `<${arg.name}${arg.repeatable ? "..." : ""}>`;
    return arg.required ? value : `[${value}]`;
  });
  const examples = command.examples.map(
    ({ description, command: line }) =>
      (description === undefined ? "" : description + "\n\n") + block("sh", line),
  );
  if (note.example !== undefined) {
    examples.push(block("sh", note.example));
  }
  assert.ok(examples.length > 0, `Add an example for ${title}`);
  const source =
    [
      "# " + title,
      sentences(command.summary) + ".",
      "## Usage",
      block("text", [title, "[flags]", ...args].join(" ")),
      note.behavior,
      ...(command.flags.some((flag) => flag.name === "non-interactive")
        ? [
            note.selection?.guidance ??
              "Without names or `--all`, use a terminal to choose skills. In scripts, pass exact names or `--all` with `--non-interactive`. Name internal skills explicitly.",
          ]
        : []),
      "## Examples",
      ...examples,
      ...(args.length === 0
        ? []
        : ["## Arguments", command.arguments.map((arg) => describe(arg, arg.name)).join("\n")]),
      ...Object.entries(Object.groupBy(command.flags, (flag) => flag.scope)).flatMap(
        ([scope, flags]) => [
          `## ${scope} flags`,
          (flags ?? [])
            .map((flag) => {
              const names = ["--" + flag.name, ...flag.aliases.map((alias) => "-" + alias)].join(
                ", ",
              );
              const label = names + (flag.metavar === undefined ? "" : " " + flag.metavar);
              return flag.name === "all" && note.selection !== undefined
                ? describe({ ...flag, description: note.selection.all }, label)
                : describe(flag, label);
            })
            .join("\n"),
        ],
      ),
      "## Related",
      `[dotai ${note.related}](${href(note.related)}) · [Command reference](/docs/reference/)`,
    ].join("\n\n") + "\n";
  return article({ href: href(key), section, source, command: { group, name: command.name } });
};

export const reference = (groups: typeof Groups.Type) => {
  const source =
    [
      "# Command reference",
      "Choose a command to see its arguments, flags and examples. Add `--help` to check the syntax for your installed version.",
      block("sh", "dotai skills add --help"),
      "Square brackets mark optional inputs. Replace angle brackets and their contents with a value. An ellipsis means you can supply several values.",
      ...groups.flatMap((group) => [
        "## dotai " + group.name,
        group.commands
          .map((command) => {
            const key = group.name + " " + command.name;
            return `- [dotai ${key}](${href(key)}) — ${sentences(command.summary)}`;
          })
          .join("\n"),
      ]),
    ].join("\n\n") + "\n";
  return [
    article({ href: "/docs/reference/", section, source }),
    ...groups.flatMap((group) => group.commands.map((command) => commandPage(group.name, command))),
  ];
};
