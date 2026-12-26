# Pillar Two engine

Turns the trial balance and group structure of **one fiscal year** into the Top-up Tax of an MNE Group and its **GloBE Information Return (GIR)**, as the XML file of the OECD schema. It runs in the browser. There is no server, no account and no database, and no figure leaves the computer.

**[Open the engine](https://engine.pillartwoportal.com)** and open the sample file offered there, or your own files.

It works beside the ERP of a company and does not replace it. The ERP tags amounts and keeps every balance that runs over several years. The engine takes the figures of one year, calculates, writes the return, and hands back what the ERP has to store.

![Calculation](docs/images/calculation.png)

| In | Out |
| --- | --- |
| Trial balance split by Pillar Two tags | GIR as XML, version 1.0 or 2.0, checked against the OECD schema |
| Control and ownership, with dates | The same return as an Excel workbook |
| Balances brought forward, and earlier years calculated again | Top-up Tax entries for each company, less what is booked |
| Managed items, which go into the XML and do not change the tax | Balances and test figures for next year |
| Elections, rules of each jurisdiction, exchange rates | Reference IDs of all records, for later corrections |
| XML settings, such as new or corrected data and the countries of the message | A list of everything that needs a decision |

Every sheet, tag and item is described in **[Input and output](docs/interface.md)**. No ERP is assumed. An [example with names from SAP](docs/sap-example.md) shows how names of your own are connected.

## Case studies

[Fourteen small groups](https://engine.pillartwoportal.com/#/cases) show how the rules behave at their edges: one percent that moves the whole tax, companies that own each other, tags that beat each other in turn, a loss that is taxed. Each case compares variants that differ in one fact, with the structure, the tags and the result the engine calculates, and names what the rules leave open. Every variant can be opened in the engine or downloaded as input. They are in [`src/lib/cases.ts`](src/lib/cases.ts), and [`tests/cases.test.ts`](tests/cases.test.ts) compares them with figures worked out by hand.

## Run it yourself

```bash
npm install
npm run dev
```

Node.js 22.18 or later is needed. Open the address shown and choose your files, or take the sample [`samples/sample-2025.xlsx`](samples/sample-2025.xlsx).

`npm run build` writes a static site to `dist/`, which any web server can deliver. The built page carries a policy that keeps the browser from contacting any other site.

Without a browser, from files to files:

```bash
npm run gir -- samples/sample-2025.xlsx --schema 2.0 --out out
```

From code, [`src/node.ts`](src/node.ts) exports `readFile`, `run`, `schemaErrors` and the functions that write the files. `run(input, { now })` reads no file, clock or network, so the same input always gives the same result.

## How it treats doubt

- **A missing tag is not guessed.** The amount stays in on a stated assumption and is listed for review.
- **A trial balance that does not fit stays out as a whole**, with every reason: an unknown company, an account without a mapping, debits unlike credits. No return is made until it is settled.
- **Several tags on one amount** are settled by [rules with their source](docs/interface.md#several-tags-on-one-amount). A pair without a rule goes to review.
- **Structure is drawn from the tables**, so that a person can compare it with the chart of the group. On a computer or tablet the chart opens on the whole screen, also for large groups, and selecting a company opens its separate trial balance.

![Review](docs/images/review.png)

## What the ERP keeps

The engine remembers nothing. Loss and tax carry-forwards, deferred tax by the year it arose, undistributed income by Tested Year, figures of the two preceding years, Election Years and the reference IDs of sent records belong to the ERP. The full list is under [What the ERP has to keep](docs/interface.md#what-the-erp-has-to-keep).

## How it was checked

- The calculation follows the Taxing Rights Model and the GIR Model of [oecd-pillar2-dx-model](https://github.com/matricist/oecd-pillar2-dx-model) and is compared with figures made by running those models, and with a second calculation in Python for an invented group of 18 companies.
- Rules are cited from the [OECD Model Rules](https://doi.org/10.1787/782bac33-en) and the [Consolidated Commentary of 2026](https://doi.org/10.1787/4377e89f-en). The overlap of tags, holding periods, the terms of elections and the thresholds of the safe harbours were read in these originals. Which jurisdiction has which rules is input. The sample uses the [OECD Central Record](https://www.oecd.org/en/topics/sub-issues/global-minimum-tax/central-record-of-legislation-with-transitional-qualified-status.html) and [Pillar Two Portal](https://www.pillartwoportal.com).
- Every return in the tests passes the OECD schema and adds up. The schema checks form, not figures.

**Not checked:** a return of a real group, and acceptance by any tax administration. This is a model for study and review, and not tax advice.

## Limits

- Fiscal years from January to December. Not in a return of version 2.0: the Simplified ETR, Substance-based Tax Incentive and UPE Safe Harbours, and benefits of a General Government.
- Interests at the end of the year are used. Changes during the year are reported but do not split the calculation, and a company that left the group during the year is not reported.
- No consolidation. The trial balances follow the accounting standard of the consolidated statements.
- Not calculated: the Simplified ETR, Substance-based Tax Incentive and UPE Safe Harbours, the limit of International Shipping Income, and the substance of Permanent Establishments and Flow-through Entities. Parts of the return without an input are listed under [Not yet](docs/interface.md#not-yet).

## Development

| | |
| --- | --- |
| `src/lib` | The engine: reading, rules, calculation, return. No browser and no Node |
| `src/web` | The screens (React, Vite) |
| `src/node.ts`, `src/cli.ts` | The engine in Node |
| `schemas/gir-1.0`, `schemas/gir-2.0` | Schema files of the OECD |
| `npm test`, `npm run typecheck` | Tests |
| `npm run spec`, `npm run sample` | Rewrite the tables in `docs` and the files in `samples` after a change |

This repository began as a small ERP with entry modules, financial statements and a database. The last version with them is commit [`49db53f`](https://github.com/matricist/mini-erp/tree/49db53f).

## License

[CC BY-NC 4.0](LICENSE): free for non-commercial use with attribution. The schema files belong to the OECD.
