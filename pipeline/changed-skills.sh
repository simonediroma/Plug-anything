#!/usr/bin/env bash
# Usage: pipeline/changed-skills.sh <base> <head> [root]
# Prints the skill folders (under skills/) touched between <base> and <head>, one per line.
# A changed file belongs to the nearest folder above it with a SKILL.md; a folder still on disk
# without one is printed too, so the pipeline reports the missing SKILL.md. Deleted skills are skipped.
# [root] is where <head>'s files are on disk (default: the working tree).
set -euo pipefail
root=${3:-.}
git diff --name-only "$1...$2" -- skills/ | while IFS= read -r file; do
  dir=$(dirname "$file")
  [ "$dir" = "skills" ] && continue # skills/README.md and other root files
  found=$dir
  while [ "$found" != "skills" ] && [ ! -f "$root/$found/SKILL.md" ]; do found=$(dirname "$found"); done
  if [ "$found" != "skills" ]; then echo "$found"; elif [ -d "$root/$dir" ]; then echo "$dir"; fi
done | sort -u
