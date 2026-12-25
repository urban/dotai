---
"@urban/dotai": minor
"@urban/dotai-core": minor
---

Upgrade to Effect 4.2.2 and matching platform packages, migrate to the current module paths, and remove the CLI release-candidate compatibility declaration.

Core adapters must now provide Effect's `Digest` and `SecureRandom` services in place of `Crypto`. Node adapters can use `NodeCrypto.layerDigest` and `NodeCrypto.layerSecureRandom` alongside `NodeServices.layer`.
