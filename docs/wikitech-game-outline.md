# Wikitech game: content outline

Status: implemented as **Cache Miss** (`games/cache-miss/`), a metro-map game
with a new engine. Each theme is a line with three stations and an incident
terminus.

The second game in this repository teaches how Wikimedia production works.
Its content comes from a local Wikitech dump (`data/`, not in git).

## Decisions so far

- Cover all eight themes below, one chapter per theme.
- Use real incident reports **only as boss levels**, one per chapter.
- Use only pages that were edited in **2022 or later**. Older pages are
  allowed only for questions that are clearly about history.
- Write new question text. Do not copy wiki text. Link every question to its
  Wikitech source page.
- Do not name people. Incident reports list coordinators and responders; the
  game leaves them out.
- Never commit `data/` or files that the extraction produces.

## Source data

| Source | Contents |
|---|---|
| `data/labswiki-latest-pages-meta-current.xml` | Wikitech XML dump (168 MB) |
| `data/wikitech.sqlite` | Table `pages(title, ns, redirect, timestamp, text)` and an FTS5 index (346 MB) |

About 9,100 articles in the main namespace (without redirects). About 3,400
were edited in 2022 or later. 600 pages are incident reports (2011–2026).
Out of scope: Server Admin Log, News, user pages, and the per-project Cloud
VPS pages.

## Part I: Follow the Request

A reader's page view, from the edge to storage.

### 1. Traffic and edge

Subtopics: DNS and Wikimedia DNS, Anycast, Global traffic routing, LVS,
PyBal, Liberica, CDN, Apache Traffic Server, Varnish, acme-chief, HTTP
timeouts, Requestctl, Switch Datacenter.

Boss: `Incidents/2025-05-08 Papal announcement traffic surge`. Readership
reached about 800k requests per second, more than 6 times normal. Some
European users saw errors or slow pages for about 10 minutes.

### 2. MediaWiki in production

Subtopics: MediaWiki at WMF, MediaWiki On Kubernetes, How to deploy code,
Backport windows, Scap, MediaWiki JobQueue, Changeprop, Memcached for
MediaWiki, Mw-mcrouter, Maintenance scripts, Add a wiki, WikimediaDebug,
Shellbox, Parsoid.

Boss: `Incidents/2022-12-09 api appserver worker starvation`. More MediaWiki
logging congested eventgate-analytics and starved the API appservers of idle
workers.

### 3. Databases and storage

Subtopics: MariaDB, Dbctl, Schema changes, Orchestrator, External storage,
Media storage and Swift, Cassandra, Redis, Etcd, Conftool, Bacula.

Boss: `Incidents/2025-03-12 ExternalStorage Database Cluster Overload`. High
latency and database errors on internal MediaWiki deployments during the
PHP 8.1 rollout.

### 4. Kubernetes and services

Subtopics: Kubernetes (wikikube), Helm and deployment-charts, Calico, Envoy,
API Gateway, Docker-registry, PipelineLib and Blubber, Streamlined Service
Delivery.

Boss: `Incidents/2024-10-09 calico-codfw`. `mwscript-k8s` deployed a whole
Helm release for each script run. This silent, growing regression overloaded
MediaWiki at the primary data center.

## Part II: Keeping it running

### 5. Observability and incident response

Subtopics: Prometheus, Thanos, Grafana, Alertmanager, Logstash, OpenSearch
Dashboards, Distributed tracing, SLO pages, Splunk On-Call, Incident
response, Incident review ritual.

Boss: `Incidents/2024-09-16 logstash unavailability`. A deploy script wrapped
a check in a `sudo` that sudoers did not allow. The script then installed a
plugin over the old version, and the UI returned 502.

### 6. Fleet and network operations

Subtopics: Puppet, Cumin, Server Lifecycle, Netbox, Ganeti, Debian packaging,
Operating system upgrade policy, Network cheat sheet, EVPN, RPKI, Firewall,
Keyholder, Yubikey-SSH.

Boss: `Incidents/2023-01-10 eqsin network outage`. One transport link had a
fiber cut and the other went down for planned maintenance. Users in Asia
were affected for 11 to 41 minutes.

### 7. Data Platform and events

Subtopics: Data Platform, Event Platform, EventGate, Kafka, Airflow,
Analytics, Dumps, MediaWiki Event Enrichment, Search Platform, Wikidata Query
Service, QLever.

Boss: `Incidents/2025-06-30 eventgate-analytics has stopped producing events`.
A MediaWiki config change disabled logging through EventBus.

### 8. Cloud Services and developer tools

Subtopics: Toolforge, Cloud VPS, PAWS, Developer account, Gerrit, GitLab,
Phabricator, Release Engineering, Jenkins.

Boss: `Incidents/2025-07-11 WMCS Ceph issues causing Toolforge and Cloud VPS
failures`. Ceph hosts that were upgraded to Bookworm caused intermittent
failures. The team downgraded them to Bullseye.

### Optional bonus boss

`Incidents/2026-02-23 ml-serve`. An upgrade of the ML Kubernetes clusters to
1.31 also moved Istio from 1.15 to 1.24, which validates the `host` attribute
more strictly. A subset of ML services was unreachable for about 24 hours.
It fits chapter 4 or an ML team bonus level.

## Size

About 4 levels with 5 or 6 challenges each per chapter, plus one boss:
about 180 to 200 challenges in total.

## Open questions

- Game name and format: reuse the Loss Landscape engine, or build a new
  engine for the "follow the request" story.
- Whether to swap any boss incident or move a subtopic.
