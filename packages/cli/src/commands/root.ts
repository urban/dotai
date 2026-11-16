import { Console, Effect, Runtime } from "effect";
import { CliParseError, CliReportedError } from "./CliErrors";
import { CliConfig, Command, GlobalFlag } from "effect/unstable/cli";

import { commandRepos } from "./repos";
import { commandContext } from "./context";
import { commandSkills } from "./skills";
import { cliVersion } from "../output/Output";
import { commandRegistry } from "./registry";

export const commandRoot = Command.make("dotai").pipe(
  Command.withSubcommands([commandRegistry, commandSkills, commandRepos, commandContext]),
);

export const runDotaiCli = (args: ReadonlyArray<string>) =>
  Command.runWith(commandRoot, {
    version: cliVersion,
  })(args).pipe(
    Effect.provideService(
      CliConfig.CliConfig,
      CliConfig.make({
        builtIns: GlobalFlag.BuiltIns.filter((flag) => flag !== GlobalFlag.Wizard),
      }),
    ),
    Effect.catchTag("ShowHelp", (error) =>
      error.errors.length === 0 ? Effect.void : Effect.fail(CliParseError.make()),
    ),
    Effect.catch((error) =>
      Effect.gen(function* () {
        if (Runtime.getErrorReported(error)) yield* Console.error(`Error: ${error.message}`);
        return yield* CliReportedError.make({
          exitCode:
            error._tag === "RegistryInputError" || Runtime.getErrorExitCode(error) === 2 ? 2 : 1,
        });
      }),
    ),
  );
