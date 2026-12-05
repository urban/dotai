---
"@urban/dotai": minor
"@urban/dotai-core": minor
---

Upgrade to Effect 4.2.0 and matching platform packages, migrate to the current module paths, and remove the CLI release-candidate compatibility declaration.

Core adapters must now provide Effect's `Digest` and `SecureRandom` services in place of `Crypto`. Bun adapters can use `BunCrypto.layerDigest` and `BunCrypto.layerSecureRandom` alongside `BunServices.layer`.
