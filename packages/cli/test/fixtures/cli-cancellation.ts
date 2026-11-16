import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { makeCancellationProgram } from "./cancellation";

BunServices.layer.pipe(makeCancellationProgram, BunRuntime.runMain);
