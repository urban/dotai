import { renderCompletedBatch } from "./ProgressOutput.js";
import {
  heading,
  nameText,
  indent,
  detail,
  muted,
  success,
  warn,
  noChange,
  row,
  retained,
} from "./Output.js";

type RegistryEntry = import("@urban/dotai-core/Registry").RegistryEntry;
type RegistryOutcome = import("@urban/dotai-core/Registry").RegistryOutcome;
type RegistrationOutcome = import("@urban/dotai-core/Registry").RegistrationOutcome;
type SourceSkill = import("@urban/dotai-core/Registry").SourceSkillChoice;

export const renderRegistryDiscovery = (input: {
  readonly skills: ReadonlyArray<Pick<SourceSkill, "name" | "internal" | "description">>;
  readonly columns: number;
}): string => {
  if (input.skills.length === 0) {
    return [
      heading({ label: "Available skills", count: 0 }),
      indent({
        text:
          "No eligible skills found. Check the source or try " +
          nameText("dotai registry discover SOURCE --all") +
          ".",
        spaces: 2,
        columns: input.columns,
      }),
    ].join("\n");
  }
  return [false, true]
    .flatMap((internal) => {
      const skills = input.skills.filter((skill) => skill.internal === internal);
      if (skills.length === 0) {
        return [];
      }
      return [
        [
          heading({
            label: internal ? "Internal skills" : "Available skills",
            count: skills.length,
          }),
          renderCompletedBatch({
            columns: input.columns,
            entries: skills.map((skill) => ({
              name: skill.name,
              changed: false,
              label: "Found",
              details: [indent({ text: skill.description, spaces: 4, columns: input.columns })],
            })),
          }),
        ].join("\n"),
      ];
    })
    .join("\n\n");
};

export const renderRegistrations = (outcomes: ReadonlyArray<RegistrationOutcome>) => {
  if (outcomes.length === 0) {
    return noChange("No skills selected.");
  }
  const added = outcomes.filter((entry) => entry.status === "registered");
  const sections = [
    [
      heading({ label: "Registrations", count: outcomes.length }),
      renderCompletedBatch({
        entries: outcomes.map((entry) => ({
          name: entry.name,
          changed: entry.status === "registered",
          label: entry.status === "registered" ? "Registered" : "Unchanged",
        })),
        verb: "registered",
      }),
    ].join("\n"),
  ];
  if (added.length > 0) {
    sections.push(
      [
        heading("Activate in this project (optional)"),
        "  " + nameText("dotai skills add " + added.map((entry) => entry.name).join(" ")),
      ].join("\n"),
    );
  }
  return sections.join("\n\n");
};

const registryRow = (name: string, source: string, usage: string) =>
  row({
    cells: [
      [name, 25],
      [source, 28],
    ],
    last: usage,
  });

const registration = (entry: RegistryEntry, verbose: boolean) => {
  if (entry.state === "unmanaged") {
    return [
      row({ cells: [[nameText(entry.name), 25]], last: warn("Unmanaged") }),
      detail(entry.reason),
    ];
  }
  const { knownLinks, knownCopies } = entry;
  const usage = `${knownLinks} ${knownLinks === 1 ? "link" : "links"}  ${knownCopies} ${knownCopies === 1 ? "copy" : "copies"}`;
  if (entry.state === "unavailable") {
    const origin = entry.origin;
    return [
      registryRow(nameText(entry.name), warn("Unavailable"), usage),
      detail(entry.reason),
      ...(verbose
        ? [detail("Source     " + (origin.kind === "local" ? origin.path : origin.url))]
        : []),
    ];
  }
  const { skill } = entry;
  const { snapshot } = skill;
  const lines = [
    registryRow(
      nameText(skill.name + (skill.internal ? " [internal]" : "")),
      entry.changed ? warn("Changed since last check") : success("Current"),
      usage,
    ),
    detail(skill.description),
  ];
  if (verbose) {
    lines.push(
      detail("Source     " + (snapshot.kind === "local" ? snapshot.path : snapshot.url)),
      detail("Current    " + snapshot.digest.sha256),
      detail("Observed   " + (entry.lastObserved?.sha256 ?? "unavailable")),
    );
    if (snapshot.kind === "git") {
      lines.push(detail("Commit     " + snapshot.commit));
    }
  }
  return lines;
};

export const renderRegistryList = ({
  entries,
  verbose,
}: {
  readonly entries: ReadonlyArray<RegistryEntry>;
  readonly verbose: boolean;
}) => {
  const title = heading({ label: "Registered skills", count: entries.length });
  if (entries.length === 0) {
    return [
      title,
      indent("Register a source with " + nameText("dotai registry register SOURCE") + "."),
    ].join("\n");
  }
  const labels = registryRow("Name", "Source", "Known usage");
  return [
    title,
    ...(labels.includes("\n") ? [] : [muted(labels)]),
    entries.map((entry) => registration(entry, verbose).join("\n")).join("\n\n"),
  ].join("\n");
};

export const renderRegistryMaintenance = ({
  outcomes,
  action,
  path,
}: {
  readonly outcomes: ReadonlyArray<RegistryOutcome>;
  readonly action: "update" | "unregister";
  readonly path?: string | undefined;
}) => {
  if (outcomes.length === 0) {
    return noChange("No skills selected.");
  }
  return [
    heading({
      label: action === "update" ? "Registration check" : "Registration removal",
      count: outcomes.length,
    }),
    renderCompletedBatch({
      verb: action === "update" ? "updated" : "unregistered",
      entries: outcomes.map((entry) => ({
        name: entry.name,
        label: {
          observed: "Recorded local changes",
          unchanged: "Unchanged",
          absent: "Already absent",
          updated: path === undefined ? "Updated" : "Source moved to " + path,
          unregistered: "Unregistered",
        }[entry.status],
        changed: entry.status !== "unchanged" && entry.status !== "absent",
        details: [
          ...(action === "update"
            ? [detail(`Known links  ${entry.knownLinks}    Copies unchanged  ${entry.knownCopies}`)]
            : []),
          ...entry.retained.map(retained),
        ],
      })),
    }),
    ...(action === "unregister"
      ? ["", indent(muted("Original local files and existing copies are unchanged."))]
      : []),
  ].join("\n");
};
