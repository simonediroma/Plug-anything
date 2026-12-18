#!/usr/bin/env bash
# Usage: pipeline/skill-author.sh <skill-dir> [head]   (needs GH_TOKEN and REPO=owner/name)
# Prints "<login> <id>" of the author of the merged PR behind the last commit that touched <skill-dir>
# up to [head] (default HEAD), or nothing when that commit came from no PR.
# Per skill on purpose: with ingest_all or several merges in one push, the HEAD PR author or the actor
# must never be credited (or have their BYOK key billed, CR-3) for skills they did not submit.
# Under skills/imported/ (curated import, M13) only the login is printed: imported skills are tested on the
# project key within the cap, never on a contributor's BYOK key (CR-4).
set -euo pipefail
sha=$(git log -1 --format=%H "${2:-HEAD}" -- "$1")
[ -n "$sha" ] || exit 0
author=$(gh api "repos/$REPO/commits/$sha/pulls" --jq '[.[] | select(.merged_at != null)][0] | select(.) | "\(.user.login) \(.user.id)"')
case "$1" in
  skills/imported/*) echo "${author%% *}" ;;
  *) echo "$author" ;;
esac
