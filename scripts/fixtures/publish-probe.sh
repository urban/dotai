#!/bin/sh
# Changesets artifact-mode probe: record its tarball arguments without publishing.
if [ "$1" != "publish" ]; then
  exit 55
fi
shift
printf '%s\n' "$@" >> "$DOTAI_PUBLISH_PROBE"
printf '{"id":"local-artifact-probe"}\n'
