import { Command } from "effect/unstable/cli";

import { commandRepos } from "./repos";
import { commandContext } from "./context";
import { commandSkills } from "./skills";
import { cliVersion } from "../Output";

export const commandRoot = Command.make("dotai").pipe(
  Command.withSubcommands([commandSkills, commandRepos, commandContext]),
);

export const runDotaiCli = (args: ReadonlyArray<string>) =>
  Command.runWith(commandRoot, {
    version: cliVersion,
  })(args);
