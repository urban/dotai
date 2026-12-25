#!/bin/sh
# The only executable on the Changesets probe's PATH. Never invoke a registry client.
set -eu
case "$1" in
  --version) printf '%s\n' "$DOTAI_PNPM_VERSION" ;;
  publish)
    case "$2" in
      */core.tgz|*/cli.tgz) ;;
      *) exit 55 ;;
    esac
    test -f "$2"
    printf '%s/%s\n' "$(cd -P "${2%/*}" && pwd -P)" "${2##*/}" >> "$DOTAI_PUBLISH_PROBE"
    printf '{"id":"local-artifact-probe"}\n'
    ;;
  *) exit 55 ;;
esac
