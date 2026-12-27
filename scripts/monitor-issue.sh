#!/usr/bin/env bash
# monitor-issue — keeps one open GitHub issue per monitor outage.
#
#   monitor-issue.sh open  <title> <body>   opens it, unless one is already open
#   monitor-issue.sh close <title>          closes it once the check passes again
#
# The monitors are started by monitor-ticker.yml, not by a person, so GitHub
# emails nobody when one fails. An issue assigned to the repository owner is
# what reaches them.
#
# Needs GH_TOKEN (issues: write), REPO (owner/name), RUN_URL.
set -euo pipefail

action="$1"
title="$2"

number=$(gh issue list --repo "$REPO" --state open --limit 200 --json number,title \
  | TITLE="$title" jq -r 'map(select(.title == env.TITLE)) | .[0].number // empty')

case "$action" in
  open)
    if [ -n "$number" ]; then
      echo "Issue #$number is already open: $title"
      exit 0
    fi
    gh issue create --repo "$REPO" --title "$title" --assignee "${REPO%%/*}" \
      --body "$(printf '%s\n\nRun: %s\n\nThis issue closes by itself when the check passes again.' "$3" "$RUN_URL")"
    ;;
  close)
    if [ -n "$number" ]; then
      gh issue close "$number" --repo "$REPO" --comment "The check passes again: $RUN_URL"
    fi
    ;;
  *)
    echo "usage: monitor-issue.sh open|close <title> [body]" >&2
    exit 2
    ;;
esac
