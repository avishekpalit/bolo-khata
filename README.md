# Bolo Khata

**A voice-first credit (udhaar) ledger for Indian kirana shopkeepers.**
The owner says the entry out loud while serving the customer, and the app records it and reads it back.

> "Ramesh bhaiya, do kilo cheeni, dhai sau, udhaar."
> → *"Ramesh ke khaate mein ₹250 jode. Kul baaki ₹1,100."*

Theme: **Livelihoods and small business**

**Demo video (2:37):** [youtu.be/OI9k7NVmEAo](https://youtu.be/OI9k7NVmEAo) · **Pitch deck:** [docs/Bolo-Khata-pitch-deck.pdf](docs/Bolo-Khata-pitch-deck.pdf)

## Run it

```bash
docker compose up --build
```

Then open **http://localhost:3000** in **Chrome or Edge** and allow the microphone.

- No API keys and no `.env` file are needed.
- Speech recognition uses the browser's built-in engine, so voice input needs Chrome or Edge and an internet connection. In other browsers the app still runs, speaks its replies and lets you type instead.
- Every example phrase under "Try saying" can be tapped to run it as text, which is handy if no mic is available.

## Environment variables and API keys

**No API keys are used anywhere in this project.** Speech recognition and text-to-speech run in the browser, and the language understanding is our own Python code.

Both variables below are optional and already have defaults, so the app starts without a `.env` file. They are also listed in [`.env.example`](.env.example).

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port the server listens on inside the container |
| `DATA_FILE` | `/app/data/ledger.json` | Where the ledger is stored |

## What you can say

| You say | What happens |
|---|---|
| "Ramesh bhaiya, do kilo cheeni, dhai sau, udhaar" | Adds ₹250 credit to Ramesh and reads back the new balance |
| "Sharma ji ne paanch sau diye" | Records a ₹500 payment from Sharma ji |
| "Ramesh ka kitna baaki hai?" | Speaks Ramesh's balance |
| "Aaj kitna udhaar gaya?" | Speaks today's total credit |
| "Sabse zyada kiska baaki hai?" | Speaks the top three balances |
| "Pichla wala hatao" | Removes the last entry |
| "Sunita teen sau udhaar" | Two Sunitas exist, so it asks "Sunita Verma ya Sunita Yadav?" |
| "Suresh do sau udhaar" | Unknown name, so it asks "Naya grahak Suresh banaun?" |
| "Ramesh saat hazaar udhaar" | Over ₹5,000, so it reads it back and waits for "haan" |

It understands Hindi in Devanagari, Hinglish and English, including spoken numbers such as
*dedh sau* (150), *dhai hazaar* (2,500), *saadhe teen sau* (350) and *two fifty* (250).

## The voice flow

1. Tap the mic and speak. It stops listening after a short pause.
2. The browser turns speech into text (up to 3 guesses).
3. The Python server (`app/parser.py`) works out the customer, amount and entry type, and keeps the guess that makes the most sense.
4. If something is missing, the app asks one short question: *"Kitne rupaye?"*, *"Kiske khaate mein?"* or *"Sunita Verma ya Sunita Yadav?"*
5. It reads the entry back aloud. For clear entries the owner has 3 seconds to say *"nahi"*, otherwise it saves.
6. Big amounts, unclear numbers or a guessed entry type always need a spoken *"haan"* first.

**When things go wrong**

- **Nothing heard / noise:** *"Awaaz saaf nahi aayi, phir se boliye"*, then it listens again.
- **Amount missing:** it asks. It never guesses money.
- **Similar names:** it asks which one.
- **Owner talks over the reply:** tapping the mic stops the voice and starts listening.
- **Two failed tries:** a text box appears as a fallback, and the mic stays the main input.

## How it is built

```
public/        Browser side (HTML, CSS, JavaScript): mic, speech, spoken replies, screen
app/main.py    FastAPI server: API routes and the ledger (a JSON file)
app/parser.py  The language understanding: Devanagari to Latin, spoken numbers,
               fuzzy name matching, credit vs payment, yes/no
tests/         Tests for the parser
```

The understanding is rule-based Python, so the whole product runs with no paid AI service and no keys.

### API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/state` | Customers and recent entries |
| POST | `/api/understand` | `{texts: [...], candidate_ids?: [...]}` → intent, amount, customer, yes/no |
| POST | `/api/entries` | Save a credit or payment |
| POST | `/api/customers` | Add a customer |
| POST | `/api/undo` | Remove the last entry |
| POST | `/api/reset` | Restore the demo data |

## Run without Docker

```bash
pip install -r requirements.txt
python -m uvicorn app.main:app --port 3000
```

Run the tests:

```bash
python tests/test_parser.py
```

## Limits of this prototype

- Voice input depends on the browser's speech service (Google's in Chrome), which needs internet.
- Hindi and Hinglish/English only for now. Tamil, Bengali and Marathi are next.
- One shop, one device, data stored in a JSON file inside the container.
