import { Effect } from "effect";
import { Prompt } from "effect/cli";
import { stripVTControlCharacters, styleText } from "node:util";
import wrapAnsi from "wrap-ansi";
import { indent } from "../output/Output.js";

type Choice = import("effect/cli/Prompt").SelectChoice<string>;
type Theme = import("effect/cli/Prompt").Theme;
type UserInput = import("effect/Terminal").UserInput;
interface SelectionState {
  readonly cursor: number;
  readonly selected: ReadonlySet<number>;
}
type Action = import("effect/cli/Prompt").Action<SelectionState, ReadonlyArray<string>>;

/** Disabled choices remain focusable so their explanations can be read. */
export const inspectableMultiSelect = (input: {
  readonly message: string;
  readonly guidance: string;
  readonly submitLabel: string;
  readonly choices: ReadonlyArray<Choice>;
  readonly theme: Theme;
  readonly columns: number;
}): Prompt.Prompt<ReadonlyArray<string>> => {
  const { choices, theme } = input;
  const eligible = choices.flatMap((choice, index) => (choice.disabled === true ? [] : [index]));
  const selectedValues = (state: SelectionState) =>
    choices.flatMap((choice, index) =>
      choice.disabled !== true && state.selected.has(index) ? [choice.value] : [],
    );
  const allSelected = (state: SelectionState) =>
    eligible.length > 0 && eligible.every((index) => state.selected.has(index));
  const frame = (state: SelectionState) => {
    const titles = [allSelected(state) ? "Select none" : "Select all", "Invert selection"];
    const count = choices.length + titles.length;
    const pageSize = 10;
    const pageStart = Math.floor(state.cursor / pageSize) * pageSize;
    const pageEnd = Math.min(count, pageStart + pageSize);
    const lines = [
      `${theme.primaryColor}${theme.prefix}\u001b[0m ${styleText("bold", input.message, { validateStream: false })} ${theme.mutedColor}${theme.pointerSmall}\u001b[0m `,
    ];
    lines.push(indent({ text: input.guidance, spaces: 2, columns: input.columns }), "");
    const pagingWidth = Math.max(theme.arrowUp.length, theme.arrowDown.length);
    const checkboxWidth = Math.max(theme.checkboxOn.length, theme.checkboxOff.length);
    for (let position = pageStart; position < pageEnd; position++) {
      const choice = choices[position - titles.length];
      const focused = position === state.cursor;
      const arrow =
        position === pageStart && pageStart > 0
          ? theme.arrowUp
          : position === pageEnd - 1 && pageEnd < count
            ? theme.arrowDown
            : "";
      const prefix =
        !theme.colors && focused
          ? `${arrow || " "}>`
          : pagingWidth === 0
            ? ""
            : `${arrow.padEnd(pagingWidth)} `;
      const title = choice?.title ?? titles[position] ?? "";
      const highlighted = focused
        ? `${theme.primaryColor}${styleText("underline", title, { validateStream: false })}\u001b[0m`
        : title;
      const checkbox =
        choice === undefined || checkboxWidth === 0
          ? ""
          : `${(choice.disabled !== true && state.selected.has(position - titles.length)
              ? theme.checkboxOn
              : theme.checkboxOff
            ).padEnd(checkboxWidth)} `;
      const description =
        focused &&
        choice !== undefined &&
        choice.description !== undefined &&
        choice.description.length > 0
          ? `${theme.mutedColor}\n${choice.description}\u001b[0m`
          : "";
      const checkboxDisplay =
        focused && checkbox.length > 0 ? `${theme.primaryColor}${checkbox}\u001b[0m` : checkbox;
      lines.push(`${prefix}${checkboxDisplay}${highlighted} ${description}`);
    }
    const shortcuts = ["↑↓ Move", "Space Toggle", "Enter " + input.submitLabel, "Ctrl+C Cancel"];
    const hints = [];
    let line = "";
    for (const key of shortcuts) {
      const separator = input.columns < 64 && key === "Space Toggle" ? "  " : "    ";
      if (
        line.length > 0 &&
        ((input.columns < 64 && key.startsWith("Enter ")) ||
          line.length + separator.length + key.length + 2 > input.columns)
      ) {
        hints.push(line);
        line = "";
      }
      line += line.length > 0 ? separator + key : key;
    }
    hints.push(line);
    lines.push("", theme.mutedColor + hints.map((hint) => "  " + hint).join("\n") + "\u001b[0m");
    const text = lines.join("\n");
    return theme.colors ? text : stripVTControlCharacters(text);
  };
  const processInput = (key: UserInput, state: SelectionState): Action => {
    switch (key.key.name) {
      case "up":
      case "k":
        return {
          _tag: "NextFrame",
          state: { ...state, cursor: (state.cursor + choices.length + 1) % (choices.length + 2) },
        };
      case "down":
      case "j":
      case "tab":
        return {
          _tag: "NextFrame",
          state: { ...state, cursor: (state.cursor + 1) % (choices.length + 2) },
        };
      case "space": {
        if (state.cursor === 0) {
          return {
            _tag: "NextFrame",
            state: { ...state, selected: new Set(allSelected(state) ? [] : eligible) },
          };
        }
        if (state.cursor === 1) {
          return {
            _tag: "NextFrame",
            state: {
              ...state,
              selected: new Set(eligible.filter((index) => !state.selected.has(index))),
            },
          };
        }
        const index = state.cursor - 2;
        const choice = choices[index];
        if (choice === undefined || choice.disabled === true) {
          return { _tag: "Beep" };
        }
        const selected = new Set(state.selected);
        if (selected.has(index)) {
          selected.delete(index);
        } else {
          selected.add(index);
        }
        return { _tag: "NextFrame", state: { ...state, selected } };
      }
      case "enter":
      case "return":
        return { _tag: "Submit", value: selectedValues(state) };
      default:
        return { _tag: "Beep" };
    }
  };
  return Prompt.Custom<SelectionState, ReadonlyArray<string>>(
    {
      cursor: 0,
      selected: new Set(eligible.filter((index) => choices[index]?.selected === true)),
    },
    {
      process: (key, state) => Effect.succeed(processInput(key, state)),
      render: (state, action) =>
        Effect.succeed(
          action._tag === "Beep"
            ? "\u0007"
            : action._tag === "Submit"
              ? "\u001b[?25h"
              : `\u001b[?25l${frame(state)}`,
        ),
      clear: (state) => {
        const rows = wrapAnsi(stripVTControlCharacters(frame(state)), Math.max(1, input.columns), {
          hard: true,
          wordWrap: false,
          trim: false,
        }).split("\n").length;
        return Effect.succeed(`\r\u001b[2K${"\u001b[1A\r\u001b[2K".repeat(rows - 1)}`);
      },
    },
  );
};
