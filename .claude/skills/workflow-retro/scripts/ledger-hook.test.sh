#!/usr/bin/env bash
# Tests for ledger-hook.sh: run `bash .claude/skills/workflow-retro/scripts/ledger-hook.test.sh`.
# Builds a throwaway git repo with marked specs, pipes hook payloads in, checks the ledgers.
set -uo pipefail

hook="$(cd "$(dirname "$0")" && pwd)/ledger-hook.sh"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
repo="$tmp/repo"; mkdir -p "$repo/specs" "$repo/server/specs" "$repo/e2e/specs"
git -C "$repo" init -q -b feat && git -C "$repo" -c user.email=t@t -c user.name=t commit -q --allow-empty -m init
printf '<!-- spec-creator -->\n# Spec\n' > "$repo/specs/foo.md"
printf '<!-- planner-plan -->\n# Plan\n' > "$repo/specs/foo.plan.md"
printf '<!-- planner-spec -->\n# Spec\n' > "$repo/server/specs/bar.md"
printf '# Coverage\n' > "$repo/e2e/specs/coverage.md"

fail=0
run() { jq -cn --arg cwd "$repo" "$1 + {session_id:\"s1\", cwd:\$cwd, tool_use_id:\"tu\"}" | "$hook"; }
lines() { [[ -f "$repo/$1" ]] && wc -l < "$repo/$1" | tr -d ' ' || echo 0; }
last() { tail -1 "$repo/$1" | jq -r "$2"; }
check() { # name expected actual
  if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; fail=1; fi
}
F=specs/foo.ledger.jsonl; B=server/specs/bar.ledger.jsonl

run '{tool_name:"Agent", tool_input:{subagent_type:"test-writer", prompt:"write tests"}}'
check "no pointer, no path -> no ledger" 0 "$(lines $F)"

run '{tool_name:"Agent", tool_input:{subagent_type:"implementer", prompt:"Build `specs/foo.plan.md`."}, tool_response:{status:"async_launched", agentId:"a1"}}'
check "agent with plan path -> line" 1 "$(lines $F)"
check "agent stage" "implement path a1 feat" "$(last $F '"\(.stage) \(.attribution) \(.agent_id) \(.branch)"')"

run '{tool_name:"Agent", tool_input:{subagent_type:"test-writer", prompt:"cover the change"}}'
check "agent without path -> pointer" "test pointer" "$(last $F '"\(.stage) \(.attribution)"')"

run "{tool_name:\"Write\", tool_input:{file_path:\"$repo/specs/foo.md\"}}"
check "write spec (abs path)" "spec main" "$(last $F '"\(.stage) \(.actor)"')"

run '{tool_name:"Write", agent_id:"a9", agent_type:"implementation-planner", tool_input:{file_path:"specs/foo.plan.md"}}'
check "write plan inside subagent" "plan implementation-planner a9" "$(last $F '"\(.stage) \(.actor) \(.in_agent_id)"')"

n=$(lines $F)
run '{tool_name:"Edit", tool_input:{file_path:"e2e/specs/coverage.md"}}'
run '{tool_name:"Bash", tool_input:{command:"git status"}}'
run '{tool_name:"Bash", tool_input:{command:"grep -n verdict review-state.sh"}}'
run '{tool_name:"Agent", tool_input:{subagent_type:"researcher", prompt:"see specs/zzz.md"}}'
check "unmarked spec, other bash -> only pointer researcher line" "$((n + 1))" "$(lines $F)"
check "missing spec path falls back to pointer" "support pointer" "$(last $F '"\(.stage) \(.attribution)"')"

run '{tool_name:"Bash", tool_input:{command:"bash .claude/skills/pr-self-review/scripts/review-state.sh verdict abc123 BLOCK \"x\""}}'
check "pr-self-review verdict" "pr-self-review BLOCK pointer" "$(last $F '"\(.stage) \(.result) \(.attribution)"')"

run '{tool_name:"Agent", tool_input:{subagent_type:"plan-verifier", prompt:"verify server/specs/bar.md"}}'
check "module spec -> module ledger" "review path" "$(last $B '"\(.stage) \(.attribution)"')"
run '{tool_name:"Agent", tool_input:{subagent_type:"doc-writer", prompt:"update docs"}}'
check "pointer switched to bar" "docs pointer" "$(last $B '"\(.stage) \(.attribution)"')"

run "{tool_name:\"Write\", tool_input:{file_path:\"$repo/server/specs/bar.md\"}}"
check "planner-spec counts as plan" "plan" "$(last $B .stage)"

check "pointer lives in .git" "server/specs/bar" "$(cat "$repo/$(git -C "$repo" rev-parse --git-path workflow-retro.current)")"
check "pointer not in worktree status" 0 "$(git -C "$repo" status --porcelain -uall | grep -c workflow-retro || true)"
check "no prompt text in ledger" 0 "$(cat "$repo/$F" "$repo/$B" | grep -c 'cover the change\|write tests' || true)"

exit $fail
