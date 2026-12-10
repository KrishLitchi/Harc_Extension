# Harness Enterprise Advisor (Chrome extension)

Audit a Harness account, check it against the engagement plan, run PS calls with the Call Companion side panel, and keep the account in sync with Harness Arc.

Everything runs in your browser. Nothing is sent anywhere until you press a Send or Update button yourself.

## Install

No build step: Chrome loads the folder as it is.

1. **Download it.** Either:
   - go to [Releases](https://github.com/KrishLitchi/Harc_Extension/releases/latest) and download `harness-advisor-<version>.zip`, or
   - on the repo page click **Code → Download ZIP**, or
   - `git clone https://github.com/KrishLitchi/Harc_Extension.git`
2. **Unzip it** somewhere you will keep it (Chrome loads it from that folder every time, so don't delete it).
3. Open **`chrome://extensions`** and turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the folder that contains `manifest.json`.
5. Pin **Harness Advisor + Arc Sync** from the puzzle-piece menu so the icon stays in the toolbar.

Works in Chrome and other Chromium browsers (Edge, Brave, Arc).

## Use it

- Open any `*.harness.io` account page. The **H · Discover · Call** pill appears bottom right.
- **Toolbar popup**: run the advisor audit, open the Call Companion, or compare the account to the engagement plan.
- **Call Companion** (side panel): customers, Discover, calls, live answers and wrap-up. See [COMPANION.md](COMPANION.md).
- **Commitments** and **plan packs**: see [COMMITMENTS.md](COMMITMENTS.md) and [PLAN-PACK.md](PLAN-PACK.md).

## Settings

**Options page** (right-click the icon → Options):

| Setting | What it is for |
|---|---|
| Arc URL | Where Harness Arc runs. Defaults to `http://localhost:3000`. An https Arc asks Chrome for access when you save it. Or paste Arc's Google Apps Script URL (see below). |
| Bridge token | Only for a hosted Arc that requires one. Leave blank for local Arc. Hidden and not used for an Apps Script URL. |
| Harness base URL | Only for self-managed / on-prem Harness. |
| Default scan profile | Full scan of all modules, or a lighter scan. |

**Call Companion → Your settings / Setup**: your Kantata token (to load milestones), each customer's Slack webhook (for call recaps, sent only when you press Send) and an optional Anthropic key for Ask. All stay in this browser.

**Arc on Google Apps Script.** Paste the web app URL as the Arc URL: `https://script.google.com/a/macros/harness.io/s/<id>/dev` for stage, `…/exec` for prod. Saving asks Chrome for access to `script.google.com` and `script.googleusercontent.com`.

- Sign in to Google with your harness.io account in this Chrome profile; that sign-in is the only credential (no bridge token).
- A stage `/dev` URL only works for people with edit access to the Apps Script project. Everyone else uses `/exec`.
- Engagement writes (writeback apply) may be turned off on the Apps Script deployment; reads and the delta still work.

Arc Sync needs a reachable Harness Arc: a local one (`aube run dev`), a hosted https one, or the Apps Script web app. The audit, Discover and the Call Companion work without it.

The extension uses your existing Harness login in the tab. It never asks for or stores your Harness password.

## Update

Download the new version over the same folder (or `git pull`), then click the reload icon on the extension's card in `chrome://extensions`.

## Developers

```bash
for t in dev/test-*.js; do node "$t"; done
```

`dev/` holds tests, simulators and mock data; Chrome ignores it.
