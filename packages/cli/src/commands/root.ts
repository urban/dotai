import { Console, Effect, Runtime } from "effect";
import { CliParseError, CliReportedError } from "./CliErrors.js";
import { CliOutput, CliConfig, Command, GlobalFlag } from "effect/cli";

import { commandRepos } from "./repos.js";
import { commandContext } from "./context.js";
import { commandSkills } from "./skills.js";
import { presenter } from "../output/Help.js";
import { problem, cliVersion } from "../output/Output.js";
import { commandRegistry } from "./registry.js";

export const commandRoot = Command.make("dotai").pipe(
  Command.withSubcommands([commandRegistry, commandSkills, commandRepos, commandContext]),
);

export const cliConfig = CliConfig.make({
  builtIns: GlobalFlag.BuiltIns.filter((flag) => flag !== GlobalFlag.Wizard),
});

export const runDotaiCli = (args: ReadonlyArray<string>) =>
  Command.runWith(commandRoot, {
    version: cliVersion,
  })(args).pipe(
    Effect.provideService(CliOutput.Presenter, presenter),
    Effect.provideService(CliConfig.CliConfig, cliConfig),
    Effect.catchTag("ShowHelp", (error) =>
      error.errors.length === 0 ? Effect.void : Effect.fail(CliParseError.make()),
    ),
    Effect.catch((error) =>
      Effect.gen(function* () {
        if (Runtime.getErrorReported(error)) {
          const reason =
            error._tag === "RegistryError" && error.path !== undefined
              ? error.reason + "\nPath  " + error.path
              : error.message;
          const retry =
            error._tag === "CliInputError"
              ? error.retry
              : error._tag === "RegistryInputError" && error.missingFrom !== undefined
                ? error.missingFrom === "registry"
                  ? "dotai registry list"
                  : "dotai registry discover SOURCE"
                : undefined;
          yield* Console.error(problem({ reason, retry }));
        }
        return yield* CliReportedError.make({
          exitCode:
            error._tag === "RegistryInputError" || Runtime.getErrorExitCode(error) === 2 ? 2 : 1,
        });
      }),
    ),
  );
