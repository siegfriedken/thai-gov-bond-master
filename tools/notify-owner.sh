#!/usr/bin/env bash
set -euo pipefail

# GitHub handles the notification using the assignee's notification settings.
# Only official public links and change categories are included; no email address is stored.
jq -rc '.outbox[]' worker/state.json | while IFS= read -r event; do
  id=$(jq -r '.id' <<<"$event")
  title="[Bond Master] $id"
  existing=$(gh issue list -R "$GITHUB_REPOSITORY" --state all --search "\"$title\" in:title" --limit 30     --json title --jq '.[].title' | awk -v title="$title" '$0 == title { found=1 } END { print found+0 }')
  if [[ "$existing" == 0 ]]; then
    body=$(jq -r '"**" + .kind + "**\n\n" + .summary + "\n\n" + (.sources | join("\n"))' <<<"$event")
    printf '%s\n' "$body" | gh issue create -R "$GITHUB_REPOSITORY" --title "$title"       --assignee "${GITHUB_REPOSITORY_OWNER:?}" --body-file -
  fi
  jq --arg id "$id" 'del(.outbox[$id])' worker/state.json > worker/state.pending
  mv worker/state.pending worker/state.json
done
