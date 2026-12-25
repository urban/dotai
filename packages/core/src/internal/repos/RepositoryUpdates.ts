import { Effect } from "effect";
import { gitOutput } from "./Git.js";

type Spawner = import("effect/process/ChildProcessSpawner").ChildProcessSpawner["Service"];
type Progress = import("../../CoreConfig.js").OperationProgress["Service"];
type Result = import("../../Repos.js").ReposUpdateResult;
type Plan =
  | Result
  | {
      readonly status: "Queued";
      readonly name: string;
      readonly checkout: string;
      readonly head: string;
      readonly directory: string;
    };
type PlatformError = import("effect/PlatformError").PlatformError;

const checkout = Effect.fnUntraced(function* (spawner: Spawner, directory: string) {
  const refs = yield* gitOutput(spawner, directory, [
    "for-each-ref",
    "--format=%(HEAD)%00%(refname)%00%(objectname)%00%(upstream:remotename)%00%(upstream:remoteref)",
    "refs/heads",
  ]);
  return refs.exitCode === 0
    ? refs.output.split("\n").find((line) => line.startsWith("*\0"))
    : undefined;
});

// Ask only for the tracked ref. A full fetch here would do the download while
// the row still says "checking" and could leave stale remote-tracking refs.
const check = Effect.fnUntraced(function* (
  spawner: Spawner,
  name: string,
  directory: string,
): Effect.fn.Return<Plan, PlatformError> {
  const local = yield* checkout(spawner, directory);
  const [, , head = "", remote = "", ref = ""] = local?.split("\0") ?? [];
  if (local === undefined || head === "" || remote === "" || ref === "") {
    const remotes = yield* gitOutput(spawner, directory, ["remote"]);
    if (remotes.exitCode !== 0) {
      return { name, status: "Skip", reason: "CheckFailed" };
    }
    return {
      name,
      status: "Skip",
      reason: remotes.output.trim().length > 0 ? "NoUpstream" : "NoRemote",
    };
  }
  const advertised = yield* gitOutput(spawner, directory, [
    "ls-remote",
    "--exit-code",
    "--refs",
    "--",
    remote,
    ref,
  ]);
  const target = advertised.output
    .split("\n")
    .find((line) => line.endsWith("\t" + ref))
    ?.split("\t")[0];
  if (
    advertised.exitCode !== 0 ||
    target === undefined ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(target)
  ) {
    return { name, status: "Skip", reason: "CheckFailed" };
  }
  // A local branch ahead of its upstream needs no pull either.
  if (
    target === head ||
    (yield* gitOutput(spawner, directory, ["merge-base", "--is-ancestor", target, head]))
      .exitCode === 0
  ) {
    return { name, status: "Ok", changed: false };
  }
  return { name, status: "Queued", checkout: local, head, directory };
});

const pull = Effect.fnUntraced(function* (
  spawner: Spawner,
  plan: Extract<Plan, { status: "Queued" }>,
): Effect.fn.Return<Result, PlatformError> {
  const { name, directory } = plan;
  if ((yield* checkout(spawner, directory)) !== plan.checkout) {
    return { name, status: "Skip", reason: "CheckoutChanged" };
  }
  const result = yield* gitOutput(spawner, directory, ["pull", "--ff-only", "--quiet"]);
  if (result.exitCode !== 0) {
    return { name, status: "Skip", reason: "PullFailed" };
  }
  const after = yield* gitOutput(spawner, directory, ["rev-parse", "--verify", "HEAD"]);
  if (after.exitCode !== 0 || after.output.trim().length === 0) {
    return { name, status: "Skip", reason: "CheckFailed" };
  }
  return { name, status: "Ok", changed: after.output.trim() !== plan.head };
});

export const updateRepositories = Effect.fn("RepositoryUpdates.run")(function* (
  spawner: Spawner,
  progress: Progress,
  names: ReadonlyArray<string>,
  directoryFor: (name: string) => string,
) {
  if (names.length === 0) {
    return [];
  }
  const report = yield* progress.repositoryUpdates?.(names) ?? Effect.succeed(() => Effect.void);
  const plans = yield* Effect.forEach(
    names,
    (name) =>
      check(spawner, name, directoryFor(name)).pipe(
        Effect.catchTag("PlatformError", () =>
          Effect.succeed<Plan>({ name, status: "Skip", reason: "CheckFailed" }),
        ),
        Effect.tap((plan) => report(plan.status === "Queued" ? { name, status: "Queued" } : plan)),
      ),
    { concurrency: 4 },
  );

  // The completed checks establish the queue. forEach retains the input
  // order even when the second pull finishes before the first.
  return yield* Effect.forEach(
    plans,
    (plan) =>
      progress.aroundRepositoryUpdate(
        plan.status === "Queued"
          ? report({ name: plan.name, status: "Updating" }).pipe(
              Effect.andThen(pull(spawner, plan)),
              Effect.catchTag("PlatformError", () =>
                Effect.succeed<Result>({ name: plan.name, status: "Skip", reason: "PullFailed" }),
              ),
              Effect.tap(report),
            )
          : Effect.succeed(plan),
        plan.name,
      ),
    { concurrency: 2 },
  );
}, Effect.scoped);
