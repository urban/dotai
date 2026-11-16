#!/usr/bin/env bun

import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { makeCliProgram } from "./cli/Application";

BunServices.layer.pipe(makeCliProgram, BunRuntime.runMain);
