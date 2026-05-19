import { Command } from "effect/unstable/cli";

import { commandRepos } from "./repos";
import { commandSkills } from "./skills";
import { cliVersion } from "../shared/cli";

export const commandRoot = Command.make("dotai").pipe(
  Command.withSubcommands([commandSkills, commandRepos]),
);

export const runDotaiCli = (args: ReadonlyArray<string>) =>
  Command.runWith(commandRoot, {
    version: cliVersion,
  })(args);
