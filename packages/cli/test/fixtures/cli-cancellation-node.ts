import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { makeCancellationProgram } from "./cancellation";

NodeServices.layer.pipe(makeCancellationProgram, NodeRuntime.runMain);
