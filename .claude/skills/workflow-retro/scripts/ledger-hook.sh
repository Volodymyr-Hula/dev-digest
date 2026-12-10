#!/usr/bin/env bash
# PostToolUse hook (matcher: Agent|Write|Edit|Bash). Appends one line per SDD workflow step to
# <specs-dir>/<slug>.ledger.jsonl, the committed ledger that /workflow-retro analyses.
#
#   Agent       -> the stage of its subagent_type; feature = spec/plan path in the prompt,
#                  else the current-feature pointer
#   Write/Edit  -> spec (<slug>.md) or plan (<slug>.plan.md) of a spec-creator / planner spec
#   Bash        -> pr-self-review verdict (`review-state.sh verdict <hash> PASS|BLOCK`), via pointer
#
# The pointer ($(git rev-parse --git-path workflow-retro.current)) holds "<specs-dir>/<slug>" of the
# last feature seen with an explicit path. Hooks also fire inside subagents; their lines carry
# in_agent_id (the subagent the call ran in) and actor = its agent_type. No prompts or code go into the ledger.
# Never blocks: always exits 0.
set -uo pipefail

input="$(cat)"
j() { jq -r "$1 // empty" <<<"$input" 2>/dev/null; }

tool="$(j .tool_name)"
cwd="$(j .cwd)"; [[ -z "$cwd" ]] && cwd="$PWD"
root="$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null)" || exit 0
cd "$root" || exit 0

SPEC_RE='((server|client|reviewer-core|e2e|mcp)/)?specs/[a-z0-9-]+(\.plan)?\.md([^a-z0-9.]|$)'

# First spec/plan path in $1 whose file carries a spec-creator / planner marker on line 1; prints "<specs-dir>/<slug> <kind>".
find_spec() {
  local p dir base
  while read -r p; do
    p="$(sed -E 's/[^a-z0-9.]$//' <<<"$p")"
    [[ -f "$p" ]] || continue
    dir="${p%/*}"; base="${p##*/}"
    case "$(head -1 "$p")" in
      '<!-- planner-plan -->') echo "$dir/${base%.plan.md} plan"; return 0 ;;
      '<!-- planner-spec -->') echo "$dir/${base%.md} plan"; return 0 ;;  # combined spec + plan
      '<!-- spec-creator -->') echo "$dir/${base%.md} spec"; return 0 ;;
    esac
  done < <(grep -Eo "$SPEC_RE" <<<"$1")
  return 1
}

pointer="$(git rev-parse --git-path workflow-retro.current 2>/dev/null)"
feature=""; kind=""; attribution="path"; stage=""; actor=""; result=""

case "$tool" in
  Agent|Task)
    actor="$(j .tool_input.subagent_type)"; actor="${actor:-general-purpose}"
    if found="$(find_spec "$(j .tool_input.prompt)")"; then feature="${found% *}"; fi
    case "$actor" in
      implementation-planner|planner) stage=plan ;;
      implementer) stage=implement ;;
      test-writer) stage=test ;;
      doc-writer) stage=docs ;;
      plan-verifier|architecture-reviewer|security-reviewer) stage=review ;;
      *) stage=support ;;
    esac
    ;;
  Write|Edit)
    found="$(find_spec "$(j .tool_input.file_path | sed "s#^$root/##")")" || exit 0
    feature="${found% *}"; stage="${found#* }"; actor="$(j .agent_type)"; actor="${actor:-main}"
    ;;
  Bash)
    cmd="$(j .tool_input.command)"
    result="$(grep -Eo 'review-state\.sh"?[[:space:]]+verdict[[:space:]]+[^[:space:]]+[[:space:]]+(PASS|BLOCK)' <<<"$cmd" | awk '{print $NF}' | head -1)"
    [[ -z "$result" ]] && exit 0
    stage=pr-self-review; actor=pr-self-review
    ;;
  *) exit 0 ;;
esac

if [[ -n "$feature" ]]; then
  [[ -n "$pointer" ]] && printf '%s\n' "$feature" > "$pointer" 2>/dev/null
else
  [[ -n "$pointer" && -s "$pointer" ]] || exit 0
  feature="$(head -1 "$pointer")"; attribution="pointer"
  [[ -d "${feature%/*}" ]] || exit 0
fi

jq -cn \
  --arg ts "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --arg session_id "$(j .session_id)" \
  --arg cwd "$cwd" \
  --arg branch "$(git branch --show-current 2>/dev/null)" \
  --arg head "$(git rev-parse --short HEAD 2>/dev/null)" \
  --arg stage "$stage" --arg actor "$actor" \
  --arg agent_id "$(jq -r '(.tool_response | objects | .agentId) // empty' <<<"$input" 2>/dev/null)" \
  --arg tool_use_id "$(j .tool_use_id)" \
  --arg in_agent_id "$(j .agent_id)" \
  --arg attribution "$attribution" --arg result "$result" \
  'def nz: if . == "" then null else . end;
   {ts:$ts, session_id:$session_id, cwd:$cwd, branch:$branch, head:$head, stage:$stage, actor:$actor,
    agent_id:($agent_id|nz), tool_use_id:($tool_use_id|nz),
    in_agent_id:($in_agent_id|nz),
    attribution:$attribution, result:($result|nz)}' \
  >> "$feature.ledger.jsonl" 2>/dev/null
exit 0
