---
"@urban/dotai": minor
"@urban/dotai-core": minor
---

Add opt-in local tracing for `dotai context status`, registry changes and skill activation, refresh and removal. Each registry or target manifest save has its own span. Set `DOTAI_MAPLE_PORT` to send operation names, timing, trace and span IDs and statuses to Maple Local on loopback. Tracing is off by default.
