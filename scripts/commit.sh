#!/bin/bash
# Commit only the given paths, safely, while other agents commit concurrently.
# usage: scripts/commit.sh "message" path [path...]
set -u
if [ "$#" -lt 2 ]; then
  echo "usage: scripts/commit.sh \"message\" path [path...]" >&2
  exit 2
fi
msg="$1"
shift
cd "$(git rev-parse --show-toplevel)" || exit 1

paths=()
for p in "$@"; do
  if [ -e "$p" ] || git ls-files --error-unmatch -- "$p" >/dev/null 2>&1; then
    paths+=("$p")
  fi
done
if [ "${#paths[@]}" -eq 0 ]; then
  echo "commit.sh: none of the given paths exist" >&2
  exit 1
fi

full_msg="$msg

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"

for attempt in $(seq 1 40); do
  if [ -z "$(git status --porcelain -- "${paths[@]}" 2>/dev/null)" ]; then
    echo "commit.sh: nothing to commit for: ${paths[*]}"
    exit 0
  fi
  if git add -- "${paths[@]}" 2>/dev/null && git commit -q -m "$full_msg" -- "${paths[@]}" 2>/dev/null; then
    echo "commit.sh: committed $(git rev-parse --short HEAD): $msg"
    exit 0
  fi
  sleep "$(( (RANDOM % 3) + 1 ))"
done
echo "commit.sh: could not commit after 40 attempts (is another git process stuck?)" >&2
exit 1
