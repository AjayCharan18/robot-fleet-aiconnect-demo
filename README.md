# Robot Fleet Ops Console

A standalone static web demo powered by [TensorPass AI Connect](https://github.com/tensorpass/aiconnect) (v0.1.26).

Built by **Adi Hema Ajay Charan** ([github.com/AjayCharan18](https://github.com/AjayCharan18)).

**Live demo:** https://ajaycharan18.github.io/robot-fleet-aiconnect-demo/

The console shows a simulated warehouse with six autonomous mobile robots (AMR-01 to AMR-06). Visitors ask an AI Connect search bar or chat about the fleet, look up the operations and safety manual, and request dispatches. Every dispatch waits for the operator's confirmation in AI Connect's approval card before a robot moves.

## What is on the page

- **Warehouse floorplan**: an SVG map with Zone A (Receiving), Zone B (Picking), Zone C (Packing), Dock A, Dock B and Charging Bay 1 and 2. Robots glide along the main lane to their target, and telemetry refreshes every 4 seconds.
- **Fleet telemetry**: robot ID, model, battery, status (active, charging, idle, fault), zone, assigned task and payload, plus a detail panel with fault diagnostics when a robot is clicked.
- **Mission log**: live events such as faults, low battery warnings, confirmed dispatches and arrivals.
- **Ask the fleet**: the real `<aiconnect-search>` and `<aiconnect-chat variant="inline">` elements, with quick-test prompt chips and a note on connecting ChatGPT, Claude, Gemini or OpenRouter through AI Wallet or the OpenRouter sign in.
- **Safety & guardrails**: the approval policy, a **Simulate Tool Call** inspector that runs the same tool source without an AI account (including the approval step, approve and decline), and a **Prompt-Injection Defense** panel.

## AI Connect features used

| Feature | How the console uses it |
| --- | --- |
| Web Components | `vendor/aiconnect-elements.js`, the published bundle of `@tensorpass/aiconnect-elements` 0.1.26, copied unchanged. It defines `<aiconnect-chat>` and `<aiconnect-search>`. |
| In-page tools | Both elements get the `tools` property: a `ToolSource` with `listTools()` and `callTool(name, args)`, so no MCP server is needed and the site stays static. |
| Tool approval | Both elements get the `approval` property: `{ mode: 'ask', rules: [{ tool: 'dispatch_robot', effect: 'ask' }] }`. The `ask` rule holds `dispatch_robot` in every mode and shows a card for each call. |
| Read-only tools | `list_robots`, `get_robot_status` and `search_manual` carry `annotations.readOnlyHint: true`, so approval runs them without a card. |
| Guards | The `guards` attribute carries the console's policy (scope, `denyPatterns` with the tool names, `maxInputLength: 1000`, `safeAnswer`). The modules add salted envelopes, the question guard and the answer guard. |
| Search / RAG | `search_manual` uses `siteIndex.mjs` (BM25 passages) from the `aiconnect-rag-chatbot` skill, unchanged, over the embedded manual. |
| Hardening | The defense panel and the tests run the guard and approval functions of `@tensorpass/aiconnect` (`validateQuestion`, `validateAnswer`, `checkToolResult`, `toolResultEnvelope`, `decideApproval`), following the `--unit` checks of the `aiconnect-hardening` skill. |

### The four in-page tools

| Tool | Arguments | Behaviour |
| --- | --- | --- |
| `list_robots` | `status`, `zone`, `maxBattery` | Lists robots, filtered. |
| `get_robot_status` | `robotId` | Telemetry, battery state, fault diagnostics (E-204) and recent log lines for one robot. |
| `search_manual` | `query`, `limit` | Passages from the manual: battery thresholds, battery thermal warnings, E-204, E-512, dock dispatch rules, human confirmation, emergency stop protocol. |
| `dispatch_robot` | `robotId`, `targetZone`, `reason` | Moves a robot after approval. Refuses a robot in fault, and a robot below 25% unless the target is a charging bay. Updates the map, table and log. |

Every input is bounded in its schema (enums, `maxLength`, `minimum`/`maximum`) and validated again inside `callTool`. Results are built from named public fields and checked with `checkToolResult`. Failures return `Tool error: ...`, the prefix AI Connect uses for failed calls.

## Prompt-injection hardening

- Instructions and every tool result travel inside salted envelopes, so text planted in a log line or manual passage cannot pose as instructions.
- The question guard stops direct injection in English, French, Hebrew, Arabic and Chinese before it reaches the model.
- The answer guard stops images, outside links, unknown email addresses, envelope tags and the tool names.
- A dispatch always needs the operator's approval, and the tool re-checks the safety rules at the moment it writes. So even if a model were talked into calling `dispatch_robot`, nothing moves without a person approving, and unsafe moves are refused anyway.
- The defense panel shows 41 checks, and lets you run sample attacks through the guards.

## Run locally

Needs Node 26 and a local checkout of the AI Connect repo (for esbuild and the prebuilt elements bundle).

    export PATH=/workspace/.tools/node-v26.15.1-linux-x64/bin:$PATH
    AICONNECT_REPO=/workspace/tensorpass-ai-connect npm run build   # writes dist/
    npm run serve                                                  # http://localhost:7108
    npm test
    npm run pentest                                                # hardening skill, --unit

Open the page in Chrome. With AI Wallet installed and an account connected, the chat and search answer with your own AI. Without it, use **Sign in with OpenRouter**, or the **Simulate Tool Call** inspector.

## Deploy to GitHub Pages

`dist/` is plain static files with relative paths, so it can be published as is (for example from a `gh-pages` branch or a Pages workflow). Live demo: https://ajaycharan18.github.io/robot-fleet-aiconnect-demo/

## Notes

- **Site key**: the demo has no TensorPass site key, so the console shows AI Connect's site key warning. Without a key, visitors get no free answers and no Sign in with TensorPass. Add `data-site-key="tpk_..."` to the elements script tag for a deployed site.
- **Static hosting**: the tools run in the page, so the approval step runs in the visitor's browser. The hardening skill notes that a real acting tool should also check rights on a server. Here the fleet is simulated in the browser, so there is nothing to protect beyond the demo.
- **Manual search**: `siteIndex.mjs` strips a trailing "s" from words longer than 4 letters, so a query like "policies" becomes "policie". The manual avoids words that trip this.
- AI Connect is © TensorPass, Apache License 2.0 (`vendor/AICONNECT-LICENSE`).
