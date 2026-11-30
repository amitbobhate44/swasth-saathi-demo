# Swasth Saathi

A working prototype of a **voice-first assistant that books a primary-care clinic token** in Hindi, Marathi or English. You speak (or type), it asks one short question at a time, checks a sample doctor roster, books the token and shows the SMS it would send.

**Live demo:** `https://amitbobhate44.github.io/swasth-saathi-demo/` (after you turn on GitHub Pages, steps below)

## Why voice first

Many people in India lose a day's wage to a failed clinic trip, and booking portals assume reading, typing and OTPs. Here the conversation is the interface. Everything else (SMS, WhatsApp) is only a receipt.

## What the demo shows

- Language is detected from each sentence (Hindi, Marathi, English or mixed Hinglish). There is no language menu.
- One question per turn, and a fixed state machine: `GREETING, INTENT, FACILITY, AVAILABILITY, CONFIRM, BOOKED, FOLLOWUP, ESCALATE`. The language rules fill slots only and never decide the flow.
- Recovery when things go wrong: noisy line, misheard centre, silence, doctor absent, queue full, urgent symptoms (routed to 108), and a human hand-off. After two failures in a row it escalates and never loops a third time.
- A returning caller who agreed to it is not asked for the centre again.
- The right-hand panel shows the state, the slots it filled and an event log, so you can see why it did what it did.

## Run it

It is a static site with no build step.

```bash
git clone https://github.com/amitbobhate44/swasth-saathi-demo.git
cd swasth-saathi-demo
python3 -m http.server 8000      # then open http://localhost:8000
```

Voice input needs **Chrome or Edge** and a microphone. Other browsers can still type, tap the quick replies and hear spoken replies. Spoken Hindi and Marathi depend on the voices installed on your device.

## Test it

```bash
node tests/engine.test.js
```

No dependencies. The 11 tests cover the acceptance cases: a Marathi booking in 6 turns or fewer, a noisy Hinglish booking with one re-ask, chest pain routed to 108 in one turn, a silent caller, a returning caller, and the two-failure rule.

## Put it online with GitHub Pages (free)

1. Create a new public repository named `swasth-saathi-demo` on GitHub.
2. Upload all files from this folder (or push with git, see below).
3. In the repository, open **Settings, then Pages**, and under **Build and deployment** set **Source** to **GitHub Actions**.
4. Open the **Actions** tab. The "Deploy to GitHub Pages" workflow runs on every push to `main`. When it turns green, your site is live at the link above.

Push from the command line:

```bash
git init -b main
git add .
git commit -m "Swasth Saathi voice demo"
git remote add origin https://github.com/amitbobhate44/swasth-saathi-demo.git
git push -u origin main
```

## How it is built

| File | Role |
|---|---|
| `js/engine.js` | Language detection, rule-based slot extraction, fixed state machine, sample roster and all replies in Hindi, Marathi and English. Runs in the browser and in Node. |
| `js/app.js` | The screen: transcript, chips, speech recognition and speech synthesis. |
| `css/style.css`, `index.html` | The interface. |
| `tests/engine.test.js` | Acceptance tests. |

In a production build, `extract()` in `engine.js` is replaced by a language model that returns the same JSON slots, speech comes from an Indian-language speech service reached over a normal phone call, and the roster comes from the clinic's scheduling system. The state machine stays as it is.

## Honest limits

- The clinics, doctors, times and tokens are **sample data**. Nothing is booked in a real system and no real SMS is sent.
- The language rules are keyword based and cover a small vocabulary, so they are far less forgiving than a real language model.
- The browser cannot set an end-of-speech timeout, so slow speakers can be cut off. A telephony build should use a 2.5 second timeout.
- Browser speech recognition sends audio to the browser vendor. Do not say real personal or health details in the demo.
- The biggest real-world risk is not in this code: a booking is only as truthful as the clinic's roster.

## Licence

MIT, see `LICENSE`.
