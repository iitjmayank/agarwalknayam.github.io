---
title: "A Runtime for Millions of Agents"
subtitle: "The high-level design: requirements, every component, the data model, key flows, why gVisor, and why Agent Substrate is not the foundation."
description: "The high-level design: requirements, every component, the data model, key flows, why gVisor, and why Agent Substrate is not the foundation."
date: 2026-10-06
image: /assets/img/posts/runtime-for-millions-of-agents.png
tags: [agents, infrastructure, architecture]
---

> **Part 3 of 3 on the infrastructure underneath agents.** Previously: [Agents Are Not Web Services]({% post_url 2026-10-01-agents-are-not-web-services %}) and [A Runtime for Your First Few Hundred Agents]({% post_url 2026-10-02-runtime-for-your-first-few-hundred-agents %}).

**TL;DR**

- **Sessions are records, not processes.** Everything running is a cache of an event log and content-addressed files, so resume, recovery and migration are the same two-second operation, on any node.
- **Untrusted code runs in gVisor,** driven by a trusted harness outside the sandbox, so a breached sandbox still can't forge the journal.
- **Agent Substrate solves only the scheduling layer.** Side-effect safety, fan-out budgets and model capacity are the rest of the design.

[The first essay]({% post_url 2026-10-01-agents-are-not-web-services %}) ended on three questions, and [the second]({% post_url 2026-10-02-runtime-for-your-first-few-hundred-agents %}) built a runtime for hundreds of agents before showing five ways it breaks. This essay is the design that answers them: a high-level design from requirements to the flows that matter, plus why we chose gVisor and why Agent Substrate is not the foundation.

*If you've read parts 1 and 2, section 1 is the "previously on" recap; skip straight to the diagram in section 2.*

## 1. Requirements

Here they are as eight promises the design has to keep - and every component below exists to keep at least one of them.

| Promise | Target | Why it matters |
| --- | --- | --- |
| Resume anywhere | p95 of 2-3 s to first token, after any idle, on any node | Users come back after days, often from another device |
| Lose no work | At most one step lost on any crash, node loss or zone loss | Agents run for hours or days; starting over is not an option |
| Never repeat a side effect | An effectful tool never silently runs twice | The double invoice from [the first essay]({% post_url 2026-10-01-agents-are-not-web-services %}) |
| Explain every action | Every step's inputs, model, tokens and result recorded; any session replayable from any step | You can't debug, audit or trust what you can't replay |
| Idle costs storage | A dormant session costs its bytes, not a machine | Agents are idle roughly 98% of the time |
| Bound what agents spawn | Depth, fan-out and token budgets enforced outside the agent | One confused parent must not drain a budget or a cell |
| Untrusted by default | Model-written code never shares a kernel with another tenant | The escape record from [the first essay]({% post_url 2026-10-01-agents-are-not-web-services %}) |
| Scale | 5M agents, about 1B resumable sessions, 100K-1M running at peak | The planning numbers behind every sizing choice |
{: .wrap-first}

The non-goals are the application layer from [the second essay]({% post_url 2026-10-02-runtime-for-your-first-few-hundred-agents %}): prompts and skills, evals, the connector catalog, chat UI, billing and model serving. The runtime should serve any agent product without knowing what the agent does.

## 2. Architecture at a glance

The platform is a stack of identical cells, each serving about 500K agents; the figure shows one. Every component carries its purpose, because in an HLD the why matters as much as the what.

<figure class="diagram">
{% include diagrams/agents/one-cell.svg %}
</figure>

Read the middle column top to bottom: a request enters at the edge, the activator wakes the session onto a trusted worker, and the worker drives an untrusted sandbox. The left column is what happens around a session - triggers, long jobs, suspend-time work. The right column is how a session touches the world - models, side effects, browsers. Everything the session is lives in the data plane at the bottom, which is why any box above it can die without losing anything.

**Nine of these boxes are ours to build:** the activator, supervisor, warm-pool operator, capacity controller, reflex layer, tool proxy, job executor, compactor and device gateway. Everything else is a managed service or open source - DynamoDB and S3 for state, Kafka (MSK) for the control bus, LiteLLM for the model gateway, gVisor for the sandboxes, and OpenTelemetry into OpenSearch and Grafana for traces. That ratio is the maintainability strategy: spend novelty only where nothing off the shelf fits.

## 3. Data model

> Everything in this design is counted in steps. A step is one model call plus the tool calls it asks for. When a step finishes, the worker commits its RESULT to the event log and a new version of the file manifest - that commit is what "lose at most one step" means. Steps are short by design: any tool expected to run longer than about a minute becomes a detached job (flow 4.3).

A session is five records, and none of them is a process.

| Part | What it holds | Where it lives | Size, roughly |
| --- | --- | --- | --- |
| Registry row | Tier (hot or cold), lease owner, fencing token, log offset, pointers to the manifest and compacted context | DynamoDB | Under 1 KB |
| Task-tree row | Parent, depth, budget and policy for every spawned session | DynamoDB, beside the registry | Under 1 KB |
| Event log | Every message, every tool INTENT and RESULT, and the model and version used at each step | DynamoDB for the recent tail, S3 for the archive | About 2 MB raw, compressing about 5x |
| File manifest + chunks | The workspace as content-addressed chunks, with repos shared across sessions | S3, with a read-through NVMe cache on each node | About 50 MB of changes per session before dedup |
| Compacted context | A dense summary written at suspend, used as the resume prefix | S3 | Tens to hundreds of KB |
{: .wrap-first}

Two more records belong to the agent rather than the session: its memory document and, for browser work, its profile in the vault.

Memory images are deliberately absent. Nothing in a session depends on a process having survived, which is what lets any node, zone or Spot instance pick it up.

At this scale the storage math shapes the design. A billion session records at about 2 MB each is roughly 2 PB of raw logs. At about 50 MB each, files stored naively would be about 50 PB. So compression, S3 lifecycle tiers, content dedup and a decay policy - drop a dormant session's file changes after about 90 idle days, keep its log - are requirements, not optimizations.

## 4. Key flows

The clearest way to see the design move is to follow one session through its life. A session is always in one of three states, and every flow below is one arrow between them:

<figure class="diagram">
{% include diagrams/agents/session-states.svg %}
</figure>

**Cold** means the session is only a record - its log and files in storage - costing bytes, not compute. **Hot** means a trusted worker and a sandbox are running its steps; it is the only state that costs compute. **Waiting** means it is parked on a job, a timer, an inbox message or a human, also without a machine.

Here is the session we'll follow. On day 1, a platform team asks an agent to migrate 400 services to a new logging library: open the PRs, shepherd them through review, report back. It will take three weeks, and the agent will spend almost all of them cold or waiting. Each day below is one flow.

### 4.1 Day 1: it splits the work

The root agent fans out one child per team.

<figure class="diagram">
{% include diagrams/agents/task-tree.svg %}
</figure>

Each child is a full session with its own log and lease, and the root's policy - await, detach or cancel - decides what happens to its children when it finishes or dies.

*Without this:* one planner bug spawns children that spawn children, and the tree drains a budget - or a cell - over a weekend.

### 4.2 Day 2: a node dies at minute 31

A child's next step emails a team about their PR, and the node under it dies mid-step:

<figure class="diagram">
{% include diagrams/agents/minute-31.svg %}
</figure>

The journal behind it:

```python
def run_tool(session, step, call):
    key = f"{session.id}:{step}"                  # same key on every retry
    log.append(session, step, "INTENT", call, key)
    log.append(session, step, "RESULT", proxy.execute(call, idempotency_key=key))

def recover(step):                                # INTENT written, no RESULT
    if step.tool.kind in ("pure", "idempotent"):
        return run_tool(step.session, step.n, step.call)  # safe to rerun
    status = proxy.lookup(step.key)               # effectful: ask, never redo blindly
    if status.done: log.append(step.session, step.n, "RESULT", status.result)
    elif status.never_ran: run_tool(step.session, step.n, step.call)
    else: escalate_to_human(step)
```

At most step 58 is redone, and the email goes out exactly once.

*Without this:* the team gets the email twice - or, if the tool moved money, gets charged twice.

### 4.3 Day 3: a two-hour test suite

The suite is far too long to run inside a step.

1. The worker writes INTENT and hands the suite to the job executor.
2. The executor starts a job sandbox on a copy-on-write fork of the session's file manifest - a pointer copy, not a disk copy.
3. The session suspends and releases its sandbox; it is now waiting. The job heartbeats, and anyone can watch its progress without waking the session.
4. When the suite finishes, the job posts to the session's inbox. The session wakes, records RESULT and decides which outputs to apply.

*Without this:* a sandbox sits hot for two hours, doing nothing but wait.

### 4.4 Day 9: a review comment arrives

A reviewer comments on a PR. The event lands on the connector queue, and the reflex layer reads the agent's memory to decide: ignore it, fold it into a digest, or wake the agent - and a wake is just the resume in 4.5. Suppressing more than 90% of candidate wakes is how an agent works around the clock without a machine running around the clock.

*Without this:* every webhook wakes a sandbox, and "always on" quietly comes back.

### 4.5 Day 16: you come back after fifteen days

You open the root session from your phone. Here is the key: resume is not replay - everything expensive was done at suspend, while nobody was waiting.

1. The request hits the API edge; the cell router sends it to the session's cell.
2. The activator reads the registry row and takes the lease with a conditional write that bumps the fencing token.
3. It pairs a pre-started sandbox from the warm pool with a free slot on a trusted worker - nothing is scheduled.
4. The worker loads the compacted context and the log tail.
5. The sandbox mounts the file manifest lazily; chunks arrive on first read.
6. The first model call goes out through the gateway.

<figure class="diagram">
{% include diagrams/agents/resume-latency.svg %}
</figure>

*Without this:* resume means replaying fifteen days of history - or keeping a machine alive for fifteen days just in case.

### 4.6 Day 20: the nightly report fails

The agent's nightly status report fails twice in a row.

1. The task-health surface alerts the owner instead of letting the report quietly stop arriving.
2. The event log has every step: inputs, model and version, token counts, the tool call and its result, and a trace ID shared with every service that touched it.
3. To reproduce the failure, fork the session at the failing step. A new sandbox mounts the file manifest as it was at that step, and the harness replays from there in a scratch copy with effectful tools stubbed out.

The record that makes resume possible is the same record that makes debugging possible.

*Without this:* the report silently stops, and nobody can say which step broke.

### 4.7 Across all three weeks

Three habits keep a task this long healthy: compact at every suspend, re-validate the world and pin the model on every wake, and stop at milestone gates for a human.

<figure class="diagram">
{% include diagrams/agents/three-weeks.svg %}
</figure>

Nothing here is special machinery for long tasks. Timers, the inbox, compaction, the task tree and the event log already existed; a three-week task, holding compute for perhaps a few hours in total, is simply what you get when they compose.

## 5. Isolation: why gVisor

[The first essay]({% post_url 2026-10-01-agents-are-not-web-services %}) left a question: what if untrusted code never talked to the host kernel at all? There are three serious ways to run it.

|  | Hardened containers | gVisor (our pick) | Firecracker microVMs |
| --- | --- | --- | --- |
| Boundary | The shared host kernel, filtered by seccomp | A user-space kernel (the Sentry), written in Go | A real guest kernel on KVM |
| An escape needs | One host kernel bug | A Sentry bug, then a host bug through a small, filtered door | A bug in KVM or the jailed VMM |
| Start and density | Fastest | Container-like; it is just a Kubernetes RuntimeClass | 125 ms boot, under 5 MiB of VMM overhead per microVM |
| The catch | Policies for unknown code are near impossible to write | Syscall-heavy I/O is slower; we run it ourselves on EKS | Needs KVM on the host - on EC2, usually bare-metal instances |
{: .wrap-first}

[gVisor](https://github.com/google/gVisor) intercepts every syscall a sandboxed program makes and handles it in the Sentry, its own kernel written in a memory-safe language. The Sentry has no direct access to host files - a separate process called the Gofer opens them on its behalf - and runs its own network stack. The few host syscalls it does make are themselves filtered by seccomp. So an attacker who breaks the Sentry is still in user space, facing a much smaller door.

[Firecracker](https://www.usenix.org/conference/nsdi20/presentation/agache) is the strongest boundary of the three. It runs Lambda and Fargate, and xAI's [GrokBot isolates accounts](https://forkast.news/?p=130108) with it. But it wants a KVM host and a guest kernel per sandbox.

We pick gVisor because this platform lives on density and activation speed: we keep warm pools of sandboxes and suspend them constantly. gVisor gives most of a VM's isolation at a container's weight, and [Google's own agent stack](https://www.solo.io/topics/ai-infrastructure/how-google-agent-substrate-works) builds on it. Regulated tenants can still get dedicated Firecracker node pools, because the choice is per RuntimeClass, not per platform.

Adopting it is one line per pod once nodes have `runsc` installed:

```yaml
spec:
  runtimeClassName: gvisor
```

**What if the agent needs Docker?** Never Docker-in-Docker: a privileged container or a mounted Docker socket hands the sandbox root on the host, which is exactly how the o1 model in [the first essay]({% post_url 2026-10-01-agents-are-not-web-services %}) started its own container. [Basic Docker runs inside gVisor](https://gvisor.dev/docs/tutorials/docker-in-gvisor), heavier nesting goes to the Firecracker pool, and image builds can skip the daemon entirely with rootless BuildKit or Kaniko.

## 6. Scale

Three decisions let one design stretch from a few thousand sessions to billions.

**Kubernetes runs the fleet; it never holds the sessions.** [The second essay]({% post_url 2026-10-02-runtime-for-your-first-few-hundred-agents %}) showed what happens when [the control plane doubles as inventory](https://status.openai.com/incidents/ctrsv3lwd797/write-up). So the registry of billions of sessions lives in DynamoDB; Kubernetes only runs pods - workers, sandboxes, pools - and the activator assigns sessions to them without ever calling the scheduler.

**Cells cap the blast radius.** The whole stack - registry tables, supervisor, pools, gateway - is cut into cells of about 500K agents, with a thin router in front. One tenant's runaway agent tree or one bad deploy stays inside one cell. Traffic is assumed to be Pareto-skewed, with about 20% of tenants driving 80% of load, so large tenants are spread across cells, quotas are enforced per tenant per cell, and any tenant above about 5% of a cell's capacity graduates to a dedicated cell.

**Model capacity is procured, not assumed.** At the low end of the planning band - 100K running sessions, two model calls a minute each, 30K-token contexts, 85% served from the prompt cache - demand is around 900 million uncached input tokens per minute. Standard provider tiers are measured in the low millions, so no single account, or single provider, can be assumed to cover peak. So the gateway treats capacity like any other reserved resource: it buys from a portfolio of providers, cloud channels and commitment tiers, stretches it with prompt caching - on Anthropic, [cached input doesn't count toward the rate limit](https://platform.claude.com/docs/en/api/rate-limits) - and decides in advance who waits when it runs short. A session stuck waiting suspends and releases its sandbox, so a rate-limit wait costs storage, not compute.

## 7. Failure handling

Section 4 and section 8 already cover partitions, compromised sandboxes and runaway trees; this table covers every other failure.

| Failure | What happens |
| --- | --- |
| Model call returns 5xx or times out | Bounded retry with jitter, then another capacity pool for the same model family, then another provider |
| Model call returns 429 | Honor `retry-after`, mark the pool drained, move to a pool with headroom; never retry the same pool inside its reset window |
| Worker, sandbox or Spot node lost | Worker node: flow 4.2. Sandbox node only: the worker keeps its lease, gets a fresh sandbox and reruns the step, with no lease wait. Spot reclaim: an unplanned suspend |
| Long job dies or hangs | A missed heartbeat or wall-clock limit trips the watchdog; it reruns from the fork or the job's checkpoint |
| Parent session is gone | An orphan sweep cancels its jobs |
| Per-session state keeps growing | Disk quotas and garbage collection with an alert on GC debt - the [Cowork failure](https://github.com/anthropics/claude-code/issues/59856) from [the second essay]({% post_url 2026-10-02-runtime-for-your-first-few-hundred-agents %}) |
| Zone or region lost | Everything is multi-zone, with warm pools spread across zones; S3 cross-region replication and DynamoDB global tables feed a DR region |
{: .wrap-first}

## 8. Security controls

gVisor is the wall, but the design assumes the wall will someday be breached, so three rules limit what a breach can reach:

- **The harness lives outside the sandbox.** A compromised sandbox can lie in a tool's output, but it cannot forge the journal.
- **No credentials ever enter a sandbox.** The broker makes privileged calls, connector calls happen server-side, and browser logins stay in an encrypted vault.
- **Nothing leaves except through the egress proxy.** Allowlists are per tenant, and the cloud metadata endpoint is unreachable from any sandbox.

## 9. Why not just Agent Substrate?

[Agent Substrate](https://github.com/agent-substrate/substrate), which Google [previewed in May 2026](https://cloud.google.com/blog/products/containers-kubernetes/bringing-you-agent-sandbox-on-gke-and-agent-substrate), is the closest thing on the shelf. It maps many agent "actors" onto a few ready worker pods - its demo runs about 250 stateful sessions on 8 pods - and suspends idle ones with full snapshots of memory and filesystem. It supports gVisor and microVM sandboxes.

We borrow its best ideas outright: scheduling outside the Kubernetes API, warm pools of workers, a stable session identity with movable routing, and restore on any node. In our diagram, those ideas live in the activator and the warm-pool operator.

We don't adopt it as the foundation, for two reasons.

1. **Memory snapshots suit minutes, not weeks.** A RAM image is perfect for a thirty-second pause. After fifteen days, the tokens inside it have expired, its network connections are dead, and it restores only onto a compatible runtime and machine type. An event log survives all of that, which is why section 3 has no memory images at all.
2. **It is only the scheduling layer.** It is explicitly not an SDK for building agents: there is no side-effect journal, idempotency, credential broker, reflex layer or model gateway. It would replace two boxes in the diagram and leave the other twenty.

If the project matures, the activator is the natural seam: Substrate could take over scheduling while the log, journal and gateway stay as they are.

## Back to the three questions

What if untrusted code never talked to the host kernel? It talks to gVisor's Sentry instead, and the host sees only a small, filtered set of calls. What if a session were a record you could put down, pick up and read back anywhere? It is: every running thing in the diagram is a cache of it. What if something the agent can't talk its way past kept count of everything it spawns? The task-tree table and the gateway's budgets do exactly that.

Everything else - the journal, the fencing tokens, the supervisor, the cells, the capacity portfolio - exists so that picking a session back up is always safe, always cheap, and never does anything twice.

## References

1. [gVisor](https://github.com/google/gVisor) - README, google/gVisor on GitHub
2. [Docker in gVisor](https://gvisor.dev/docs/tutorials/docker-in-gvisor) - gVisor documentation
3. [Firecracker: Lightweight Virtualization for Serverless Applications](https://www.usenix.org/conference/nsdi20/presentation/agache) - Agache et al., NSDI 2020
4. [What is AWS Firecracker? The microVM technology, explained](https://northflank.com/blog/what-is-aws-firecracker) - Northflank, January 2026
5. [Same Blueprint, Different Locks: GrokBot and Muse Ship the Persistent Agent VM](https://forkast.news/?p=130108) - Forkast, September 2026
6. [How Google Agent Substrate Works: 250 Agents, 8 Pods](https://www.solo.io/topics/ai-infrastructure/how-google-agent-substrate-works) - Solo.io
7. [Agent Sandbox on GKE is now available for everyone, and a first look at Agent Substrate](https://cloud.google.com/blog/products/containers-kubernetes/bringing-you-agent-sandbox-on-gke-and-agent-substrate) - Google Cloud blog, May 20, 2026
8. [Agent Substrate](https://github.com/agent-substrate/substrate) - agent-substrate/substrate on GitHub
9. [Add DialForNode and always finalize in FinalizeSuspendedStep, PR #813](https://github.com/agent-substrate/substrate/pull/813) - agent-substrate/substrate, August 2026
10. [API, ChatGPT & Sora Facing Issues - write-up](https://status.openai.com/incidents/ctrsv3lwd797/write-up) - OpenAI, December 2024
11. [Rate limits](https://platform.claude.com/docs/en/api/rate-limits) - Claude Platform documentation
12. [Cowork sandbox fills its disks and scheduled tasks fail silently, issue #59856](https://github.com/anthropics/claude-code/issues/59856) - anthropics/claude-code on GitHub
13. [Idempotent requests](https://stripe.com/docs/idempotency) - Stripe API documentation

---

*Originally published on [LinkedIn](https://www.linkedin.com/pulse/runtime-millions-agents-mayank-agarwal-lk3hc/).*
