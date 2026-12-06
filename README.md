<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/cover-cli-dark.png">
  <img alt="@antevo/cli, Antevo from the terminal: npx @antevo/cli tremor reads the week of 20 November 2026 as Elevated, 2.42 times a normal Friday; tools --server strategy lists the two Strategy Radar tools; tools --server mandates asks for antevo login first." src="assets/cover-cli-light.png" width="100%">
</picture>

# @antevo/cli: Antevo from the terminal

**Antevo Terminal, and the same MCP connections your assistant uses, scriptable.** `npx @antevo/cli terminal` opens one full screen of panels you type into: Antevo's daily read and the public registers for anyone, your own money when you sign in, your own market data on your own machine. Beside it, The 07:00 Brief, Tremor Watch, Strategy Radar, Executive, Trademark, Wealth, Mandates and Research — reached from a shell, piped through `jq`, run over SSH or in a container. No account for The 07:00 Brief, Tremor Watch, Strategy Radar, Executive or trademark screening; `antevo login` for Wealth, Mandates and Research.

[![npm](https://img.shields.io/npm/v/@antevo/cli?label=npm&color=252c28&labelColor=9b7936)](https://www.npmjs.com/package/@antevo/cli)
[![node](https://img.shields.io/node/v/@antevo/cli?color=252c28&labelColor=9b7936)](https://www.npmjs.com/package/@antevo/cli)
[![MCP Registry](https://img.shields.io/badge/MCP%20Registry-ch.antevo-252c28?labelColor=9b7936)](https://registry.modelcontextprotocol.io/v0/servers?search=ch.antevo)
[![Servers](https://img.shields.io/badge/servers-8-252c28?labelColor=9b7936)](#servers)

```bash
npx @antevo/cli terminal       # Antevo Terminal: type a code, get a panel, no account to start
npx @antevo/cli morning        # The 07:00 Brief — no account, no signup
npx @antevo/cli tremor         # this week's Tremor index
npx @antevo/cli board          # today's business board for companies
npx @antevo/cli brief          # the Executive Brief
npx @antevo/cli tools          # what's available, live from the server
```

The same terminal runs on the web at [wealth.antevo.ch/terminal](https://wealth.antevo.ch/terminal); signed in, your panels are the same in both. The product page: [antevo.ch/terminal](https://antevo.ch/terminal/).

### Why a client, not a wrapper

This speaks MCP to the published connections rather than wrapping a REST API. Two consequences, and they are the reason it is shaped this way:

- **It cannot fall behind.** `tools` and `call` are complete the day a tool appears server-side. A CLI with hardcoded commands would lag every release.
- **There is no second authorisation model.** Scopes are enforced server-side; this inherits them.

## Table of Contents

- [Install](#install)
- [Commands](#commands)
- [The terminal](#the-terminal)
- [Your own market data](#your-own-market-data)
- [Servers](#servers)
- [What you can ask it](#what-you-can-ask-it)
- [Accounts and signing in](#accounts-and-signing-in)
- [Where credentials live](#where-credentials-live)
- [Read-only by default](#read-only-by-default)
- [Ecosystem](#ecosystem)

## Install

```bash
npx @antevo/cli <command>        # nothing to install
npm install -g @antevo/cli       # or keep `antevo` on your PATH
```

Requires Node 20 or later.

## Commands

| Command | What it does |
|:--|:--|
| `antevo morning` | The 07:00 Brief — no account needed; `--arg date=YYYY-MM-DD` for an earlier one |
| `antevo tremor` | This week's Tremor index: how many market relationships stopped behaving — no account needed |
| `antevo board` | Today's business board of risks and opportunities for companies — no account needed; `--arg as_of=YYYY-MM-DD` for an earlier morning |
| `antevo brief` | The Executive Brief — no account needed |
| `antevo ask <desk> <question>` | A written answer from an Antevo research desk, every fact dated — after `antevo login`; desks include `economy`, `geopolitics`, `shipping`, `rates`, `equities`, `results` and `swiss` (`antevo tools --server research` lists them all). An answer can take a minute or two and uses your Antevo credits |
| `antevo tools [--server NAME]` | Every tool on a server, live |
| `antevo call <tool> --arg k=v` | Call any tool; JSON in, JSON out |
| `antevo login` | Approve this machine with a device code |
| `antevo whoami` | What this machine can reach |
| `antevo logout` | Forget the stored credentials |

`--server 0700|tremor|strategy|executive|trademark|wealth|mandates|research` (default `executive`) · `--json` for the raw payload.

`--arg` values are parsed as JSON when they parse, else kept as strings — so `--arg days=90` sends a number and `--arg mark=NOVARA` sends a string.

## The terminal

```bash
antevo terminal --demo
```

One screen: charts, technical reads and peers from your own market data, beside Antevo's reads. `--demo` opens it on made-up instruments so you can look before adding a key; without it, and with no source of your own, it opens on Antevo's open panels, which need no account.

Type a code and press Enter to open a panel. Type an instrument on its own (`AAPL`) to point the chart, the technical read and the peers at it.

| Code | Panel | From |
|---|---|---|
| `CHART AAPL 6M` | price with its 50- and 200-day averages and volume (1M to 3Y); add `CANDLE` for candles | your source |
| `TECH AAPL SPY` | trend, regime, RSI, MACD, volatility, against a benchmark | your source, worked out here |
| `PX AAPL MSFT` | latest prices with a 90-day line each | your source |
| `PEER AAPL` | margins, growth and multiples against peers | your source |
| `COMP AAPL MSFT NVDA 1Y` | two to five instruments on one scale, from 100 at the start | your source, worked out here |
| `DD AAPL 3Y` | how far below its high, and the deepest falls with their dates | your source, worked out here |
| `CORR AAPL MSFT GLD TLT` | how a list moves together: a year against the last 60 sessions | your source, worked out here |
| `SEAS AAPL` | what each calendar month has done on average, and how often it rose | your source, worked out here |
| `SCAN AAPL MSFT NVDA` | trend, distance from the averages, RSI and what each did lately | your source, worked out here |
| `MONEY` | what each risk on today's list would cost you, in your currency, and which events and breaking links touch what you own | your book on Antevo, `antevo login` |
| `TODAY` `LOAN` `BAD` `WATCH` | what needs you today, each loan against its limit today and under the what-ifs, the worst what-if for each portfolio, your watchlist in percent | your book on Antevo, `antevo login` |
| `SUCC` `REHR` | whether the family could find and reach everything, and the first thirty days rehearsed step by step: ready, blocked, not confirmed, not recorded. People by role, never by name | your book on Antevo; the household's owner, admins, members and spouse only |
| `DOCS` `FAM` `GOAL` `PROP` | the vault by domain (names and status, never the contents), the family and structures, each goal against where it stands, each property with what it brings in and costs | your book on Antevo, `antevo login` |
| `ALERT` `PLAN` `RATE 50` | unread alerts, every limit a portfolio has crossed drawn against the limit, and what a rate move you name adds to a variable loan's yearly interest | your book on Antevo, `antevo login` |
| `DUE` `BANK` `INC` | the dates ahead that touch what you hold, which bank holds what, and income over the past year with the next payment | your book on Antevo, `antevo login` |
| `GEO CH` `NEW` `COLL` `AUCT` `IDX wine` | the world map as layers for a country, a region or everywhere; Antevo's latest notes, videos and podcasts; collectibles against wealth, recent results, and an index as a move in percent | Antevo, `antevo login` |
| `SECT energy` | the latest sector note from The 07:00 Brief | Antevo, no account |
| `MARK name` `HOLD holder` `OPP CH` | what the trademark registers hold near a name, how a holder files with the evidence, and how long there is to oppose at an office. What is on file, never clearance | Antevo Trademark, no account |
| `CO name` `CANT ZG` | a Swiss company's register entry with its latest gazette notices, and a canton's week on the register as counts | Antevo Companies, free lookup, no account |
| `FIND name` `FILE id OPEN` | candidates for a company, free; and its full file, which is charged. `FILE id` shows the cost and asks nothing until you add `OPEN` | Antevo Companies, `antevo login` |
| `PAY` | what changed on your payees and when each was last checked | Antevo Guard, `antevo login` |
| `TM` `CLASS 9` `BOOK holder` `FILER` | your watched marks, how busy a class is, a holder's whole book, the filers you follow. These need the Antevo Trademark sign-in, which the terminal does not have yet: they say so | Antevo Trademark account |
| `NOTE words` | your own note, as you wrote it | this machine only |
| `NET` `TOP` `CTRY` `DRIFT` | net worth, largest holdings, countries and sectors, each portfolio against its plan | your book on Antevo, `antevo login` |
| `BRF` `EXEC` `PULSE` | The 07:00 Brief, the Executive Brief, the morning's markets | Antevo, no account |
| `RISK` `CAL` `COVER` | the risk radar, what is coming up, the longer notes by area | Antevo, no account |
| `TREM` `LINKS` | the Tremor index, and the market pairs furthest from their usual | Antevo, no account |
| `STRAT` | the business board for companies | Antevo, no account |
| `DESK rates …` | a question to a research desk | Antevo, `antevo login` |

`SRC ADD fmp` adds a provider without leaving the terminal: the key is typed hidden and saved in your keychain. `SRC ADD files <folder>` reads a folder of CSV files. `SRC` shows where each kind of data comes from.

The costs in `MONEY`, `LOAN` and `BAD` are Antevo's what-ifs run on your holdings. They are not forecasts, and each panel says so. Signed in with no source of your own, `CHART` and `TECH` use Antevo's history and show moves in percent only: a price level is shown only from your own source.

`MONEY` matches on your machine, by words: a holding's name, the sectors and countries behind the book, and bonds. A match is a pointer to what to read, not a measure of impact, and shares under 1% of the book are left out. With more than one household on the account, `HH` lists them and `HH 2` picks one. `--demo` shows these panels on a made-up book.

The list panels (`COMP`, `CORR`, `SCAN`) use your watchlist when you type no instruments.

Tab moves the focus, Enter on an empty line fills the screen with the panel in focus, the arrows scroll it, `X` closes it, `MOVE 3 1` puts panel 3 first (also `MOVE 3 UP`, `DOWN`, `FIRST`, `LAST`; with one word it moves the panel in focus), `+CHART MSFT` opens a second one, `SAVE` keeps the desk for next time, `AMBER`, `NIGHT` and `PAPER` change the colours, `Q` leaves. `antevo terminal --once` draws one frame and exits, for a pipe or a screenshot.

The rules are the ones below: a price level or a figure is shown only from your own source, labelled with it, and it is never sent to Antevo; nothing on the screen says buy or sell.

## Your own market data

Bring your own market data and the CLI uses it in place of Antevo's: a key for a data provider, a folder of your own files, or any MCP server. It covers three kinds of data, called slots: `prices`, `history` and `fundamentals`. Each slot is filled by your source when you have set one, and by Antevo otherwise.

```bash
antevo sources add fmp                 # asks for your key, hidden; saved in your keychain
antevo sources                         # where each slot comes from
antevo sources test                    # one call per slot, to check the key and the plan
antevo px AAPL MSFT NESN.SW            # latest prices
antevo tech NESN.SW --benchmark SMI    # technical read, worked out on this machine
antevo peers AAPL                      # ratios against peers
antevo history AAPL --days 90
```

| Source | `antevo sources add …` | Fills |
|:--|:--|:--|
| Financial Modeling Prep | `fmp` | prices, history, fundamentals |
| Alpha Vantage | `alphavantage` | prices, history, fundamentals |
| EODHD | `eodhd` | prices, history, fundamentals |
| Twelve Data | `twelvedata` | prices, history |
| Tiingo | `tiingo` | prices, history |
| Polygon | `polygon` | prices (the previous close), history |
| Finnhub | `finnhub` | prices, fundamentals |
| Your files | `files --dir <folder>` | `<SYMBOL>.csv` per instrument (date and close columns, with open, high, low and volume if you have them); `fundamentals.json` if you have it |
| Any MCP server | `mcp --url <address> --history <tool> --prices <tool> --fundamentals <tool>` | the slots you name a tool for |

A slot a provider keeps behind a paid add-on is not claimed by its adapter: the slot stays with Antevo, or with whichever source you choose using `antevo sources use <slot> <source>`.

- **Your data stays on this machine.** The CLI calls your provider directly. Nothing from your source, and not your key, is sent to Antevo. Because the data and its licence are yours, `px`, `peers` and `tech` show price levels and ratios. Antevo's own data never shows price levels.
- **Every figure says where it came from**, for example `Source: Financial Modeling Prep (your key) · 2026-12-05 14:02 UTC`.
- **Keys** are read from the environment first (`ANTEVO_FMP_KEY`, or the provider's usual name such as `FMP_API_KEY`). Otherwise they are kept in the OS keychain: macOS `security`, or Linux `secret-tool`. Where neither exists, they go in `~/.antevo/keys.json` at 0600, and the CLI says so. Settings live in `~/.antevo/sources.json`, which never holds a key.
- **Cache:** answers are kept in `~/.antevo/cache` for a minute (prices), twelve hours (history) or a week (fundamentals), so a free plan's call limit lasts the day.
- **`tech` describes; it never advises.** It reports trend, regime, averages, RSI, MACD, volatility and moves against a benchmark. It has no backtest and gives no buy or sell call. With no history source of your own, it gives Antevo's technical read in words (after `antevo login`).

## Servers

| `--server` | What it reaches | Account |
|:--|:--|:--|
| `0700` | The 07:00 Brief: the morning read, the risk radar, sector notes, recent editions | None |
| `tremor` | Tremor Watch: the weekly Tremor index since 1997, its families, new breaks and any week's pairs | None |
| `strategy` | Strategy Radar: the daily business board for companies and the set-up for matching it to a company in your assistant; no tool takes company details | None |
| `executive` | The daily brief, risk radar, forward calendar, dated archive, desk reads, world map, macro history | None |
| `trademark` | Screening, holder reads, opposition windows | None for screening (see below) |
| `wealth` | Your household | `antevo login` |
| `mandates` | Your firm's client book | A Mandates firm account, then `antevo login` |
| `research` | Antevo's research desks: one tool, `ask_desk(question, desk)`; editorial research, never buy or sell advice | Any Antevo account, then `antevo login` |

## What you can ask it

Every line in this section runs with **no account**. Copy any of them.

**The day**

```bash
npx @antevo/cli morning                                 # today's 07:00 Brief
npx @antevo/cli call list_recent_briefs --server 0700 --arg days=7
npx @antevo/cli tremor                                  # this week's Tremor index
npx @antevo/cli call get_tremor_history --server tremor --arg weeks=78 --arg until=2009-06-30
npx @antevo/cli call get_tremor_pairs --server tremor --arg market=Gold --arg breaking_only=false
npx @antevo/cli board                                   # today's business board for companies
npx @antevo/cli board --arg as_of=2026-11-20 --json     # an earlier morning, as JSON
npx @antevo/cli brief                                   # today's Executive Brief
npx @antevo/cli call get_risk_radar                     # what could go wrong, graded
npx @antevo/cli call get_catalysts --arg days_ahead=14  # the forward calendar
npx @antevo/cli call get_executive_note --arg as_of=2026-08-09
```

**The desk's own view, one sector at a time** — fourteen areas, each dated

```bash
npx @antevo/cli call list_coverage
npx @antevo/cli call get_coverage --arg area=real-assets-shipping
npx @antevo/cli call get_coverage --arg area=art-core
npx @antevo/cli call get_coverage --arg area=wealth-succession-planning                                  --arg scope=institutional
```

Areas run from `real-assets-shipping`, `real-assets-aviation` and
`real-assets-yachts` through `markets-commodities`, `geopolitics-core`,
`themes-ai-technology`, `themes-energy-transition`, `themes-demographics`,
`wealth-generational-wealth` and `art-core`. `list_coverage` is authoritative —
it carries each area's own latest date, because the desk does not write every
area every day.

**Where it is happening** — eight layers

```bash
npx @antevo/cli call get_world_events --arg layers=waterways
npx @antevo/cli call get_world_events --arg layers=armed_conflicts,sanctions
npx @antevo/cli call get_world_events --arg layers=disasters,displacement                                      --arg days_back=30
```

Layers: `waterways` · `armed_conflicts` · `hotspots` · `regulatory` · `cyber` ·
`sanctions`, the six served by default, and `disasters` · `displacement`, which
come only when you ask for them.

**Ask for the layers you want.** The six default layers together run large, with
two truncated; narrow to one or two and the row budget the rest were spending is
yours. This is the argument that most changes what you get back.

**The long run** — around 180 countries, some series to 1920

```bash
npx @antevo/cli call search_macro_indicators --arg query=CPI --arg country=Switzerland
npx @antevo/cli call get_macro_series --arg ticker="CHE CPI" --arg since=2020-01-01
npx @antevo/cli call search_macro_indicators --arg query="house prices" --arg limit=25
npx @antevo/cli call search_macro_indicators --arg query="policy rate" --arg country=JPN
```

`country` takes a name (`Switzerland`) or an ISO-3 code (`CHE`). Search first —
there are around 80,000 series and the naming is not uniform, so guessing a
ticker does not work.

Two things worth knowing before you quote a number: these are **quarterly
published levels that lag** (the newest observation is a quarter end, never
today, and `covers.to` differs between series), and index levels are only
comparable *within* one series — compare changes, not levels.

**Trademark**

```bash
npx @antevo/cli call screen_mark --server trademark --arg mark=NOVARA
npx @antevo/cli call opposition_window --server trademark --arg office=EM
npx @antevo/cli call holder_read --server trademark --arg name="Nestle SA"
```

**Piping**

`--json` gives you the raw payload, so the whole surface composes:

```bash
npx @antevo/cli call list_coverage --json | jq -r '.areas[].area'
npx @antevo/cli call get_coverage --arg area=real-assets-shipping --json | jq -r .note
```

**After `antevo login`**

```bash
npx @antevo/cli tools --server wealth
npx @antevo/cli ask rates "What does the desk make of the next SNB decision?"
npx @antevo/cli tools --server mandates
npx @antevo/cli call get_client_reviews_due --server mandates
```

`antevo login` asks for read access, so from this CLI the Mandates tools that change a record refuse rather than write.

`antevo login` signs in to `api.antevo.ch`, for Wealth, Mandates and Research. Trademark lists sixteen tools: the five screening tools answer with no account, and the other eleven (your watchlist, deadlines, followed filers, investigations) authorise on `trademark.antevo.ch`, which `antevo login` does not reach. The token from `antevo login` is sent only to `api.antevo.ch`, never to Trademark or any other host; calling one of those eleven from here says that Trademark sign-in is not supported by the CLI yet.

## Accounts and signing in

`antevo login` uses RFC 8628 device authorization: it prints a URL and a code,
you approve in a browser, it polls. No localhost redirect, so it works over SSH
and inside a container.

## Where credentials live

`~/.antevo/credentials.json`, mode 0600.

**Not the OS keychain, and that is a known limitation rather than an oversight.**
Keychain bindings are native modules, and a native dependency turns
`npx @antevo/cli` — the one-command story this exists for — into a compile step
that fails differently on every machine. Access tokens are short-lived (10
minutes) and read-only by default; the refresh token is the asset worth
protecting, and moving it behind an optional keychain dependency is the
follow-up. `antevo logout` removes the file.

## Read-only by default

Nothing here trades, moves money, or changes a position. The sign-in this CLI requests is read-only, so no tool that writes will run from it.

## Ecosystem

| Repository | What it is |
|:--|:--|
| [**ANTEVO-CH/plugins**](https://github.com/ANTEVO-CH/plugins) | The same connections as Claude plugins, each with skills that read it |
| [**ANTEVO-CH/antevo-mcp**](https://github.com/ANTEVO-CH/antevo-mcp) | Connection metadata for Cursor, VS Code and Gemini CLI |
| [**ANTEVO-CH/cli**](https://github.com/ANTEVO-CH/cli) | This client |

---

<p align="center">
  <b>Antevo</b> · Switzerland · <a href="https://antevo.ch/mcp">antevo.ch/mcp</a> · <a href="mailto:contact@antevo.ch">contact@antevo.ch</a><br>
  <sub>Intelligence, not advice.</sub>
</p>
