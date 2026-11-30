# Vilai Sollu · விலை சொல்லு

**A voice price advisor for small vegetable farmers in Tamil Nadu.**
The farmer calls, speaks in Tamil, Tanglish or English, and before selling learns today's price at nearby markets, which market pays more after transport, and whether the trader's offer is fair.

Theme: **Livelihoods and small business**

## Run it

```bash
docker compose up --build
```

Open **http://localhost:3000**. No `.env` file and no API keys are needed.

Without Docker: `node server.js` (Node 18+). Tests: `npm test`.

## Language and voice

- Each call starts by asking **Tamil or English**: say "தமிழ்" / "English", press 1 / 2, or tap a button. You can also fix the language in **Test tools → Call language**.
- Tamil calls listen in Tamil (ta-IN, which also understands Tanglish); English calls listen in English (en-IN).
- Replies are spoken with the browser's own voices (no API keys). **Tamil speech needs a Tamil voice on the device**: Microsoft **Edge** has Tamil voices (Pallavi, Valluvar), and so does **Chrome on Android**. On a Mac, add "Vani" under System Settings → Accessibility → Spoken Content. Desktop Chrome usually has no Tamil voice; the app then says so and speaks the English translation.
- **Test tools → Voice** lists every voice the browser has, and **Test voice** plays a sample.
- **Hold the mic button, or hold the Space bar**, to talk. Release to send.

## How to try it

1. Tap the green **call** button. Vilai Sollu greets you in Tamil.
2. **Hold the mic** (or hold the Space bar) and say, for example:
   *"Ten crate nattu thakkali, medium quality, rate enna?"*
3. It confirms what it heard. Say *"aama"*.
4. It reads the top two market prices and asks if you have a tempo. Say *"tempo irukku"*.
5. It tells you the best market **after transport cost**: *"Vellore-ku ponga, ₹520 adhigam kidaikkum"*.
6. At any point, check a trader's offer: *"Trader pathu rupai kekkuraan"* → *"That's low, ask for at least ₹13."*

No microphone? Use the **test phrase chips** or the **"Type instead"** box. They go through the same engine.

### Best browsers
- **Voice input** uses the browser's built-in Web Speech API: **Chrome or Edge** (desktop or Android).
- **Tamil voice output** needs a Tamil voice installed. Microsoft **Edge** (online Tamil voices) and **Android Chrome** usually have one. If none is found, replies are shown in Tamil and spoken in English (this can be switched off).
- The microphone only works on **https** or **localhost**. On a plain-http IP address, use the text box and keypad.

## Voice flow

| Step | Farmer says | Vilai Sollu replies |
|---|---|---|
| 1 Greeting | (calls) | வணக்கம்! நான் விலை சொல்லு. எந்த காய், எவ்வளவு என்று சொல்லுங்கள். |
| 2 Details | "10 crate nattu thakkali, medium" | Asks only for missing details (crop, variety, quantity). Missing grade means medium is assumed and said aloud. |
| 3 Confirm | | "10 பெட்டி நாட்டு தக்காளி, நடுத்தர தரம். சரியா?" Correct with "illa, 40 petti". |
| 4 Prices | "aama" | Top two markets, price age ("today, 6 am"), "டெம்போ இருக்கா?" |
| 5 Best market | "tempo irukku" / "tempo illa" | Best market by money kept after transport, or nearest market if no tempo |
| 6 Deal check | "trader pathu rupai kekkuraan" | Low / fair / good verdict against the nearest market, with an amount to ask for |
| 7 Close | "illa, podhum" | "நன்றி, வணக்கம்!" |

## When things go wrong

| Problem | What happens |
|---|---|
| Noise or confidence below 0.6 | Never guesses: "மன்னிக்கவும், சரியாக கேட்கவில்லை…" |
| Two failures in a row | Switches to the **keypad**: 1 tomato, 2 onion, 3 brinjal, crates then #, 1 yes / 2 no. Back to voice after. |
| Accents and dialects | Lexicon of Tamil script, Tanglish and mis-hearings (thakkaali, takkali, tamato, petty, mutta, kathiri…) |
| Mixed Tamil and English | "ten petti", "pathu crate", "irupathu anju" (25), Tamil-script numbers |
| Misheard numbers | 200+ crates or an offer outside ₹1–100/kg is read back for a yes or no |
| Unknown crop or market | Says which crops and markets are covered |
| Silence | Re-asks more simply after 8 s; ends politely after a second silence |
| Interruption | Speaking (pressing the mic) stops the assistant immediately |

The **Test tools** panel has a market-noise toggle (plays noise and lowers confidence by 0.35) and a confidence cap slider, so every error case can be shown without a real noisy market.

## Architecture

```
Browser (public/)
  app.js     hold-to-talk mic → Web Speech API (ta-IN / en-IN)
             Tamil text-to-speech replies, keypad, noise + confidence test tools
  engine.js  understanding + dialogue state machine (shared with the server)
Server (server.js, Node, no dependencies)
  GET  /api/prices   today's mock mandi prices
  POST /api/advice   best market after transport
  POST /api/deal     judge a trader's offer
  POST /api/events   pilot metrics (first-try understanding, keypad fallback)
  GET  /api/stats
```

**Prices are demo data** (Vellore, Krishnagiri, Koyambedu). In the full version they come from government market data (Agmarknet) plus morning reports from local market agents, and the call runs on a toll-free phone number (IVR), so it works on any basic phone.

## Project layout

```
server.js              Node HTTP server + API
public/index.html      phone-call UI
public/css/style.css
public/js/engine.js    language understanding + dialogue engine
public/js/app.js       speech, UI, test tools
test/engine.test.js    25 tests for the voice flow and error cases
Dockerfile, docker-compose.yml, .env.example
```
