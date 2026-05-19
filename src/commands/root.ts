import { Command } from "effect/unstable/cli";

import { commandSkills } from "./skills";
import { cliVersion } from "../shared/cli";

export const commandRoot = Command.make("dotai").pipe(Command.withSubcommands([commandSkills]));

export const runDotaiCli = (args: ReadonlyArray<string>) =>
  Command.runWith(commandRoot, {
    version: cliVersion,
  })(args);
