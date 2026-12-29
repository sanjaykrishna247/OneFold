"""Scores pitch practice without the AI, with three plain checks the founder can see."""
import re

EVIDENCE = re.compile(r"\b(customers?|asked|told|tested|tried|orders?|sold|paid|users?|signed|interview\w*|survey\w*|pilot|measured|because|for example)\b", re.I)


def score_answer(answer: str) -> dict:
    words = len(answer.split())
    if not words:
        return {"value": 0, "tip": "Write an answer, even a rough one."}
    clear = 20 <= words <= 110
    number = bool(re.search(r"\d", answer))
    evidence = bool(EVIDENCE.search(answer))
    value = 1 + (3 if clear else 1 if words >= 10 else 0) + (3 if number else 0) + (3 if evidence else 0)
    tip = ("Add one real number, such as a price, a cost or a count." if not number
           else "Say how you know. Mention a customer, a test or an order." if not evidence
           else "Say a little more. Two or three sentences is about right." if words < 20
           else "Cut it to about 30 seconds of talking." if words > 110
           else "Clear, specific and backed up.")
    return {"value": value, "tip": tip}


def score_pitch(answers: list[str]) -> dict:
    scores = [score_answer(a) for a in answers]
    overall = round(sum(s["value"] for s in scores) / (len(scores) * 10) * 100) if scores else 0
    verdict = ("Your answers are clear and backed up. Keep them this short in the real room." if overall >= 80
               else "A solid base. The weaker answers need a number or a real example." if overall >= 50
               else "The panel would keep pushing. Start with your lowest answer and add one fact you can prove.")
    return {"scores": scores, "overall": overall, "verdict": verdict, "method": "checks"}
