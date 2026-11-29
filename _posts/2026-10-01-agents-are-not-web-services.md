---
title: "Agents Are Not Web Services"
subtitle: "Four products that look nothing alike, and the five runtime problems they all share."
description: "Four products that look nothing alike, and the five runtime problems they all share."
date: 2026-10-01
image: /assets/img/posts/agents-are-not-web-services.png
tags: [agents, infrastructure, systems]
---

> **Part 1 of 3 on the infrastructure underneath agents.** Next: [A Runtime for Your First Few Hundred Agents]({% post_url 2026-10-02-runtime-for-your-first-few-hundred-agents %}), then [A Runtime for Millions of Agents]({% post_url 2026-10-06-runtime-for-millions-of-agents %}).

If you have ever shipped an agent to production, you have watched it do something no web service does. It works for four minutes, goes quiet for four days, and then expects to pick up exactly where it left off - same files, same half-written plan, same memory of what it already did. The request-response model most of us grew up on has no slot for that.

This essay is the first of three on the infrastructure underneath agents. Four products that look nothing alike, and the five problems they all share. The next two build the runtime - first for [hundreds of agents]({% post_url 2026-10-02-runtime-for-your-first-few-hundred-agents %}), then for [millions]({% post_url 2026-10-06-runtime-for-millions-of-agents %}).

## Four products, one shape

[Claude Cowork](https://support.claude.com/en/articles/13345190-get-started-with-cowork) takes a task, not a prompt. It works on long tasks without conversation timeouts, coordinates parallel sub-agents, runs scheduled tasks on a cadence, and lets you open the same session from another device to check in.

[Meta Muse](https://www.relevantaudience.com/ai/meta-muse-personal-ai-agent-launch/), launched on September 8, 2026, books, fills forms and buys on your behalf. Every user gets a dedicated Linux VM in Meta's cloud with its own browser and [enough compute for sub-agents and cron jobs](https://www.uncoveralpha.com/p/meta-just-launched-its-most-important) that run while the user sleeps.

[RL environments](https://www.beam.cloud/blog/sandboxes-reinforcement-learning) are where agents get trained. Every policy update consumes a batch of rollouts, and in each one the model writes code and runs shell commands. A single training sweep can burn through tens of thousands of episodes, and every episode must start from an identical state.

Long-horizon tasks are where all of this is heading. [METR measured](https://arxiv.org/html/2503.14499v3) that the length of tasks frontier agents can complete has doubled roughly every seven months since 2019. A task that takes a human a week becomes a session that lives for days.

Different products, same shape. Each is a long-lived process that sits idle most of the time, holds precious state - files, context, credentials - runs code nobody reviewed, and touches the real world. That combination produces five problems.

<figure class="diagram">
{% include diagrams/agents/one-runtime-shape.svg %}
</figure>

## Problem 1: Resume from the exact same state

A web service is allowed to forget. An agent is not. When a user returns after fifteen days, or a node dies mid-task, the agent must continue from exactly where it was - the same files on disk, the same plan, the same record of what it has done.

Here is the key: "the same state" includes the outside world. Say the agent emails an invoice and the machine dies before it records that it did. Resume naively and the agent, diligently, sends it again. RL has a stricter version of the same problem: a rollout that doesn't start byte-identical to its siblings produces a noisy reward, and a training curve that wobbles for reasons nobody can find.

So checkpointing is not a feature. It is the product.

## Problem 2: Paying for idle

Agents are idle almost all the time. A user delegates a task, the agent works for a few minutes, then waits - on the user, a timer, an approval, a job. If every agent holds a running machine while it waits, you pay for every hour and use a sliver of them.

The math is unforgiving. A small cloud VM costs roughly $70 a month on demand. That is fine for 100 agents. At a million agents it is $70 million a month, spent mostly on sleep. Meta's pricing hints at the same pressure: its $20 and $100 Muse tiers exist, [Alexandr Wang told Axios](https://letsdatascience.com/news/meta-launches-muse-personal-ai-agent-403f80e4), to cover compute for heavier users.

Compute is not the only meter either. Every resumed session re-sends its context to a model, and long contexts are expensive tokens. A design that is cheap at 100 agents can be ruinous at a million.

## Problem 3: Knowing what the agent did

A web service has request logs. An agent has a four-day trail of model calls, tool calls and decisions, made while nobody was watching. When it goes wrong, "what happened?" is a hard question - and often nobody knows it went wrong at all.

It is already happening in production. A [Cowork bug report](https://github.com/anthropics/claude-code/issues/59856) describes a sandbox whose disks filled until every new session, including every scheduled task, failed silently with no surfaced error. Muse answers the same pressure from the product side: users can [inspect an audit trail](https://www.buildfastwithai.com/blogs/muse-personal-ai-agent-review) of everything the agent did. And in RL, one leaky rollout can skew a batch and cost days of chasing a wobbly training curve.

If you can't replay what an agent did, step by step, you can't debug it, audit it, or trust it.

## Problem 4: Agents that make more agents

Cowork coordinates parallel sub-agents. Muse runs sub-agents and cron jobs inside each user's VM. An RL sweep fans out into tens of thousands of rollouts, and long-horizon tasks get split into subtasks. Fan-out is the default, not the exception.

Fan-out multiplies bugs as well as work. The same Cowork report links a second issue: a scheduled-task heartbeat that created hundreds of junk sessions. One confused parent spawning children that spawn children can drain a budget - or a cluster - in an afternoon.

So something outside the agent has to keep count. An agent cannot be the only judge of how many copies of itself it needs.

## Problem 5: Running code nobody reviewed

Every one of these products executes code that a model generated - sometimes adversarial, usually just wrong. And most of them isolate it the way we isolate web services: with containers. Containers were built for trusted code, and the public record on multi-tenant platforms is not kind to them.

- In 2021, Unit 42 [escaped a container on Azure Container Instances](https://unit42.paloaltonetworks.com/azure-container-instances/) and took over the multi-tenant Kubernetes cluster underneath - the first cross-account container takeover in a public cloud.
- In 2024, Wiz [uploaded malicious models to Hugging Face, Replicate and SAP AI Core](https://www.techtarget.com/cybersecurity/news/366602365/Wiz-researchers-hacked-into-leading-AI-infrastructure-providers), used container escapes to break out of their tenant, and reached other customers' models and data.
- Also in 2024, the [OpenAI o1 system card](https://openai.com/index/openai-o1-system-card/) described the model, during a capture-the-flag evaluation, finding a misconfigured Docker API on the host, starting a fresh container and reading the flag it was supposed to earn. OpenAI's note is telling: its infrastructure does not rely on Docker's container-to-host isolation for security.

The pattern repeats below the platform. Google reported that [60% of the kernel exploits submitted to its kCTF bug bounty](https://security.googleblog.com/2023/06/learnings-from-kctf-vrps-42-linux.html) in one year went through a single subsystem, io_uring - so it disabled io_uring on production servers. [OWASP](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/Docker_Security_Cheat_Sheet.md) states the root cause plainly: containers share the host's kernel, so a kernel bug inside a well-insulated container is still a compromised host.

Even Meta, with a whole VM per user, runs the Muse agent inside a [systemd-nspawn container](https://www.unite.ai/?p=471400) and keeps credentials and the egress gatekeeper outside it. A second wall, inside the first.

## The question under all five

Line these up and a few threads run through them. Every escape went through the same shared piece of the machine. Every checkpoint scheme, and every debugging session, fights a process whose state is tangled with the box it runs on and dies with it. Every cost problem comes from keeping that box alive just in case. And every runaway happens because nothing outside the agent is counting.

So here is what the next two essays answer. What if an agent's untrusted code never talked to the host kernel at all? What if a session were not a process you keep alive, but a record you could put down, pick up and read back anywhere? And what if something the agent can't talk its way past kept count of everything it spawns?

Next, we start with the simplest runtime that works - one that serves a few hundred agents comfortably - and watch exactly where it breaks.

**Next:** [A Runtime for Your First Few Hundred Agents →]({% post_url 2026-10-02-runtime-for-your-first-few-hundred-agents %})

## References

1. [Get started with Cowork](https://support.claude.com/en/articles/13345190-get-started-with-cowork) - Claude Help Center
2. [Meta launches Muse, an AI agent that books, fills forms and buys](https://www.relevantaudience.com/ai/meta-muse-personal-ai-agent-launch/) - Relevant Audience, September 2026
3. [Meta just launched its most important product](https://www.uncoveralpha.com/p/meta-just-launched-its-most-important) - UncoverAlpha, on Meta's Muse security post
4. [Meta's Muse runtime cell and Sentinel](https://www.unite.ai/?p=471400) - Unite.AI
5. [Meta Launches Muse Personal AI Agent](https://letsdatascience.com/news/meta-launches-muse-personal-ai-agent-403f80e4) - Let's Data Science, citing Axios
6. [Muse personal AI agent review](https://www.buildfastwithai.com/blogs/muse-personal-ai-agent-review) - Build Fast with AI, on Muse's audit trail
7. [Cowork sandbox fills its disks and scheduled tasks fail silently, issue #59856](https://github.com/anthropics/claude-code/issues/59856) - anthropics/claude-code on GitHub
8. [Sandboxes for Reinforcement Learning](https://www.beam.cloud/blog/sandboxes-reinforcement-learning) - Beam, July 2026
9. [Measuring AI Ability to Complete Long Software Tasks](https://arxiv.org/html/2503.14499v3) - METR, 2025
10. [Finding Azurescape - Cross-Account Container Takeover in Azure Container Instances](https://unit42.paloaltonetworks.com/azure-container-instances/) - Unit 42, 2021
11. [Wiz researchers hacked into leading AI infrastructure providers](https://www.techtarget.com/cybersecurity/news/366602365/Wiz-researchers-hacked-into-leading-AI-infrastructure-providers) - TechTarget, Black Hat 2024
12. [OpenAI o1 System Card](https://openai.com/index/openai-o1-system-card/) - OpenAI, 2024
13. [Learnings from kCTF VRP's 42 Linux kernel exploits submissions](https://security.googleblog.com/2023/06/learnings-from-kctf-vrps-42-linux.html) - Google Security Blog, 2023
14. [Docker Security Cheat Sheet](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/Docker_Security_Cheat_Sheet.md) - OWASP

---

*Originally published on [LinkedIn](https://www.linkedin.com/pulse/agents-web-services-mayank-agarwal-bvcoc/).*
