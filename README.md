# Ship Configurator POC

Drop a client's vessel spec into the page. The app reads the requirements, then designs a battery-electric harbour tug from the parts the yard can get: stock on hand and active suppliers. All data is synthetic.

```
npm install
npm run dev      # open the printed address in Chrome or Edge
npm test         # engine, parser and file-format tests
npm run build    # static site in dist/
```

## Try it

1. Drag `specs/client_rfq_selat_harbour_tug.docx` onto the page. The `.pdf` and `.md` versions give the same result.
2. Drag `specs/client_email_kepulauan_tug.txt`: an informal enquiry with gaps, to see what gets flagged.
3. Click a slot, or a part of the ship, to swap parts. Type changes in the console, such as `cheaper battery, keep 6 hours endurance`.
4. Under the ship, switch the bow, the bridge and the setting. These change the look only: no cost, speed or test result depends on them. The hull is drawn at its catalogue length and beam.
5. Click any step in the strip at the top to open the workflow map: data sources, how each is read, and the steps from client spec to procurement. Left and right arrow keys move through it.
6. Copy `data/sample/inventory.csv` or `purchases.csv`, edit it, and drop it on the page. The design is rebuilt from your data.

## AI assistant

Click **Turn on AI** and enter a DeepSeek API key. The key stays in the tab's memory and is gone on reload. Without a key the app uses fixed rules. With AI on, client text goes to DeepSeek, whose privacy policy says it stores data in China.

- **Reading a spec** (`src/agent/ai/reader.ts`): DeepSeek quotes the client for every value. Code checks that each quote is in the document, converts units, and leaves anything unsupported empty or asks. The app never assumes or converts a currency.
- **Console** (`src/agent/ai/agent.ts`, `tools.ts`): DeepSeek works through 9 tools that run the same engine as the buttons, at most 12 calls per request. It has no tool to send or order anything. Figures in a reply that match no tool result are flagged.

`npm run eval` runs 20 live cases and writes `eval/results.md`. Copy `.env.example` to `.env.local` and add a key first. It makes real, billed API calls.

## How it decides

- **Reading the spec** (`src/agent/parser.ts`): rules, used when AI is off or fails. Missing values stay empty, conflicting values are offered as choices, and statements it cannot check are listed for the project manager.
- **Availability** (`src/data/catalogue.ts`): a part counts as in the yard when the full quantity is on hand. Otherwise it needs an active supplier. Parts with neither are never used.
- **Search** (`src/engine/select.ts`): tries every compatible combination of hull, motors, thrusters, battery, switchboard and charger, then combines the best ones with every set of remaining parts. If nothing fits, it says which single limit to relax and by how much.
- **Numbers** (`src/engine/evaluate.ts`): cost is the median of past purchases; the design's lead time is its longest part lead time and excludes yard assembly time. The formulas are listed in the app under "Show test formulas".

Coefficients in `src/engine/coefficients.json` and nozzle and hull factors in `data/sample/` are indicative. A naval architect must confirm them. Every result is a concept estimate, not an approved design.

`npm run data` regenerates the sample data (seed 42). `npm run specs` rebuilds the sample documents.

Copyright (c) 2026 Shaik Reza Shafiq. All rights reserved.
