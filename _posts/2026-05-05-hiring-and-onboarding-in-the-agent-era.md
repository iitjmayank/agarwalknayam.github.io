---
title: "Hiring and Onboarding Engineers When Agents Write the Code"
subtitle: "The funnel screens hard for what agents are best at, and the old onboarding ramp is the work agents now finish in 20 minutes."
description: "The funnel screens hard for what agents are best at, and the old onboarding ramp is the work agents now finish in 20 minutes."
date: 2026-05-05
image: /assets/img/posts/hiring-and-onboarding-in-the-agent-era.png
tags: [ai-agents, engineering-leadership, hiring]
---

> **Part 3 of 3 on working with AI coding agents.** Previously: [Where AI Coding Agents Break]({% post_url 2026-04-27-where-ai-coding-agents-break %}) and [Claude Code vs Codex Is the Wrong Question]({% post_url 2026-05-04-claude-code-vs-codex-is-the-wrong-question %}).

Reverse a linked list on a whiteboard tests one kind of thinking. It's a fine test - it's just no longer enough.

The skill it screens for - break a problem down, map it to a data structure, reason through edge cases - still matters. It's necessary. It's not sufficient.

What it doesn't test is the work that now fills most of an engineer's day in 2026: reading an agent's proposed plan and spotting what's missing. Telling a stuck agent from a working one. Saying "no, just this part" when the agent wants to refactor four extra files. Knowing what breaks elsewhere when you change one function.

After six months of running real work through Claude Code and Codex, I think our funnels are screening hard for the skills agents are best at, and barely screening for the skills that actually move work forward.

## What matters now

Ranked by how often it shows up in the day:

1. **Taste in plans.** Can you read an agent's proposed plan and ask the right questions about it? Can you spot the assumption it's making, the consumer it didn't check, the edge case it glossed over? This is more valuable than being able to write the code yourself - because the agent already wrote the code.
2. **Failure-mode intuition.** Can you tell when an agent is stuck vs. working? Can you read a tool trace the way a senior engineer reads a stack trace? The best engineers on the team spot a [retry storm]({% post_url 2026-04-27-where-ai-coding-agents-break %}#retry-storm) in 15 seconds. The ones who can't, lose hours.
3. **Scope discipline.** The ability to say "no, just this part" - to the agent, to yourself, to the PM. Agents generate temptation at infinite scale. If you can't draw a line, the agent will draw one for you, and you won't like where.
4. **Systems thinking.** Agents are great at local changes and blind to global consequences. That gap is the job now. "I edited this function, what else breaks?" is a question agents still can't answer. Your engineers have to.

## Two changes to the hiring loop

Alongside the algorithmic round, not instead of it:

- **Add a "review this agent PR" round.** Candidates get a real agent-generated PR with three embedded silent failures - an unchecked consumer, a missing test, a wrong schema assumption. 45 minutes. Score: how many do they catch, and how do they explain the risk?
- **Add a "write a CLAUDE.md" exercise for senior hires.** It tells you more about engineering judgment than most system-design questions. What rules they write, what they don't, what they think agents will get wrong - that's the signal.

This is not "AI replaces engineers." It's that the shape of senior engineering shifted toward review, judgment and system design.

## Onboarding is where teams actually break

Hiring gets all the airtime. Onboarding is the harder problem.

The small tickets you used to assign new hires are the same tickets the agent finishes in 20 minutes. Which means your new engineer never builds the judgment muscle. Sixty days in, you have someone who's "shipping" but can't tell when an agent is wrong.

Addy Osmani at Google calls it "comprehension debt" - AI users score 17% lower on code comprehension.

Three changes you can run with no budget:

1. **First week: review, don't write.** Sit your new hire down with the last 20 PRs - yours and the agent's. Have them write a paragraph on each: what would I have done differently, and why. Half a day of your time. It tells you more about how they think than two weeks of small tickets ever did.
2. **Pair on plans, not on code.** Old pair-programming was two engineers, one keyboard. New pair-programming is you and your new hire reviewing an agent's plan together. What's missing? What's out of scope? What breaks elsewhere? The judgment muscle is built in the plan phase now, not the typing phase. It costs you 30 minutes a day for the first two weeks, and pays back forever.
3. **Show them every failure.** Walk them through the worst agent moments of the last month - the retry storms, the scope-creep PRs, the schema mismatches. For onboarding, they're the most valuable training material you have. A hire who's seen ten real agent failures in week one is way ahead of one who learns by tripping over them in week five.

Nobody has published a real onboarding program for the agent era - not Stripe, Shopify, Anthropic or OpenAI. So as an engineering leader or founder, you're not behind the curve. You're on it.

The teams that crack this in the next six months will quietly out-execute the ones that don't - same headcount, faster judgment.

If you're running engineering and you've tried something here that worked - or didn't - I'd love to hear it. I'm collecting playbooks for a follow-up.

---

*Originally published as two LinkedIn posts on May 5 and May 6, 2026.*
