import { Effect, Schema } from "effect";

type ProjectSkillRegistryEntry = import("./ProjectContextRegistry").ProjectSkillRegistryEntry;

export const PROJECT_CONTEXT_START_MARKER = "<!-- dotai context start -->";
export const PROJECT_CONTEXT_END_MARKER = "<!-- dotai context end -->";

export class ProjectContextRoutingInvalidError extends Schema.TaggedError<
  ProjectContextRoutingInvalidError,
  { readonly brand: unique symbol }
>()("ProjectContextRoutingInvalidError", {
  reason: Schema.String,
}) {}

const compareCodePoints = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const detectLineEnding = (
  content: string,
): Effect.Effect<"\n" | "\r\n", ProjectContextRoutingInvalidError> => {
  const withoutCrLf = content.replaceAll("\r\n", "");

  return content.includes("\r\n") && withoutCrLf.includes("\n")
    ? Effect.fail(
        ProjectContextRoutingInvalidError.make({
          reason: "AGENTS.md uses mixed LF and CRLF line endings.",
        }),
      )
    : Effect.succeed(content.includes("\r\n") ? "\r\n" : "\n");
};

const renderDescription = (description: string): string => {
  const lines = description.replaceAll("\r\n", "\n").split("\n");
  const first = lines[0] ?? "";
  return [first, ...lines.slice(1).map((line) => `  ${line}`)].join("\n");
};

export const renderProjectContextRouting = (options: {
  readonly lineEnding?: "\n" | "\r\n";
  readonly skills: ReadonlyArray<ProjectSkillRegistryEntry>;
}): string =>
  [
    PROJECT_CONTEXT_START_MARKER,
    "",
    "## Project skills",
    "",
    "Use matching skills:",
    "",
    ...options.skills
      .toSorted((left, right) => compareCodePoints(left.name, right.name))
      .map(
        (skill) =>
          `- [\`${skill.name}\`](./.agents/context/project-skills/${skill.name}/SKILL.md) — ${renderDescription(skill.description)}`,
      ),
    PROJECT_CONTEXT_END_MARKER,
  ]
    .join("\n")
    .replaceAll("\n", options.lineEnding ?? "\n");

interface MarkerBounds {
  readonly _tag: "Present";
  readonly end: number;
  readonly start: number;
}

interface NoMarkerBounds {
  readonly _tag: "Absent";
}

const findMarkerBounds = (
  content: string,
  lineEnding: "\n" | "\r\n",
): Effect.Effect<MarkerBounds | NoMarkerBounds, ProjectContextRoutingInvalidError> => {
  const lines = content.split(lineEnding);
  const starts = lines.flatMap((line, index) =>
    line === PROJECT_CONTEXT_START_MARKER ? [index] : [],
  );
  const ends = lines.flatMap((line, index) => (line === PROJECT_CONTEXT_END_MARKER ? [index] : []));
  const hasMarkerText =
    content.includes(PROJECT_CONTEXT_START_MARKER) || content.includes(PROJECT_CONTEXT_END_MARKER);

  if (starts.length === 0 && ends.length === 0 && !hasMarkerText) {
    return Effect.succeed({ _tag: "Absent" });
  }
  if (
    starts.length !== 1 ||
    ends.length !== 1 ||
    starts[0] === undefined ||
    ends[0] === undefined ||
    starts[0] >= ends[0]
  ) {
    return Effect.fail(
      ProjectContextRoutingInvalidError.make({
        reason: "AGENTS.md contains malformed dotai context routing markers.",
      }),
    );
  }

  const offsets = lines.reduce<ReadonlyArray<number>>(
    (positions, line) => [...positions, (positions.at(-1) ?? 0) + line.length + lineEnding.length],
    [0],
  );
  const start = offsets[starts[0]];
  const endLineStart = offsets[ends[0]];
  if (start === undefined || endLineStart === undefined) {
    return Effect.fail(
      ProjectContextRoutingInvalidError.make({ reason: "Could not locate routing markers." }),
    );
  }

  return Effect.succeed({
    _tag: "Present",
    end: endLineStart + PROJECT_CONTEXT_END_MARKER.length,
    start,
  });
};

const appendSection = (content: string, section: string, lineEnding: string): string => {
  if (content.length === 0) {
    return `${section}${lineEnding}`;
  }
  if (content.endsWith(`${lineEnding}${lineEnding}`)) {
    return `${content}${section}${lineEnding}`;
  }
  if (content.endsWith(lineEnding)) {
    return `${content}${lineEnding}${section}${lineEnding}`;
  }
  return `${content}${lineEnding}${lineEnding}${section}${lineEnding}`;
};

const removeSection = (
  content: string,
  bounds: MarkerBounds,
  lineEnding: "\n" | "\r\n",
): string => {
  const start = content.slice(0, bounds.start).endsWith(`${lineEnding}${lineEnding}`)
    ? bounds.start - lineEnding.length
    : bounds.start;
  const end = content.slice(bounds.end).startsWith(lineEnding)
    ? bounds.end + lineEnding.length
    : bounds.end;

  return `${content.slice(0, start)}${content.slice(end)}`;
};

export const updateProjectContextRouting = Effect.fnUntraced(function* (
  content: string,
  skills: ReadonlyArray<ProjectSkillRegistryEntry>,
) {
  const lineEnding = yield* detectLineEnding(content);
  const bounds = yield* findMarkerBounds(content, lineEnding);

  if (bounds._tag === "Absent") {
    return skills.length === 0
      ? content
      : appendSection(content, renderProjectContextRouting({ lineEnding, skills }), lineEnding);
  }

  if (skills.length === 0) {
    return removeSection(content, bounds, lineEnding);
  }

  const replacement = renderProjectContextRouting({ lineEnding, skills });
  return `${content.slice(0, bounds.start)}${replacement}${content.slice(bounds.end)}`;
});
