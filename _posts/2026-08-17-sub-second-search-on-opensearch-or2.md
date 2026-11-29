---
title: "Sub-Second Search on OpenSearch OR2: Notes on the AWS Write-Up"
subtitle: "Why an instance family built for logs ended up serving product search at Zepto - and the one idea that made it possible."
description: "Why an instance family built for logs ended up serving product search at Zepto - and the one idea that made it possible."
date: 2026-08-17
image: /assets/img/posts/sub-second-search-on-opensearch-or2.png
tags: [search, opensearch, aws]
---

> **Published on the AWS Big Data Blog:** [How Zepto powers sub-second search using OpenSearch Service OR2 instances](https://aws.amazon.com/blogs/big-data/how-zepto-powers-sub-second-search-using-opensearch-service-or2-instances/), co-written with the Zepto search team and AWS. This is the short version, plus the part I think generalizes.

Every order on Zepto starts with a search, and every search is answered in the context of the dark stores that serve your address - their stock, their prices, their offers. That means the index is never still. Catalog, inventory, pricing and offer events stream through Kafka into OpenSearch all day, while the same cluster serves every customer query.

## The short version

- **The problem.** Each new search experience added another stream of indexing signals, and traffic kept growing. Festive peaks needed about 1.4x the data nodes, and every scale-up meant babysitting shard relocation. The goal we set was blunt: more throughput, *without* more nodes.
- **What didn't work.** Resharding. Every configuration we load-tested made search latency worse, and each attempt meant recreating the index.
- **What did.** Moving data nodes from memory-optimized r7g to OpenSearch Optimized (OR2) instances, which use segment replication: a document is indexed once on the primary, and replicas copy the finished segments instead of re-indexing it. Replicas spend their CPU on queries instead.
- **The results.** About 2x indexing throughput (peak indexing lag fell from ~12M to ~6M docs), the same workload on two-thirds of the data nodes, and roughly 30% lower cost. Rolled out in traffic buckets over about two months with zero downtime.
- **The honest footnote.** The big search-latency win - p90 from 187 ms to 89 ms - came mostly from a document change, not the instances: a flat `active_hubs` array so queries stop walking nested hub documents to check availability.

## The idea that made it possible

OR2 has a catch for search: new documents can take up to 10 seconds to become searchable, versus about one second before. For a product search that has to know what is in stock *right now*, that sounds disqualifying.

It wasn't, because our search never trusted the index for stock in the first place. Retrieval is about relevance; stock status is close to a tiebreaker. We retrieve hundreds of candidates and then validate them against the live inventory service just before responding. Freshness is solved one layer up, so the index is allowed to be a few seconds stale.

That is the part I think generalizes well beyond OpenSearch:

> **Decide which layer owns correctness. Once it isn't the index, the index can be optimized for throughput and cost.**

If your search, feed or recommendation system already re-checks availability or price after retrieval, you are probably paying for index freshness you don't use.

## What bit us

Segment merges. After we moved real traffic to OR2, p99 latency spiked whenever large merges ran - the 256 GB gp3 volumes didn't have the IOPS headroom for merging and searching at once. Two changes fixed most of it: bigger volumes (1 TB, since gp3 baseline IOPS scale with size) and a merge policy tuned toward smaller, more frequent merges (`max_merged_segment` 5 GB → 2 GB, `segments_per_tier` 10 → 5). If you try OR2 for a latency-sensitive workload, size disks for IOPS, not just for capacity.

## Read the full post

The AWS write-up has the architecture diagram, the load-test setup, the latency graphs and the full rollout plan: [How Zepto powers sub-second search using OpenSearch Service OR2 instances](https://aws.amazon.com/blogs/big-data/how-zepto-powers-sub-second-search-using-opensearch-service-or2-instances/).
