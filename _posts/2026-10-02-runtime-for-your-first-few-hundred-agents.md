---
title: "A Runtime for Your First Few Hundred Agents"
subtitle: "Eight design rules, a deliberate scope, and the pod-per-session baseline - plus five public stories of where it runs out."
description: "Eight design rules, a deliberate scope, and the pod-per-session baseline - plus five public stories of where it runs out."
date: 2026-10-02
image: /assets/img/posts/runtime-for-your-first-few-hundred-agents.png
tags: [agents, infrastructure, kubernetes]
---

> **Part 2 of 3 on the infrastructure underneath agents.** Previously: [Agents Are Not Web Services]({% post_url 2026-10-01-agents-are-not-web-services %}). Next: [A Runtime for Millions of Agents]({% post_url 2026-10-06-runtime-for-millions-of-agents %}).

If you run a few hundred agents today, you almost certainly have something that works. Maybe it is a VM per agent, maybe a pod per session. The bill is tolerable and nobody has been paged in a month.

In [the previous essay]({% post_url 2026-10-01-agents-are-not-web-services %}), we saw that agents share one runtime shape and five problems. This one makes the setup you already run deliberate: the rules it should follow, what it should and should not try to solve, and the architecture that falls out. At the end, we look at five public stories that show exactly where it runs out.

## Eight design rules

1. **A session is a record, not a process.** The conversation, the files and the record of side effects live in storage. A running process is a cache of that record, and can be thrown away. The same record is how you debug and audit it.
2. **Idle costs storage, not compute.** If nothing is happening, nothing should be running.
3. **Write down every side effect before it happens.** Record the intent, do the thing, record the result. Attach an [idempotency key](https://stripe.com/docs/idempotency) so a retry can ask "did this already happen?" instead of doing it twice.
4. **All agent code is untrusted.** Including the script the agent wrote for you five minutes ago.
5. **One writer per session.** Two processes advancing the same session is how silent corruption starts.
6. **Something outside the agent keeps count.** Caps on depth, fan-out and tokens are enforced by the platform, never left to the agent's judgment.
7. **Do expensive work when nobody is waiting.** Summarize the context and pack the workspace at suspend time, not at resume time.
8. **Be boring everywhere else.** Spend novelty only where nothing off the shelf fits.

## What this covers, and what it doesn't

The runtime should serve any agent product without knowing what the agent does. So the line sits between running agents and building them.

**Covered in this series:**

- Isolating the code agents run
- Persisting, suspending and resuming sessions
- Recovering from crashes without repeating side effects
- Compute and token cost
- Multi-tenancy and scale

**Deliberately left out:** prompts, skills and agent behavior, which belong to the application layer; evals and output quality; the connector catalog and OAuth flows; chat UI, clients and billing; and model training and serving, since models come from external APIs.

## From a VM per agent to a pod per session

Start where most teams start: one VM per agent. At 100 agents on small instances it costs about $7K a month, isolation is a real VM boundary, and state management is "it's on the disk." If you are here, keep it. It gets the instinct right - each user gets their own box - and gets the economics wrong, because it pays for every idle hour.

The move that carries you comfortably into the hundreds is one you already know: Kubernetes, with a pod per *active* session rather than per agent. The eight rules shape everything else.

- **A sessions table.** One row per session in Postgres - status, a pointer to its workspace snapshot, and a lease. At this size Postgres is plenty.
- **Suspend on idle.** After a few idle minutes, an idle reaper packs the workspace to S3, writes the pointer and deletes the pod. Resume creates a pod, restores the workspace and reloads the conversation from Postgres.
- **Hardened pods.** Non-root, the default seccomp profile, dropped capabilities, no service-account token, default-deny network policy, egress only through a proxy. No secrets inside the pod.
- **A tool proxy.** Every effectful tool call goes through a small proxy that stamps an idempotency key and logs intent and result.
- **A versioned lease.** The lease column carries a version number, so a pod that lost its lease cannot keep writing.
- **A budget and a trace.** A parent column and a cap on live sessions per agent, and every step logged with its model, tokens and result, so a failed task can be read back.

<figure class="diagram">
{% include diagrams/agents/baseline-pod-per-session.svg %}
</figure>

Compute now follows activity instead of headcount: at 2% activity, 300 agents keep roughly six pods busy at a time, not 300. A crashed pod loses at most the work since its last write. One honest caveat: hardened containers are a mitigation, not a boundary. For a few hundred agents run by your own team, that trade can be acceptable. For untrusted tenants, it isn't.

## Five stories from where this stops working

**The control plane is not a database.** On December 11, 2024, a new telemetry service at OpenAI made every node run expensive Kubernetes API calls. [The API servers in its largest clusters fell over](https://status.openai.com/incidents/ctrsv3lwd797/write-up), DNS followed, and every OpenAI service was degraded or down for over four hours. Kubernetes itself [documents a design envelope](https://kubernetes.io/docs/setup/cluster-large/) of 5,000 nodes, 150,000 pods and 110 pods per node. Model millions of sessions as pods or custom resources, and your product's inventory lives in exactly that control plane.

**Failures nobody sees.** A [Cowork bug report](https://github.com/anthropics/claude-code/issues/59856) describes per-session state accumulating with no garbage collection until the sandbox's two ~10 GB disks filled. From then on every new session, including every scheduled task, failed silently - no surfaced error, no documented recovery. At hundreds of sessions, someone eventually notices. At millions, nobody does, and the storage bill grows anyway.

**The loop that multiplies.** The same report links a second bug: a scheduled-task heartbeat that created hundreds of junk sessions. Our baseline caps live sessions per agent, but nothing tracks trees of agents spawning agents across a fleet, and every junk session is billable compute and tokens.

**The retry that charges twice.** Stripe built [idempotency keys](https://stripe.com/docs/idempotency) into its API because a network can fail after the server acts but before the client hears back. Agents retry far more often than payment clients, and the thing deciding to retry is a model.

**The runtime is not a wall.** [OWASP's Docker cheat sheet](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/Docker_Security_Cheat_Sheet.md) warns that escapes like Leaky Vessels, in the container runtime itself, typically end with root on the host. Our hardened pods still share one kernel per node - the problem from [the previous essay]({% post_url 2026-10-01-agents-are-not-web-services %}), now inside our own cluster.

Every story has the same shape: something that works at hundreds becomes the bottleneck at millions. In the final essay, we design for all five at once - and answer the questions we left open in [the first essay]({% post_url 2026-10-01-agents-are-not-web-services %}).

**Next:** [A Runtime for Millions of Agents →]({% post_url 2026-10-06-runtime-for-millions-of-agents %})

## References

1. [Idempotent requests](https://stripe.com/docs/idempotency) - Stripe API documentation
2. [API, ChatGPT & Sora Facing Issues - write-up](https://status.openai.com/incidents/ctrsv3lwd797/write-up) - OpenAI, December 2024
3. [Considerations for large clusters](https://kubernetes.io/docs/setup/cluster-large/) - Kubernetes documentation
4. [Cowork sandbox fills its disks and scheduled tasks fail silently, issue #59856](https://github.com/anthropics/claude-code/issues/59856) - anthropics/claude-code on GitHub
5. [Docker Security Cheat Sheet](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/Docker_Security_Cheat_Sheet.md) - OWASP

---

*Originally published on [LinkedIn](https://www.linkedin.com/pulse/runtime-your-first-few-hundred-agents-mayank-agarwal-fbfgc/).*
