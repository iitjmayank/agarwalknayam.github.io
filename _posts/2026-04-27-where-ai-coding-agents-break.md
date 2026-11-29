---
title: "Where AI Coding Agents Break: Six Failure Patterns From 853 Conversations"
subtitle: "Six months of shipping with Claude Code, 30+ repos, and the hooks I built to catch what the agent couldn't."
description: "Six months of shipping with Claude Code, 30+ repos, and the hooks I built to catch what the agent couldn't."
date: 2026-04-27
image: /assets/img/posts/where-ai-coding-agents-break.png
tags: [ai-agents, claude-code, engineering]
---

> **Part 1 of 3 on working with AI coding agents.** Next: [Claude Code vs Codex Is the Wrong Question]({% post_url 2026-05-04-claude-code-vs-codex-is-the-wrong-question %}), then [Hiring and Onboarding Engineers When Agents Write the Code]({% post_url 2026-05-05-hiring-and-onboarding-in-the-agent-era %}).

I've shipped code with Claude Code every day for the last six months. This is what 853 conversations across 30+ repos taught me about where AI coding agents actually break.

Most "AI agent" content is either demoware ("look, it built a todo app!") or doom ("it'll replace us"). Neither is useful if you're a founder deciding whether to put an agent on your critical path, or an engineering lead trying to figure out where it belongs in your SDLC.

So I went back through my own transcripts and pulled the failure patterns. Not the funny ones. The ones that cost me hours, broke my build, or made me stop trusting the tool for a few days. For each: the actual scenario, why it matters for a team, what I did about it, and what I want from the next generation of these tools.

*I first posted these as a daily LinkedIn series. This version adds the hooks themselves - simplified reference versions of what runs in my global settings, written against the current [Claude Code hooks reference](https://code.claude.com/docs/en/hooks).*

## 1. Empty results are a signal, not a prompt to retry {#empty-results}

**The scenario.** I asked Claude Code to query a vector DB inside one of my projects. It ran a search: `"points": []`. Ran it again. Empty. A third time with slightly different phrasing. Still empty.

The real problem: the stored paths had a repo prefix (`abc/path/...`) and Claude's queries were missing it. The data was there. The query shape was wrong.

**Why it matters.** Humans treat "zero results" as new information - something about my assumption is wrong. Current agents treat it as "try again." It cost me about 15 minutes and three identical-looking tool calls before it inspected a sample document and saw the prefix.

**What I did - two fixes, stacked.**

1. **A PostToolUse hook.** After two consecutive empty results from the same tool, it injects a message into the next turn. This single hook eliminated about 80% of the pattern for me - just a forcing function in the harness.
2. **An `/inspect-schema` slash command.** I run it at the start of any session that will hit data stores. It pulls a sample document from each collection and puts it in context before a single query fires. "Claude has to discover the schema the hard way" becomes "Claude already knows what real data looks like."

```bash
#!/usr/bin/env bash
# ~/.claude/hooks/empty-results.sh  (PostToolUse, matcher "Bash|mcp__.*")
# Two empty results in a row from the same tool -> stop, inspect the data.
input=$(cat)
session=$(jq -r '.session_id' <<<"$input")
tool=$(jq -r '.tool_name' <<<"$input")
out=$(jq -r '.tool_response | if type == "object" then (.stdout // "") else tostring end' <<<"$input")
flat=$(tr -d '[:space:]' <<<"$out")

state="${TMPDIR:-/tmp}/claude-hooks/$session.empty"
mkdir -p "$(dirname "$state")"
read -r prev_tool count 2>/dev/null <"$state"

if [[ -z $flat || $flat == "[]" || $flat == "{}" || $flat =~ \"(points|hits|results|items)\":\[\] ]]; then
  [[ $prev_tool == "$tool" ]] && count=$((count + 1)) || count=1
  echo "$tool $count" >"$state"
  if ((count >= 2)); then
    jq -n '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext:
      "You have gotten two empty results in a row. Do not re-run the query. First fetch one sample document and compare its shape to your query."}}'
  fi
else
  rm -f "$state"
fi
```

**What I want from the next gen:** after N empty or identical results, the agent should stop and inspect the shape of the data, not the shape of the query. It's the cheapest, highest-leverage improvement I can think of.

If you're running agents over your own infra, audit for this. Every vector DB, every search index, every internal API has a schema quirk. Your agent will hit it - the question is whether it wastes 15 minutes before realizing, or 30 seconds.

## 2. "Done" - but it compiled one of the three files it edited {#done-but-broken}

**The scenario.** A mid-sized Go refactor. Claude changed `cmd/indexer/main.go` and `internal/analyzer/adapter.go` and declared it done. I ran the build:

```text
undefined: L
undefined: InvalidSyntaxTree
```

The errors weren't even in my code - they were in the Go standard library; the agent's changes had wedged the module cache. A human engineer runs `go build ./...` before saying done. The agent edited, spot-checked one file, and shipped. You don't find out the build is broken until CI fails twenty minutes later.

This is the failure mode I lost the most trust over in six months.

**Why it matters.** Every "looks good, shipped it" becomes a hidden tax your engineers pay in review and rework. It's the real reason a team's "AI productivity gains" don't show up in velocity numbers.

**What I did - two fixes, stacked.**

1. **Plan mode by default for anything over 30 lines or 2 files.** It forces the agent to list every file it intends to touch before touching anything - "review a surprise PR" becomes "approve a plan, then review a predictable diff."
2. **A Stop hook that runs the build and fails loudly.** The agent can't claim "done" until the build actually passes; the errors go straight back to it.

```bash
#!/usr/bin/env bash
# ~/.claude/hooks/stop-build.sh  (Stop)
# Don't let a session end on a broken build.
input=$(cat)
[[ $(jq -r '.stop_hook_active' <<<"$input") == true ]] && exit 0  # already continuing; avoid loops
cd "$(jq -r '.cwd' <<<"$input")" || exit 0
[[ -f go.mod ]] || exit 0

if ! out=$(go build ./... 2>&1 && go vet ./... 2>&1); then
  jq -n --arg out "$(tail -n 40 <<<"$out")" \
    '{decision: "block", reason: ("The build is broken. Fix it before you say you are done:\n" + $out)}'
fi
```

**For engineering leaders:** how much of your team's review time is catching agent mistakes versus reviewing intent?

## 3. A test fails, and the agent just stops {#test-fails}

**The scenario.** A Go refactor. I asked Claude Code to make a change and verify the tests. It ran `go test` and got back:

```text
TestClassifyPackageLayer/unknown_package:
    classifyPackageLayer(...) = "application", want "unknown"
```

And stopped. It didn't open the classifier. It didn't diff against what it had just edited. It reported the failure - output I could have produced myself 30 seconds earlier - and handed control back. No hypothesis, no attempt.

This is the single biggest gap I see between Claude Code and Codex in real engineering work.

**Why it matters.** The value of an agent is proportional to how many loops it can close without you. An agent that writes code but can't debug its own code is expensive autocomplete - the person-in-the-loop cost eats the productivity gain. It's also why most "AI-assisted development" metrics mislead: count "lines of code generated" and you look great; count "tasks finished without human intervention" and you see the truth.

**What I did - two fixes, stacked.**

1. **One rule in CLAUDE.md.** It costs 30 seconds and lifts the loop-closure rate materially:

   ```markdown
   When a test fails, your next action is to diagnose: read the source, diff against
   your last edit, form a hypothesis, try a fix, re-run. Do NOT report the failure and wait.
   ```

2. **For tight inner-loop debugging, I use Codex.** Honest admission: Codex treats a failing test as the next input, not as terminal output. For red-green-refactor on an isolated failing test, it's the faster tool today. More on that in [Part 2]({% post_url 2026-05-04-claude-code-vs-codex-is-the-wrong-question %}).

**What I want from the next gen:** a failing test as a default *continuation* signal, not a stop signal. It's the single highest-leverage model-level fix for agentic coding.

**For engineering leaders:** look at last week's agent-assisted PRs. How many needed a human to restart the agent after the first test failure? That number is your real productivity ceiling - not generated LOC.

## 4. The Dockerfile that looks right and fails on first deploy {#dockerfile}

**The scenario.** I asked Claude Code to containerize a multi-language service - Go, TypeScript, Kotlin. It generated a clean-looking Dockerfile based on Alpine. The build failed:

```text
ERROR: no such package: nodejs
ERROR: no such package: openjdk17-jre
```

The agent picked Alpine because "it's small." It never checked whether the packages it needed existed in that distro's repos for that architecture. Looked right. Didn't run.

This isn't a Docker problem. It's every piece of infrastructure code an agent touches - Terraform, Helm charts, CI configs, Kubernetes manifests. All of it looks fine in isolation and fails on contact with your real environment.

**Why it matters.** Code-generation failures cost minutes. Infrastructure-generation failures cost hours, deploys, incidents, and sometimes money - a misconfigured Terraform plan is a very different failure from a broken unit test. And they often don't surface until deploy, so the "productivity gain" you measured in the PR is already spent by the time the pager goes off at 2 a.m.

**What I did - two fixes, stacked.**

1. **A PostToolUse hook that dry-runs infrastructure on every edit.** When the agent writes a Dockerfile, a `.tf` file or a Helm chart, the hook validates it and puts any failure in front of the agent before it can claim done. One lesson from building it: `docker build --check` only lints the Dockerfile - it would not have caught the Alpine failure, because that only happens when packages are actually installed. For Dockerfiles, the hook runs a real build. It's slow; that's the point.
2. **An `/infra-review` subagent before any PR.** Its single job: "Read this IaC change. List every assumption it makes about the environment. Flag any that can't be verified without actually running it." It catches what dry-runs miss - IAM permissions, network reachability, version drift.

```bash
#!/usr/bin/env bash
# ~/.claude/hooks/iac-check.sh  (PostToolUse, matcher "Edit|Write")
# Validate infrastructure files the moment the agent writes them.
input=$(cat)
file=$(jq -r '.tool_input.file_path // empty' <<<"$input")
dir=$(dirname "$file")

chart_root() { local d=$1; while [[ $d != / && ! -f $d/Chart.yaml ]]; do d=$(dirname "$d"); done; [[ -f $d/Chart.yaml ]] && echo "$d"; }

check() {
  case "$file" in
    *Dockerfile*) docker build --quiet -f "$file" "$dir" ;;  # a real build: --check alone only lints
    *.tf)         terraform -chdir="$dir" init -backend=false -input=false >/dev/null &&
                  terraform -chdir="$dir" validate -no-color ;;
    *.yaml|*.yml) chart=$(chart_root "$dir") || return 0; helm lint "$chart" ;;
    *)            return 0 ;;
  esac
}

if ! out=$(check 2>&1); then
  jq -n --arg f "$file" --arg out "$(tail -n 30 <<<"$out")" \
    '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext:
      ("Validation failed for " + $f + ". Fix this before moving on:\n" + $out)}}'
fi
```

**What I want from the next gen:** infrastructure agents that validate against real cloud APIs before claiming success. AWS, GCP and HashiCorp all expose dry-run modes; most coding agents don't use them. That's a tooling gap, not a model gap - and it's embarrassing that it's still open in 2026.

## 5. Ten retries, zero notifications {#retry-storm}

**The scenario.** Claude Code hit `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` on an API call. Retried. Retried. Ten times. I was in another tab. When I came back, the session had been stalled for minutes - no error surfaced, just quiet retries into the void.

A cert error isn't transient. It's a config problem that needs a human. The agent didn't distinguish, and didn't escalate.

This is the failure mode that scares me most for autonomous agents in production - not the loud failures, the silent ones. A stuck agent and a busy agent look identical from the outside.

**Why it matters.** Retries are right for flaky networks. They are wrong for everything else - auth failures, schema mismatches, permission errors, config drift - and agents today don't classify the difference. For a founder, this is the risk that kills autonomous-agent adoption: your agent looks like it's shipping, it's actually looping, and by the time you notice you've paid the opportunity cost of the engineer who'd have caught it in 30 seconds.

**What I built.**

1. **A retry-storm detector.** When the same error fires three times in a row from the same tool, it logs a `retry_storm` entry and tells the agent to stop. (In current Claude Code, failed tool calls fire a separate `PostToolUseFailure` event, so that's where it lives.)
2. **A global failure log.** Append-only JSONL at `~/.claude/failure-log.jsonl`, with four categories: `retry_storm`, `user_correction`, `tool_rejection`, `session_reflection`. Every session, every project.
3. **A weekly grep.** This is the part that changed how I think about agents. Patterns invisible in any single session become obvious across 50 of them. This entire series was sourced from that log - not anecdotes, data.

```bash
#!/usr/bin/env bash
# ~/.claude/hooks/retry-storm.sh  (PostToolUseFailure, matcher "*")
# Same error three times in a row -> stop retrying and escalate.
input=$(cat)
session=$(jq -r '.session_id' <<<"$input")
tool=$(jq -r '.tool_name' <<<"$input")
err=$(jq -r '.error' <<<"$input" | head -n 3)
sig=$(printf '%s|%s' "$tool" "$err" | shasum | cut -c1-12)

state="${TMPDIR:-/tmp}/claude-hooks/$session.retry"
mkdir -p "$(dirname "$state")"
read -r prev count 2>/dev/null <"$state"
[[ $prev == "$sig" ]] && count=$((count + 1)) || count=1
echo "$sig $count" >"$state"

if ((count == 3)); then
  jq -nc --arg s "$session" --arg p "$(jq -r '.cwd' <<<"$input")" --arg t "$tool" --arg e "$err" \
    '{ts: (now | todate), category: "retry_storm", session: $s, project: $p, tool: $t, detail: $e}' \
    >>~/.claude/failure-log.jsonl
  jq -n --arg e "$err" '{hookSpecificOutput: {hookEventName: "PostToolUseFailure", additionalContext:
    ("Stop retrying. This error has fired 3 times in a row:\n" + $e +
     "\nIt is probably not transient. Change approach, or stop and ask the user.")}}'
fi
```

**What I want from the next gen:** retry classification, a visible heartbeat in the UI, and auto-escalation after N silent retries. All harness-level fixes; any leading tool could ship them in a sprint.

**For founders building agent products:** your observability needs to be better than your IDE's. The user can't see what the agent sees. Make the invisible visible - or a hook-savvy user will do it for you and post it on LinkedIn.

## 6. You asked for one bug fix. It rewrote 200 lines across four files {#scope-creep}

**The scenario.** I asked Claude Code to update one function in `handle_search.go`. It decided the surrounding code "could be cleaner" and started restructuring three adjacent files. None of them were in my ask. All of them were already mid-diff when I caught it. Twice in one month I had to hard-reject an edit with "STOP what you are doing and wait."

Scope creep from an agent is worse than from a junior engineer. A junior pauses and pings you. An agent generates 200 lines of plausible "improvements" in the time it takes you to realize it's off-track.

**Why it matters.** Agents err toward doing rather than asking. Every unreviewed edit outside your intended blast radius is a diff your reviewer now has to untangle from the real change. Review time inflates; signal-to-noise collapses. That's the stealth tax - not "agents write bad code" but "reviewers can no longer tell what the PR is actually for."

**What I changed** - the single highest-ROI habit in six months:

1. **Plan mode is the default for anything non-trivial.** Shift+Tab twice before most prompts. The agent drafts a plan, lists the files it will touch, and asks for approval before any edit.
2. **Plans must list files NOT to touch.** A CLAUDE.md rule: every plan includes an "Out of scope" section. Positive scoping is easy. Negative scoping is where the discipline lives.
3. **A user-correction hook.** It catches when I type "stop", "revert" or "that's wrong" and writes it to the failure log. Over time it tells me whether I'm prompting vaguely - the correction rate is a mirror on my own clarity.

```bash
#!/usr/bin/env bash
# ~/.claude/hooks/user-correction.sh  (UserPromptSubmit)
# Log corrections; print nothing, so the prompt reaches Claude untouched.
input=$(cat)
prompt=$(jq -r '.prompt' <<<"$input")
if grep -Eiq '^[[:space:]]*(stop|revert|undo|wait|no[,.! ]|that.?s (wrong|not what))' <<<"$prompt"; then
  jq -nc --arg s "$(jq -r '.session_id' <<<"$input")" --arg p "$(jq -r '.cwd' <<<"$input")" --arg d "${prompt:0:200}" \
    '{ts: (now | todate), category: "user_correction", session: $s, project: $p, detail: $d}' \
    >>~/.claude/failure-log.jsonl
fi
exit 0
```

**What I want from the next gen:** automatic plan-mode gating for any edit over 30 lines or 2 files. A built-in setting, not a user habit.

**For engineering leaders:** if your team isn't using plan mode by default, they're doing review theater, not engineering. Make it the norm this week - the review-time delta is immediate.

## The toolkit {#the-toolkit}

Everything above, in one place.

**Hooks** - in `~/.claude/settings.json`, so they apply to every project:

```json
{
  "hooks": {
    "PostToolUse": [
      { "matcher": "Bash|mcp__.*", "hooks": [{ "type": "command", "command": "~/.claude/hooks/empty-results.sh" }] },
      { "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": "~/.claude/hooks/iac-check.sh", "timeout": 600 }] }
    ],
    "PostToolUseFailure": [
      { "matcher": "*", "hooks": [{ "type": "command", "command": "~/.claude/hooks/retry-storm.sh" }] }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "~/.claude/hooks/stop-build.sh", "timeout": 300 }] }
    ],
    "UserPromptSubmit": [
      { "hooks": [{ "type": "command", "command": "~/.claude/hooks/user-correction.sh" }] }
    ]
  }
}
```

| Hook | Event | Catches |
|---|---|---|
| `empty-results.sh` | PostToolUse | Re-running a query that keeps coming back empty |
| `stop-build.sh` | Stop | Saying "done" on a broken build |
| `iac-check.sh` | PostToolUse | Infrastructure that looks right but doesn't build or validate |
| `retry-storm.sh` | PostToolUseFailure | Silent retries of an error that isn't transient |
| `user-correction.sh` | UserPromptSubmit | My own vague prompts, measured by how often I correct the agent |
{: .wrap-first}

**CLAUDE.md rules:**

```markdown
- Every plan includes an "Out of scope" section listing files you will not touch.
- Use plan mode for any change over 30 lines or 2 files.
- When a test fails, diagnose before reporting: read the source, diff against your
  last edit, form a hypothesis, try a fix, re-run.
```

**Commands and subagents:** `/inspect-schema` at the start of any session that touches data stores; an `/infra-review` subagent before any PR that changes infrastructure.

**The weekly grep** - the habit that turns one-off frustrations into patterns:

```bash
# What went wrong most often?
jq -r '.category' ~/.claude/failure-log.jsonl | sort | uniq -c | sort -rn
# Which errors keep causing retry storms?
jq -r 'select(.category == "retry_storm") | .detail' ~/.claude/failure-log.jsonl | sort | uniq -c | sort -rn | head
```

None of this is exotic. It's about 150 lines of bash, and it turned the agent from something I supervised into something I could leave alone for a while. If you've built your own hooks, I'd love to see them.

**Next:** [Claude Code vs Codex Is the Wrong Question →]({% post_url 2026-05-04-claude-code-vs-codex-is-the-wrong-question %})

---

*Originally published as a daily LinkedIn series, April 27 - May 3, 2026. The hook scripts are simplified reference versions; check them against the [hooks reference](https://code.claude.com/docs/en/hooks) for your Claude Code version.*
