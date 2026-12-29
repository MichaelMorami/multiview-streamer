#!/bin/bash
# Sets this repository's settings on GitHub, and then reads each one back. Running it again is harmless.
# It needs the GitHub CLI, signed in as the owner. With --check it changes nothing.
set -uo pipefail
repo=repos/MichaelMorami/multiview-streamer
actions=$repo/actions/permissions
check=${1:-}
wrong=0

command -v gh >/dev/null || { echo 'The GitHub CLI is missing: https://cli.github.com' >&2; exit 1; }
gh auth status --hostname github.com >/dev/null 2>&1 || { echo 'Sign in first with: gh auth login' >&2; exit 1; }

# change <method> <path>, with the body on stdin
change() {
  local body answer
  body=$(cat)
  [ "$check" != --check ] || return 0
  answer=$(gh api -X "$1" "$2" --input - <<< "$body" 2>&1) || echo "  GitHub refused $1 $2: $answer" >&2
}

# expect <what it means> <path> <jq filter that must give true>
expect() {
  if [ "$(gh api "$2" --jq "$3" 2>/dev/null)" = true ]; then
    echo "✓ $1"
  else
    echo "✗ $1"
    wrong=$((wrong + 1))
  fi
}

# Creates the ruleset on stdin, or replaces the one of that name.
ruleset() {
  local id
  id=$(gh api "$repo/rulesets" --jq ".[] | select(.name == \"$1\").id") || return
  if [ -n "$id" ]; then change PUT "$repo/rulesets/$id"; else change POST "$repo/rulesets"; fi
}

# expect_ruleset <what it means> <name> <jq filter that must give true>
expect_ruleset() {
  local id
  id=$(gh api "$repo/rulesets" --jq ".[] | select(.name == \"$2\").id" 2>/dev/null)
  expect "$1" "$repo/rulesets/${id:-missing}" ".enforcement == \"active\" and ($3)"
}

# Merge commits only, so that each commit keeps its work log. Merged branches go away by themselves.
change PATCH "$repo" <<'JSON'
{
  "allow_merge_commit": true,
  "allow_squash_merge": false,
  "allow_rebase_merge": false,
  "allow_auto_merge": true,
  "allow_update_branch": true,
  "delete_branch_on_merge": true
}
JSON
expect 'Merge commits only' "$repo" '.allow_merge_commit and (.allow_squash_merge or .allow_rebase_merge | not)'
expect 'A pull request can merge by itself once its checks pass' "$repo" .allow_auto_merge
expect 'Merged branches are deleted' "$repo" .delete_branch_on_merge

change PATCH "$repo" <<'JSON'
{
  "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" }
  }
}
JSON
expect 'GitHub looks for leaked passwords and keys' "$repo" '.security_and_analysis.secret_scanning.status == "enabled"'
expect 'and refuses a push that has one' "$repo" '.security_and_analysis.secret_scanning_push_protection.status == "enabled"'

change PUT "$repo/vulnerability-alerts" <<< '{}'
change PUT "$repo/automated-security-fixes" <<< '{}'
expect 'Dependabot opens pull requests for known weaknesses' "$repo/automated-security-fixes" '.enabled and (.paused | not)'

# Only GitHub's own actions, each fixed to one exact version, with a token that can only read.
change PUT "$actions" <<< '{ "enabled": true, "allowed_actions": "selected", "sha_pinning_required": true }'
change PUT "$actions/selected-actions" <<< '{ "github_owned_allowed": true, "verified_allowed": false, "patterns_allowed": [] }'
change PUT "$actions/workflow" <<< '{ "default_workflow_permissions": "read", "can_approve_pull_request_reviews": false }'
change PUT "$actions/fork-pr-contributor-approval" <<< '{ "approval_policy": "all_external_contributors" }'
expect "Workflows use only GitHub's own actions" "$actions/selected-actions" \
  '.github_owned_allowed and (.verified_allowed | not) and (.patterns_allowed | length == 0)'
expect 'in exact versions' "$actions" '.allowed_actions == "selected" and .sha_pinning_required'
expect 'Workflows can only read, unless one says otherwise' "$actions/workflow" \
  '.default_workflow_permissions == "read" and (.can_approve_pull_request_reviews | not)'
expect "A stranger's pull request runs nothing before the owner allows it" "$actions/fork-pr-contributor-approval" \
  '.approval_policy == "all_external_contributors"'

# Nobody is exempt, the owner included. In an emergency, switch the ruleset off for a moment.
# 15368 is GitHub Actions, so that nothing else can report the result. The stable/ branches are for fixes to a
# stable version, and what is on them gets signed and published too.
ruleset main <<'JSON'
{
  "name": "main",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH", "refs/heads/stable/*"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false,
        "allowed_merge_methods": ["merge"]
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": false,
        "do_not_enforce_on_create": true,
        "required_status_checks": [{ "context": "CI passed", "integration_id": 15368 }]
      }
    },
    {
      "type": "code_scanning",
      "parameters": {
        "code_scanning_tools": [
          { "tool": "CodeQL", "alerts_threshold": "errors", "security_alerts_threshold": "high_or_higher" }
        ]
      }
    }
  ]
}
JSON
expect_ruleset 'main and stable/ change only through pull requests that pass their checks, and are never rewritten' main \
  '(.conditions.ref_name.include | contains(["~DEFAULT_BRANCH", "refs/heads/stable/*"])) and
  ([.rules[].type] | contains(["deletion", "non_fast_forward", "pull_request", "required_status_checks", "code_scanning"]))'

# A published version is never moved or reused.
ruleset versions <<'JSON'
{
  "name": "versions",
  "target": "tag",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["refs/tags/v*"], "exclude": [] } },
  "rules": [{ "type": "deletion" }, { "type": "non_fast_forward" }, { "type": "update" }]
}
JSON
expect_ruleset 'The tag of a version cannot be moved or deleted' versions \
  '[.rules[].type] | contains(["deletion", "non_fast_forward", "update"])'

if [ "$wrong" -gt 0 ]; then
  echo "$wrong of these are not set."
  exit 1
fi
echo 'Everything is set.'
