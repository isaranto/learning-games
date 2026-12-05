# Cache Miss

A browser game about Wikimedia infrastructure. You ride a Wikipedia request
from DNS to the database, then learn what keeps it all running. The game is
drawn as a metro network: eight lines, one per theme, and each line ends at a
real incident report from Wikitech.

## Play

Open `index.html` in a browser. You need no server, no build step and no
dependencies. Progress stays in `localStorage` (key prefix `cachemiss.`). The
game sends no data anywhere. The only external links are the Wikitech source
links in the explanations.

## Lines

| # | Line | Theme | Terminus (incident) |
|---|---|---|---|
| 1 | Edge Line | Traffic, load balancers, CDN | 2025-05-08 Papal announcement traffic surge |
| 2 | MediaWiki Line | MediaWiki on Kubernetes, deploys, jobs | 2022-12-09 API appserver worker starvation |
| 3 | Storage Line | MariaDB, External Storage, Swift, etcd | 2025-03-12 ExternalStorage overload |
| 4 | Kube Line | Clusters, Helm, Calico, Envoy | 2024-10-09 calico-codfw |
| 5 | Signal Line | Metrics, logs, traces, incident response | 2024-09-16 Logstash unavailability |
| 6 | Fleet Line | Puppet, cumin, Netbox, network | 2023-01-10 eqsin network outage |
| 7 | Event Line | Kafka, EventGate, data lake, search | 2025-06-30 eventgate-analytics stopped |
| 8 | Cloud Line | Toolforge, Cloud VPS, code review | 2025-07-11 WMCS Ceph issues |

Part I (lines 1–4) follows the request. Part II (lines 5–8) keeps it running.
A line opens when the line before it is cleared. On each line the stations
open in order, and the terminus opens when its stations are cleared.

## How it plays

- **Network map**: a schematic transit map with the Core (eqiad and codfw)
  in the middle and four straight lines on each side. Point at a station to
  see it on the departure board, with its status and two Wikitech pages;
  its line lights up. Click to ride. A train with the Wikipedia globe rides
  the tracks. Line cards under the map work as a list on small screens.
- **Platform briefing**: before each station, a short primer, the challenge
  types, and two or three Wikitech pages to read first.
- **Challenge types**:
  - `signal`: multiple choice
  - `route`: put the hops of a request in order; some stops are decoys
  - `host`: read a hostname such as `ms-be2071.codfw.wmnet`: choose its site
    and its role
  - `review`: a Gerrit-style patch; click the line that breaks production, or
    give Code-Review +2
  - `myth`: rapid "runbook or myth" statements with a timer
  - `timeline` (termini only): order the events of the incident
  - `actions` (termini only): choose the follow-ups from the report
- **Scoring**: each challenge serves 1,000 × difficulty requests, times the
  share you got right. Three perfect answers in a row give an express bonus
  (×1.5). A station's hit ratio is the share of right answers; 50% clears
  it, 70% and 90% give more lights. Your total is the sum of best runs, so
  replays cannot farm requests.
- **Learning**: every explanation links its key terms to Wikitech (a glossary
  of about 60 terms; hover for a definition) and to its source page. After a
  station, "What you learned" lists every challenge with its key point and
  source, then pages to keep reading.
- **Field guide**: every Wikitech page the game uses, line by line, with a
  glossary. Pages you open get a tick, and a counter shows how many you have
  read.
- **Rack**: each cleared station racks its server in your cabinet; each
  incident puts its report on the shelf.
- **Bastion**: tmux-style sessions on simulated production hosts, with a
  shell, the task, and `#wikimedia-operations`. Use real tools (`confctl`,
  `dbctl`, `helmfile`, `kubectl`, `kcat`, `scap`, `toolforge jobs`), and log
  your changes with `!log`. Risky commands cost error budget. A session opens
  when the stations of its line are cleared.
- **Keyboard**: `1`–`4` or `A`–`D` answer, `←`/`→` in myth rounds, `Enter`
  continue.

## Project layout

```
index.html               page shell; loads the lines and sessions, then the engine
css/style.css            all styles (Codex tokens come from ../../shared/codex-tokens.css)
js/engine.js             state, scoring, map, challenge renderers, rack, bastion shell
js/fx.js                 Web Audio sounds (chime, split-flap, train, rack)
js/lines/N-name.js       one metro line per file
js/bastion/N-name.js     one bastion session per file
js/guide.js              further reading per line, station and session, and the glossary
tools/validate-content.js  checks the content (schema, answers, hostnames, sources)
tools/smoke-test.js        plays every station and solves every session with a stub DOM
```

## Content rules

- Write new text. Do not copy Wikitech text. Link every challenge to its
  Wikitech source page.
- Use pages edited in 2022 or later, and incidents from 2022 or later.
- Use real incident reports only for termini, one per line.
- Do not name people. Incident reports list responders; the game leaves them
  out.
- Hostnames in `host` challenges must match their site: 1xxx eqiad, 2xxx
  codfw, 3xxx esams, 4xxx ulsfo, 5xxx eqsin, 6xxx drmrs, 7xxx magru. The
  validator checks this.

## Content schema

A line:

```js
{ id, name, short, theme, color: "#rrggbb", logo, terminus, intro: [{ who, text }],
  stations: [ /* up to 3 stations, then 1 terminus */ ] }
```

A station has `id`, `name`, `host`, `hostRole`, optional `intro` and `outro`
announcements, and `challenges`. A terminus has `boss: true` and an
`incident` with `title`, `date`, `duration`, `impact`, `detected`, `brief`
and `url`. Every challenge has `type`, `difficulty` (1–5), `explain` and
`source: { title, url }`, plus the fields of its type (see
`tools/validate-content.js`).

A bastion session has `id`, `line`, `title`, `teaser`, `difficulty`, `host`,
`cwd`, `brief`, `objectives`, `files`, `commands` (regex `match`, optional
`when` and `set` flags, `output`, `complete`, `cost`, `note`, `chatter`),
`fileRules` (run when you save a file in the editor), `logRules` (run on
`!log`), `onRead` (complete an objective when a file is read), `hints`,
`solution`, `explain` and `source`. A command whose `match` contains `\|`
scripts a whole pipeline; other pipes go through `grep`, `head`, `tail` or
`wc -l`.

A field guide entry (`js/guide.js`) is `{ title, url, why }`: a Wikitech
page and one line of new text on why to read it. Every line, station and
bastion session needs at least one. A glossary entry is `{ term, match,
def, page }`; `match` lists the words that link to it, and no word may
belong to two entries.

## Checks

```sh
node tools/validate-content.js
node tools/smoke-test.js
```

`../../tools/check-all.sh` runs both, with the checks of the other games.

With a local Wikitech dump, `python3 -I tools/wikitech/check-links.py
games/cache-miss` (from the repository root) checks that every linked page
exists and was edited in 2022 or later. The dump and its database stay in
`data/`, which is never committed.
