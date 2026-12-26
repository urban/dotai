---
"@urban/dotai": patch
"@urban/dotai-core": patch
---

Prevent registry and skill changes from starting when their shared lock becomes available too late. The five-second limit applies to acquiring the lock. Batches already in progress can finish.
