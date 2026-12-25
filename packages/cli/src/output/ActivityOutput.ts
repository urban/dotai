import { muted, warn } from "./Output.js";
import { renderProgress } from "./ProgressOutput.js";

type State = import("@urban/dotai-core/CoreConfig").BatchItemState | "Pending";
type Row = import("./ProgressOutput.js").ProgressRow;

const actions = {
  register: ["registering", "registered"],
  update: ["updating", "updated"],
  relocate: ["moving", "moved"],
  unregister: ["unregistering", "unregistered"],
  copy: ["copying", "copied"],
  link: ["linking", "linked"],
  refresh: ["refreshing", "refreshed"],
  remove: ["removing", "removed"],
  removeTargets: ["removing", "removed"],
} satisfies Record<string, readonly [string, string]>;

type Action = keyof typeof actions;
export type Activity = string | { readonly label: string; readonly action: Action };

const describe = (name: string, state: State, action: Action): Row => {
  switch (state) {
    case "Pending":
      return { name, status: "Pending" };
    case "Checking":
    case "Fetching":
    case "Preparing":
      return { name, status: "Active", label: state.toLowerCase() };
    case "Queued":
      return { name, status: "Queued" };
    case "Applying":
      return { name, status: "Active", label: actions[action][0] };
    case "Changed":
      return { name, status: "Changed", label: actions[action][1] };
    case "Observed":
      return { name, status: "Changed", label: "recorded local changes" };
    case "Unchanged":
      return { name, status: "Current" };
  }
};

const summary = (states: ReadonlyArray<State>, action: Action) => {
  if (states.length < 2) {
    return undefined;
  }
  const pending = states.filter(
    (state) =>
      state === "Pending" || state === "Checking" || state === "Preparing" || state === "Fetching",
  ).length;
  if (pending > 0) {
    const unit = action === "removeTargets" ? "targets" : "skills";
    return "Checking " + unit + "…  " + muted(`${states.length - pending}/${states.length}`);
  }
  const changed = states.filter((state) => state === "Changed" || state === "Observed").length;
  const current = states.filter((state) => state === "Unchanged").length;
  const count = states.length - current;
  if (count === 0) {
    return muted(`${current} unchanged`);
  }
  return [
    `${changed} of ${count} ${actions[action][1]}`,
    ...(current > 0 ? [`${current} unchanged`] : []),
  ].join(muted("  ·  "));
};

export const activityDisplay = (activity: Activity) => {
  const rows = new Map<string, State>();
  return {
    begin: (names: ReadonlyArray<string>) => {
      rows.clear();
      for (const name of names) {
        rows.set(name, "Pending");
      }
    },
    update: (name: string, state: State) => {
      rows.set(name, state);
    },
    render: (frame: string) => {
      if (typeof activity === "string" || rows.size === 0) {
        return warn(frame + " " + (typeof activity === "string" ? activity : activity.label));
      }
      return renderProgress({
        rows: Array.from(rows, ([name, state]) => describe(name, state, activity.action)),
        frame,
        summary: summary([...rows.values()], activity.action),
      });
    },
  };
};
