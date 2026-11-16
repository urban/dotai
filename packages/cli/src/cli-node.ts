import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { makeCliProgram } from "./cli/Application";

NodeServices.layer.pipe(makeCliProgram, NodeRuntime.runMain);
