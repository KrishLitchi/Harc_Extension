# Call Companion (v6.7.0)

A side panel for a 3–4 month PS engagement. Everything is stored in this browser (`chrome.storage.local`) until you choose to send it.

## Load it
1. Go to `chrome://extensions` and reload the extension (unpacked from this folder).
2. Open any Harness account. The **H · Discover · Call** pill shows bottom-right. The toolbar popup also has **Open Call Companion** and **Discover vs engagement plan**.

## Flow
| Step | Where |
|---|---|
| Create the customer: name, account ("Use this Harness tab"), modules, dates, AE, Slack webhook, Kantata link, intake Q&A | Setup → New customer. You can also drop a HArc plan pack, a commitments pack, Kantata JSON or Q&A onto the Import card. |
| Load the Kantata milestones | Setup → Load milestones (needs your Kantata token under *Your settings*) |
| Discover: read-only read of the account, checked against the package, intake answers, Kantata milestones (due dates), the commitments pack, health, CIS benchmark and best practice | Discover tab, or the pill's Discover button |
| Calls: one stored call each. Start, Pause, Resume and End within a call. Call N+1 is built from what was left open and from the Discover gaps | Header buttons; Calls tab for history and minutes |
| Live answers from the bundled KB and best practices, with steps, YAML and guide links. Optionally ask Claude, using your own Anthropic key | Ask tab. Questions heard in captions show up there too. |
| Wrap-up: what wasn't covered and why, the follow-up, TL;DR, time, milestone %, Slack recap, then **Review & send…** (nothing is sent until you press Send) | Wrap-up tab |

## What it connects
- **CIS benchmark**: `cis-checks.js`, rules ported from `harness-cis-benchmark` (the read-only subset that one login can read).
- **Best practices guide**: `guide/architecture.html`, a copy of the Harness_Diagrams page. Discover and Ask rows link to the matching section.
- **Commitments / JWT audit**: Discover runs the same `commitments-engine.js` checks; the advisor audit still runs from the popup.

## Dev
```bash
for t in dev/test-*.js; do node "$t"; done
```
```bash
python3 dev/mock-harness.py
```
Then open http://127.0.0.1:8766/ui/companion.html. It uses a mock account (ACMEDEMO) and a stubbed chrome API.
