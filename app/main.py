"""Bolo Khata server.

Serves the web page, understands what the shopkeeper said (via app/parser.py)
and keeps the ledger in a JSON file. Needs no secret keys.
"""
import json
import os
import threading
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.parser import parse, parse_amount

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_FILE = Path(os.getenv("DATA_FILE", BASE_DIR / "data" / "ledger.json"))
PUBLIC_DIR = BASE_DIR / "public"
MAX_AMOUNT = 10_000_000


def seed_data() -> dict:
    """Five demo customers. Two Sunitas on purpose, to show how the app asks "which one?"."""
    return {
        "next_id": 100,
        "customers": [
            {"id": 1, "name": "Ramesh Kumar", "hi": "रमेश", "aliases": ["ramesh", "ramesh kumar", "रमेश"], "balance": 850},
            {"id": 2, "name": "Sharma ji", "hi": "शर्मा जी", "aliases": ["sharma", "sharma ji", "शर्मा"], "balance": 800},
            {"id": 3, "name": "Sunita Verma", "hi": "सुनीता वर्मा",
             "aliases": ["sunita", "verma", "sunita verma", "सुनीता", "वर्मा"], "balance": 300},
            {"id": 4, "name": "Sunita Yadav", "hi": "सुनीता यादव",
             "aliases": ["sunita", "yadav", "sunita yadav", "सुनीता", "यादव"], "balance": 0},
            {"id": 5, "name": "Blue wali aunty", "hi": "ब्लू वाली आंटी",
             "aliases": ["blue wali", "blue wali aunty", "ब्लू वाली", "नीले घर वाली"], "balance": 120},
        ],
        "entries": [],
    }


# ---------- Storage ----------
# A small JSON file is plenty for one shop. The lock stops two requests writing at once.
lock = threading.Lock()


def save(data: dict) -> None:
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = DATA_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(DATA_FILE)   # write then rename, so a crash never leaves half a ledger


def load() -> dict:
    try:
        return json.loads(DATA_FILE.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        fresh = seed_data()
        save(fresh)
        return fresh


db = load()


def find_customer(customer_id: int) -> dict | None:
    return next((c for c in db["customers"] if c["id"] == customer_id), None)


# ---------- Request bodies ----------
class UnderstandIn(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=5)      # the recogniser's guesses, best first
    candidate_ids: list[int] | None = None                    # limit matching to these customers ("which Sunita?")


class CustomerIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    hi: str = Field(default="", max_length=40)


class EntryIn(BaseModel):
    customer_id: int
    type: str
    amount: int
    items: str = ""
    transcript: str = ""


# ---------- API ----------
app = FastAPI(title="Bolo Khata")


@app.get("/api/state")
def get_state():
    return {"customers": db["customers"], "entries": db["entries"][-200:]}


@app.post("/api/understand")
def understand(body: UnderstandIn):
    """Parse each guess from the recogniser and keep the one that makes the most sense."""
    customers = db["customers"]
    if body.candidate_ids:
        customers = [c for c in customers if c["id"] in body.candidate_ids]

    results = [parse(t, customers) for t in body.texts]

    def usefulness(r):
        return (r.intent not in ("UNKNOWN", "EMPTY")) * 2 + (r.amount is not None) + (r.customer is not None)

    best = max(results, key=usefulness)   # max keeps the first on ties, which is the recogniser's top guess
    # Money always comes from the recogniser's top guess. If a lower guess has a different amount
    # (e.g. top: "Ramesh's at hazar", lower: "Ramesh ka hazar" = 1000), we don't take it:
    # the amount is left empty and the app asks "Kitne rupaye?".
    if best.amount != results[0].amount:
        best.amount = results[0].amount
    any_no = any(r.is_no for r in results)
    return {
        "result": best.to_dict(),
        # Used when the app has just asked "Kitne rupaye?" and only needs a number back.
        "amount_only": next((a for a in (parse_amount(t) for t in body.texts) if a), None),
        "is_yes": any(r.is_yes for r in results) and not any_no,
        "is_no": any_no,
    }


@app.post("/api/customers", status_code=201)
def add_customer(body: CustomerIn):
    with lock:
        name = body.name.strip()
        hi = body.hi.strip()
        customer = {
            "id": db["next_id"], "name": name, "hi": hi or name,
            "aliases": [name.lower()] + ([hi] if hi and hi != name else []),
            "balance": 0,
        }
        db["next_id"] += 1
        db["customers"].append(customer)
        save(db)
    return {"customer": customer}


@app.post("/api/entries", status_code=201)
def add_entry(body: EntryIn):
    if body.type not in ("CREDIT", "PAYMENT"):
        raise HTTPException(400, "type must be CREDIT or PAYMENT")
    if not 0 < body.amount <= MAX_AMOUNT:
        raise HTTPException(400, "amount out of range")
    with lock:
        customer = find_customer(body.customer_id)
        if not customer:
            raise HTTPException(400, "unknown customer")
        # Credit raises what the customer owes, a payment lowers it.
        customer["balance"] += body.amount if body.type == "CREDIT" else -body.amount
        entry = {
            "id": db["next_id"], "customer_id": customer["id"], "name": customer["name"],
            "type": body.type, "amount": body.amount,
            "items": body.items[:120], "transcript": body.transcript[:300],
            "at": datetime.now(timezone.utc).isoformat(),
            "balance_after": customer["balance"],
        }
        db["next_id"] += 1
        db["entries"].append(entry)
        save(db)
    return {"entry": entry, "customer": customer}


@app.post("/api/undo")
def undo_last():
    with lock:
        if not db["entries"]:
            return {"removed": None}
        entry = db["entries"].pop()
        customer = find_customer(entry["customer_id"])
        if customer:
            customer["balance"] -= entry["amount"] if entry["type"] == "CREDIT" else -entry["amount"]
        save(db)
    return {"removed": entry, "customer": customer}


@app.post("/api/reset")
def reset_demo():
    global db
    with lock:
        db = seed_data()
        save(db)
    return {"ok": True}


@app.get("/health")
def health():
    return {"ok": True}


# The web page itself. Mounted last so the /api routes above take priority.
app.mount("/", StaticFiles(directory=PUBLIC_DIR, html=True), name="public")
