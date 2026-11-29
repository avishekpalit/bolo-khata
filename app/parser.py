"""Bolo Khata speech parser.

Takes what the speech recogniser heard (Hindi in Devanagari, Hinglish or English)
and works out who the entry is about, how much money, and what kind of entry it is.
Pure Python, no keys, no network.
"""
import re
import unicodedata
from dataclasses import dataclass, field, asdict

# ---------- 1. Devanagari to Latin ----------
# Chrome's Hindi recogniser returns Devanagari, the English one returns Latin.
# We turn everything into rough Latin so the rest of the code only deals with one script.
CONS = {
    "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
    "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n", "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
    "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v",
    "श": "sh", "ष": "sh", "स": "s", "ह": "h",
}
# A dot under the letter (nukta) changes the sound: ड़ is "r", ज़ is "z" and so on.
NUKTA_CONS = {"ड": "r", "ढ": "rh", "ज": "z", "फ": "f", "क": "q", "ख": "kh", "ग": "g", "य": "y"}
VOWELS = {"अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ए": "e", "ऐ": "ai",
          "ओ": "o", "औ": "au", "ऋ": "ri", "ऑ": "o", "ऍ": "e"}
MATRAS = {"ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "े": "e", "ै": "ai",
          "ो": "o", "ौ": "au", "ृ": "ri", "ॉ": "o", "ॅ": "e"}
SIGNS = {"ं": "n", "ँ": "n", "ः": "h"}
HALANT = "्"
NUKTA = "़"
DEVA_DIGITS = "०१२३४५६७८९"


def translit_word(word: str) -> str:
    chars = list(unicodedata.normalize("NFD", word))
    out = ""
    ends_with_inherent_a = False
    i = 0
    while i < len(chars):
        c = chars[i]
        ends_with_inherent_a = False
        if c in CONS:
            latin = CONS[c]
            if i + 1 < len(chars) and chars[i + 1] == NUKTA:
                latin = NUKTA_CONS.get(c, latin)
                i += 1
            nxt = chars[i + 1] if i + 1 < len(chars) else ""
            if nxt in MATRAS:
                out += latin + MATRAS[nxt]
                i += 1
            elif nxt == HALANT:
                out += latin
                i += 1
            else:
                out += latin + "a"
                ends_with_inherent_a = True
        elif c in VOWELS:
            out += VOWELS[c]
        elif c in SIGNS:
            out += SIGNS[c]
        elif c in DEVA_DIGITS:
            out += str(DEVA_DIGITS.index(c))
        elif c != NUKTA:
            out += c
        i += 1
    # Hindi drops the last "a" sound: रमेश is "ramesh", not "ramesha".
    if ends_with_inherent_a and len(out) > 2:
        out = out[:-1]
    return out


def skeleton(s: str) -> str:
    """A loose spelling key, so "udhaar", "udhar" and उधार all end up the same."""
    s = s.lower()
    for a, b in (("aa", "a"), ("ee", "i"), ("oo", "u"), ("w", "v"), ("z", "j"), ("q", "k"), ("ph", "f"), ("chch", "ch")):
        s = s.replace(a, b)
    return re.sub(r"([a-z])\1+", r"\1", s)


def key_of(word: str) -> str:
    return skeleton(translit_word(word))


@dataclass
class Token:
    raw: str
    key: str


def tokenize(text: str) -> list[Token]:
    s = str(text or "")
    s = s.translate(str.maketrans(DEVA_DIGITS, "0123456789"))   # ७,००० -> 7,000
    s = s.replace("₹", " rs ")
    s = re.sub(r"([0-9])\s*,\s*(?=[0-9]{2,3}\b)", r"\1", s)    # 1,100 / 1,00,000 / "7 ,000" -> plain digits
    s = re.sub(r"[।|,.!?;:\"'()\[\]{}\-–—/]", " ", s)
    s = re.sub(r"([0-9])([^0-9\s])", r"\1 \2", s)           # 250rs -> 250 rs
    s = re.sub(r"([^0-9\s])([0-9])", r"\1 \2", s)
    return [Token(raw, key_of(raw)) for raw in s.split()]


def is_digits(key: str) -> bool:
    return re.fullmatch(r"[0-9]+", key) is not None


# ---------- 2. Word lists ----------
# Every list goes through the same key_of() so spelling variants collapse together.
def to_set(words):
    return {key_of(w) for w in words}


def to_map(d):
    return {key_of(w): v for w, v in d.items()}


NUM_WORDS = to_map({
    "ek": 1, "one": 1, "do": 2, "two": 2, "teen": 3, "three": 3, "char": 4, "chaar": 4, "four": 4,
    "paanch": 5, "panch": 5, "five": 5, "chhe": 6, "chhah": 6, "che": 6, "six": 6, "saat": 7, "seven": 7,
    "aath": 8, "eight": 8, "nau": 9, "nine": 9, "das": 10, "ten": 10,
    "gyarah": 11, "eleven": 11, "barah": 12, "twelve": 12, "terah": 13, "thirteen": 13, "chaudah": 14, "fourteen": 14,
    "pandrah": 15, "fifteen": 15, "solah": 16, "sixteen": 16, "satrah": 17, "seventeen": 17, "atharah": 18,
    "eighteen": 18, "unnees": 19, "nineteen": 19, "bees": 20, "twenty": 20, "ikkees": 21, "baees": 22,
    "pachchees": 25, "pachees": 25, "tees": 30, "thirty": 30, "paintees": 35, "chalees": 40, "chaalees": 40,
    "forty": 40, "paintalees": 45, "pachaas": 50, "pachas": 50, "fifty": 50, "saath": 60, "sixty": 60,
    "sattar": 70, "seventy": 70, "pachattar": 75, "assee": 80, "assi": 80, "eighty": 80, "nabbe": 90, "ninety": 90,
})
MULTIPLIERS = to_map({"sau": 100, "so": 100, "hundred": 100, "hazaar": 1000, "hazar": 1000, "hajar": 1000,
                      "thousand": 1000, "lakh": 100000, "lac": 100000})
# dedh sau = 150, dhai hazaar = 2500, sava sau = 125
FRACTIONS = to_map({"dedh": 1.5, "derh": 1.5, "dhai": 2.5, "dhaai": 2.5, "adhai": 2.5, "sava": 1.25, "savaa": 1.25})
# saadhe teen sau = 350, paune do sau = 175
ADJUSTERS = to_map({"sadhe": 0.5, "saadhe": 0.5, "sarhe": 0.5, "saade": 0.5, "paune": -0.25, "pone": -0.25})

UNITS = to_set(["kilo", "kg", "kilogram", "gram", "gm", "litre", "liter", "ltr", "packet", "paket", "pack",
                "darjan", "dozen", "piece", "pcs", "bori", "pav", "paav", "bottle", "botal", "meter", "metre",
                "plate", "cup", "glass", "किलो", "लीटर", "पैकेट", "दर्जन", "ग्राम", "पाव", "बोतल"])
CURRENCY = to_set(["rs", "rupaye", "rupae", "rupaya", "rupay", "rupees", "rupee", "rupiya", "inr",
                   "रुपये", "रुपए", "रुपया"])
# "likh do", "hata do": here "do" means "give / do it", not the number two.
VERBS_BEFORE_DO = to_set(["likh", "de", "dila", "hata", "kar", "jod", "mita", "bata", "rakh", "daal", "dal", "likha"])

KW = {
    "credit": to_set(["udhaar", "udhar", "udhari", "udhaari", "likho", "likh", "likhna", "jodo", "credit", "khate",
                      "khaate", "उधार", "उधारी", "लिखो", "लिख"]),
    # Money coming back, or the debt going down: "jama", "chuka diya", "udhaar 200 kam karo".
    "payment_strong": to_set(["jama", "mile", "mila", "mil", "paid", "payment", "received", "chukaya", "chukaye",
                              "chuka", "chukao", "lautaye", "lautaya", "lauta", "wapas", "vapas", "bhar", "bhara",
                              "bhare", "kam", "kum", "ghata", "ghatao", "ghatado", "katao", "kaato", "minus", "reduce",
                              "less", "subtract", "deduct", "settle",
                              "जमा", "मिले", "मिला", "चुकाए", "चुकाया", "चुका", "लौटाए", "लौटाया", "लौटा", "वापस",
                              "भर", "भरे", "कम", "घटाओ", "घटा", "काटो", "माइनस"]),
    "gave": to_set(["diye", "diya", "die", "di", "de", "दिए", "दिया", "दी", "दे"]),
    "ne": to_set(["ne", "ने"]),
    "ko": to_set(["ko", "को"]),
    "query": to_set(["kitna", "kitne", "kitni", "balance", "hisaab", "hisab", "baaki", "baki", "bakaya",
                     "बाकी", "बाक़ी", "कितना", "कितने", "हिसाब", "बकाया"]),
    "today": to_set(["aaj", "today", "आज"]),
    "total": to_set(["total", "kul", "udhaar", "udhar", "gaya", "कुल", "गया"]),
    "top": to_set(["sabse", "sabase", "zyada", "jyada", "top", "सबसे"]),
    "undo": to_set(["hatao", "hata", "mitao", "cancel", "undo", "delete", "हटाओ", "हटा", "मिटाओ"]),
    "yes": to_set(["haan", "ha", "han", "haa", "haanji", "hanji", "yes", "yeah", "yep", "sure", "correct", "sahi",
                   "theek", "thik", "ok", "okay", "bilkul", "hm", "hmm", "हाँ", "हां", "हा", "हान", "हाँजी", "सही",
                   "ठीक", "बिल्कुल", "ओके", "हम्म"]),
    "no": to_set(["nahi", "nahin", "nai", "na", "no", "galat", "mat", "नहीं", "नही", "ना", "गलत", "ग़लत", "मत"]),
}

HONORIFICS = to_set(["ji", "bhai", "bhaiya", "bhaiyya", "aunty", "auntie", "anti", "didi", "sahab", "saab", "sahib",
                     "chacha", "chachi", "bhabhi", "uncle", "जी", "भाई", "भैया", "आंटी", "दीदी", "साहब", "चाचा", "भाभी"])
FILLER = to_set(["ka", "ke", "ki", "se", "me", "mein", "main", "par", "pe", "aur", "or", "and", "hai", "he", "tha",
                 "the", "please", "bhi", "ab", "abhi", "ye", "yeh", "wala", "wali", "vale", "khata", "account", "to",
                 "of", "for", "a", "an", "का", "के", "की", "से", "में", "पर", "और", "है", "था", "भी", "वाला", "वाली",
                 "खाता", "खाते"])
ALL_KEYWORDS = set().union(*KW.values())

# Words the recogniser often writes instead of a number, but only when "sau" or "hazaar" follows.
# e.g. "saat hazaar" comes out as "set hazar".
MISHEARD_BEFORE_MULTIPLIER = to_map({"set": 7, "सेट": 7, "sad": 7})


def has_any(tokens, words) -> bool:
    return any(t.key in words for t in tokens)


def is_stop(key: str) -> bool:
    return key in FILLER or key in HONORIFICS or key in CURRENCY or key in UNITS or key in ALL_KEYWORDS


# ---------- 3. Numbers ----------
def number_kind(tokens, i):
    key = tokens[i].key
    if is_digits(key):
        return ("num", int(key))
    if key == "do" and i > 0 and tokens[i - 1].key in VERBS_BEFORE_DO:
        return None
    nxt = tokens[i + 1].key if i + 1 < len(tokens) else ""
    if key in MISHEARD_BEFORE_MULTIPLIER and nxt in MULTIPLIERS:
        return ("num", MISHEARD_BEFORE_MULTIPLIER[key])
    for kind, table in (("num", NUM_WORDS), ("mult", MULTIPLIERS), ("frac", FRACTIONS), ("adj", ADJUSTERS)):
        if key in table:
            return (kind, table[key])
    return None


def value_of_run(parts) -> int:
    """Reads one run of number words, e.g. [do, sau, pachaas] -> 250."""
    total, current, adjust, saw_multiplier = 0.0, 0.0, 0.0, False
    for kind, val in parts:
        if kind == "num":
            # "two fifty" means 250: a single digit followed by a tens word, with no "hundred" said.
            if 0 < current < 10 and 10 <= val < 100 and not saw_multiplier:
                current = current * 100 + val
            else:
                current += val
        elif kind == "adj":
            adjust = val
        elif kind == "frac":
            current = val
        elif kind == "mult":
            base = (current or 1) + adjust
            adjust = 0
            saw_multiplier = True
            if val >= 1000:
                total += base * val
                current = 0
            else:
                current = base * val
    return round(total + current)


@dataclass
class NumberRun:
    start: int
    end: int
    value: int
    is_quantity: bool
    is_money: bool
    unclear: bool = False     # "hazaar" right after a word we didn't understand: a number was probably misheard


def find_number_runs(tokens) -> list[NumberRun]:
    runs = []
    i = 0
    while i < len(tokens):
        if not number_kind(tokens, i):
            i += 1
            continue
        start, parts = i, []
        while i < len(tokens) and (k := number_kind(tokens, i)):
            parts.append(k)
            i += 1
        end = i - 1
        value = value_of_run(parts)
        if value > 0:
            nxt = tokens[end + 1] if end + 1 < len(tokens) else None
            prev = tokens[start - 1] if start > 0 else None
            # "do kilo" is a quantity, and so is "ek tel" (one bottle of oil): a small count before an item word.
            is_quantity = nxt is not None and (nxt.key in UNITS or (value < 10 and not is_stop(nxt.key)))
            is_money = (nxt is not None and nxt.key in CURRENCY) or (prev is not None and prev.key in CURRENCY)
            # "set hazar" -> we only understood "hazar". Don't turn that into ₹1,000; ask instead.
            unclear = parts[0][0] == "mult" and prev is not None and prev.key not in FILLER \
                and prev.key not in CURRENCY and prev.key not in ALL_KEYWORDS
            runs.append(NumberRun(start, end, value, is_quantity, is_money, unclear))
    return runs


def pick_amount(tokens):
    """Picks the number run that is most likely the money amount, with a confidence score."""
    candidates = [r for r in find_number_runs(tokens) if not r.is_quantity]
    if any(r.unclear for r in candidates):
        return None, 0.0          # never guess money: the app will ask "Kitne rupaye?"
    money = [r for r in candidates if r.is_money]
    if money:
        return money[-1], 0.95
    if len(candidates) == 1:
        return candidates[0], 0.85
    if candidates:
        return max(candidates, key=lambda r: r.value), 0.6
    return None, 0.0


# ---------- 4. Customer names ----------
def levenshtein(a: str, b: str) -> int:
    dp = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, dp[0] = dp[0], i
        for j in range(1, len(b) + 1):
            tmp = dp[j]
            dp[j] = min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] != b[j - 1]))
            prev = tmp
    return dp[len(b)]


def similarity(a: str, b: str) -> float:
    if a == b:
        return 1.0
    if min(len(a), len(b)) < 3:      # short words must match exactly
        return 0.0
    return 1 - levenshtein(a, b) / max(len(a), len(b))


def score_alias(tokens, alias_keys):
    """Best place an alias (one or more words) appears in the sentence: (score, start, length)."""
    best = (0.0, -1, 0)
    n = len(alias_keys)
    for i in range(len(tokens) - n + 1):
        sims = [similarity(tokens[i + j].key, alias_keys[j]) for j in range(n)]
        if min(sims) < 0.75:
            continue
        # Longer matches ("sunita verma") clearly beat shorter ones ("sunita"),
        # even when one word is spelt a little differently (वर्मा comes out as "varma").
        score = sum(sims) / n + 0.25 * (n - 1)
        if score > best[0]:
            best = (score, i, n)
    return best


@dataclass
class Match:
    customer: dict | None = None
    candidates: list = field(default_factory=list)
    score: float = 0.0
    span: tuple | None = None


def match_customer(tokens, customers) -> Match:
    if isinstance(tokens, str):
        tokens = tokenize(tokens)
    scored = []
    for c in customers or []:
        best = (0.0, -1, 0)
        # Match the English name, the Hindi name and any nicknames.
        for alias in [c["name"], c.get("hi", ""), *c.get("aliases", [])]:
            alias_keys = [t.key for t in tokenize(alias) if t.key not in HONORIFICS or t.key == "ji"]
            if alias_keys:
                s = score_alias(tokens, alias_keys)
                if s[0] > best[0]:
                    best = s
        if best[0] >= 0.8:
            scored.append((best, c))
    if not scored:
        return Match()
    scored.sort(key=lambda x: -x[0][0])
    (top_score, at, length), top_customer = scored[0]
    close = [c for (s, c) in scored if top_score - s[0] < 0.05]
    if len(close) > 1:
        return Match(candidates=close, score=top_score)
    return Match(customer=top_customer, score=top_score, span=(at, at + length - 1))


def extract_new_name(tokens):
    """A name we don't know yet. People say the name first, so take the leading words."""
    words = []
    for t in tokens:
        if is_digits(t.key) or t.key in NUM_WORDS or t.key in MULTIPLIERS or t.key in FRACTIONS or t.key in ADJUSTERS:
            break
        if t.key in HONORIFICS:
            if words:
                break
            continue
        if is_stop(t.key):
            break
        words.append(t)
        if len(words) == 2:
            break
    if not words:
        return None
    return {
        "name": " ".join(translit_word(w.raw).capitalize() for w in words),
        "raw": " ".join(w.raw for w in words),
    }


# ---------- 5. Putting it together ----------
@dataclass
class ParseResult:
    transcript: str
    intent: str = "UNKNOWN"     # CREDIT, PAYMENT, BALANCE, TODAY, TOP, UNDO, UNKNOWN, EMPTY
    amount: int | None = None
    customer: dict | None = None
    candidates: list = field(default_factory=list)
    new_name: dict | None = None
    items: str = ""
    type_guessed: bool = False
    confidence: float = 0.0
    is_yes: bool = False
    is_no: bool = False

    def to_dict(self):
        return asdict(self)


def parse(text: str, customers) -> ParseResult:
    tokens = tokenize(text)
    result = ParseResult(transcript=str(text or ""))
    if not tokens:
        result.intent = "EMPTY"
        return result

    result.is_no = has_any(tokens, KW["no"])
    # "जी" / "ji" on its own is a polite yes.
    only_ji = len(tokens) == 1 and tokens[0].key == "ji"
    result.is_yes = (has_any(tokens, KW["yes"]) or only_ji) and not result.is_no

    run, confidence = pick_amount(tokens)
    result.amount = run.value if run else None
    result.confidence = confidence if run else 0.5

    match = match_customer(tokens, customers)
    result.customer = match.customer
    result.candidates = match.candidates
    if match.customer and match.score < 0.95:
        result.confidence *= 0.9
    if not match.customer and not match.candidates:
        result.new_name = extract_new_name(tokens)

    def has(name):
        return has_any(tokens, KW[name])

    if has("undo"):
        result.intent = "UNDO"
    elif has("top") and not result.amount:
        result.intent = "TOP"
    elif has("today") and (has("query") or has("total")) and not result.amount:
        result.intent = "TODAY"
    elif has("query") and not result.amount:
        result.intent = "BALANCE"
    elif has("credit") and not has("payment_strong"):
        result.intent = "CREDIT"
    elif has("payment_strong"):
        result.intent = "PAYMENT"
    elif has("gave"):
        # "Sharma ji ne 500 diye" = he paid us. "Ramesh ko 200 ka saaman diya" = we gave him goods on credit.
        result.intent = "CREDIT" if has("ko") and not has("ne") else "PAYMENT"
    elif result.amount:
        # Most kirana entries are credit, so guess that, but the app asks before saving.
        result.intent = "CREDIT"
        result.type_guessed = True
        result.confidence = min(result.confidence, 0.6)

    if result.intent in ("CREDIT", "PAYMENT"):
        skip = set()
        if run:
            skip.update(range(run.start, run.end + 1))
        if match.span:
            skip.update(range(match.span[0], match.span[1] + 1))
        new_name_words = result.new_name["raw"].split() if result.new_name else []
        result.items = " ".join(
            t.raw for i, t in enumerate(tokens)
            if i not in skip and (not is_stop(t.key) or t.key in UNITS) and t.raw not in new_name_words
        )
    return result


def parse_amount(text: str):
    run, _ = pick_amount(tokenize(text))
    return run.value if run else None
