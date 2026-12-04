#!/bin/sh
set -eu
exec node --test "$(dirname "$0")/test_release.cjs"
