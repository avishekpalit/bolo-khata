"""Tests for the speech parser.

Run with:  python -m pytest      (if pytest is installed)
     or:   python tests/test_parser.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app.parser import parse, parse_amount, match_customer  # noqa: E402

CUSTOMERS = [
    {"id": 1, "name": "Ramesh Kumar", "aliases": ["ramesh", "रमेश"], "balance": 850},
    {"id": 2, "name": "Sharma ji", "aliases": ["sharma", "sharma ji", "शर्मा"], "balance": 800},
    {"id": 3, "name": "Sunita Verma", "aliases": ["sunita", "verma", "सुनीता", "वर्मा"], "balance": 300},
    {"id": 4, "name": "Sunita Yadav", "aliases": ["sunita", "yadav", "सुनीता", "यादव"], "balance": 0},
    {"id": 5, "name": "Blue wali aunty", "aliases": ["blue wali", "ब्लू वाली"], "balance": 120},
]


def test_spoken_numbers_hinglish_and_english():
    cases = {
        "dhai sau": 250, "dedh sau": 150, "dhai hazaar": 2500, "do sau pachaas": 250, "two fifty": 250,
        "ek sau bees": 120, "saadhe teen sau": 350, "paanch sau rupaye": 500, "Rs 1,100": 1100, "₹250": 250,
        "sava sau": 125, "2 hazaar 500": 2500, "sau rupaye": 100,
    }
    for text, want in cases.items():
        assert parse_amount(text) == want, text


def test_spoken_numbers_devanagari():
    assert parse_amount("ढाई सौ") == 250
    assert parse_amount("डेढ़ सौ") == 150
    assert parse_amount("पांच सौ रुपये") == 500
    assert parse_amount("२५०") == 250


def test_credit_with_items_quantity_is_not_the_amount():
    r = parse("Ramesh bhaiya, do kilo cheeni aur ek tel, dhai sau, udhaar", CUSTOMERS)
    assert r.intent == "CREDIT"
    assert r.amount == 250
    assert r.customer["id"] == 1
    assert "cheeni" in r.items
    assert r.confidence >= 0.7


def test_credit_in_devanagari():
    r = parse("रमेश भैया दो किलो चीनी ढाई सौ उधार", CUSTOMERS)
    assert (r.intent, r.amount, r.customer["id"]) == ("CREDIT", 250, 1)


def test_payment_ne_diye_means_customer_paid():
    r = parse("Sharma ji ne paanch sau diye", CUSTOMERS)
    assert (r.intent, r.amount, r.customer["id"]) == ("PAYMENT", 500, 2)
    assert parse("शर्मा जी ने 500 दिए", CUSTOMERS).intent == "PAYMENT"


def test_questions_and_undo():
    b = parse("Ramesh ka kitna baaki hai?", CUSTOMERS)
    assert b.intent == "BALANCE" and b.customer["id"] == 1
    assert parse("रमेश का कितना बाकी है", CUSTOMERS).intent == "BALANCE"
    assert parse("Aaj kitna udhaar gaya?", CUSTOMERS).intent == "TODAY"
    assert parse("Sabse zyada kiska baaki hai", CUSTOMERS).intent == "TOP"
    assert parse("pichla wala hatao", CUSTOMERS).intent == "UNDO"


def test_same_first_name_is_ambiguous():
    r = parse("Sunita teen sau udhaar", CUSTOMERS)
    assert r.customer is None and len(r.candidates) == 2
    assert parse("Sunita Yadav teen sau udhaar", CUSTOMERS).customer["id"] == 4
    assert match_customer("yadav", CUSTOMERS).customer["id"] == 4


def test_full_name_in_hindi_is_not_ambiguous():
    # Chrome writes "Verma" as वर्मा, which reads as "varma".
    for text in ["सुनीता वर्मा 300 उधार", "Sunita Varma 300 udhaar", "सुनीता वर्मा"]:
        r = parse(text, CUSTOMERS)
        assert r.customer and r.customer["id"] == 3, text
    assert parse("सुनीता यादव 300 उधार", CUSTOMERS).customer["id"] == 4
    assert parse("सुनीता 300 उधार", CUSTOMERS).customer is None   # first name alone still asks


def test_reducing_the_debt_is_a_payment():
    for text in ["Ramesh ka udhaar 200 kam karo", "Ramesh ka 200 ghatao", "Ramesh ne 200 chuka diye",
                 "Ramesh ne 200 lauta diye", "Ramesh 200 jama karo", "Ramesh ka 200 minus karo",
                 "रमेश का उधार 200 कम करो", "रमेश ने 200 चुका दिए", "रमेश के 200 जमा करो"]:
        r = parse(text, CUSTOMERS)
        assert (r.intent, r.amount, r.customer["id"]) == ("PAYMENT", 200, 1), text


def test_misheard_number_before_hazaar_is_never_guessed():
    # "saat hazaar" sometimes comes out as "set hazar"
    assert parse("Ramesh set hazar udhar", CUSTOMERS).amount == 7000
    assert parse("रमेश सेट हजार उधार", CUSTOMERS).amount == 7000
    # A word we can't read before "hazaar": ask, don't save ₹1,000
    r = parse("Ramesh blah hazar udhar", CUSTOMERS)
    assert r.intent == "CREDIT" and r.amount is None
    # Normal phrases still work
    assert parse("Ramesh saat hazaar udhaar", CUSTOMERS).amount == 7000
    assert parse("Ramesh ka hazaar rupaye udhaar", CUSTOMERS).amount == 1000
    assert parse_amount("sau rupaye") == 100


def test_commas_and_devanagari_digits():
    assert parse_amount("रमेश ७,००० उधार") == 7000
    assert parse_amount("रमेश 7 ,000 उधार") == 7000
    assert parse_amount("1,00,000 rupaye") == 100000
    assert parse_amount("₹1,100") == 1100


def test_unknown_customer_becomes_new_name():
    r = parse("Suresh do sau udhaar", CUSTOMERS)
    assert r.customer is None
    assert r.new_name["name"] == "Suresh"
    assert r.amount == 200


def test_missing_pieces_are_never_guessed():
    no_amount = parse("Ramesh ka udhaar likho", CUSTOMERS)
    assert no_amount.intent == "CREDIT" and no_amount.amount is None
    no_type = parse("Ramesh dhai sau", CUSTOMERS)
    assert no_type.type_guessed and no_type.confidence < 0.7


def test_likh_do_is_not_the_number_two():
    r = parse("Ramesh ka dhai sau likh do", CUSTOMERS)
    assert (r.amount, r.intent) == (250, "CREDIT")


def test_yes_and_no_in_both_scripts():
    assert parse("haan", CUSTOMERS).is_yes
    assert parse("हाँ सही है", CUSTOMERS).is_yes
    assert parse("nahi", CUSTOMERS).is_no
    assert parse("नहीं", CUSTOMERS).is_no
    assert not parse("nahi", CUSTOMERS).is_yes
    for word in ["हाँ", "हां", "हा", "हाँ जी", "जी", "ओके", "Haan.", "ji", "yes"]:
        assert parse(word, CUSTOMERS).is_yes, word


if __name__ == "__main__":
    tests = [f for name, f in sorted(globals().items()) if name.startswith("test_")]
    failed = 0
    for t in tests:
        try:
            t()
            print("ok  ", t.__name__)
        except AssertionError as e:
            failed += 1
            print("FAIL", t.__name__, e)
    print(f"\n{len(tests) - failed} passed, {failed} failed")
    sys.exit(1 if failed else 0)
