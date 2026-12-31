"""Scores how spammy a subject line or an e-mail text looks. Rules only: no model, no network."""

import re
from collections.abc import Callable, Iterable
from typing import Literal

from pydantic import BaseModel, Field

MAX_SUBJECT_LENGTH = 300
MAX_EMAIL_LENGTH = 10_000
MEDIUM_FROM = 20
HIGH_FROM = 45

NOTE = (
    "A rule of thumb about wording. Gmail, Outlook and other providers also judge the sender, "
    "the links and how readers react, and they don't publish their rules."
)

Risk = Literal["low", "medium", "high"]
Span = tuple[int, int]


class Match(BaseModel):
    text: str
    start: int = Field(description="Position of the first character, counted from 0 in Unicode characters.")
    end: int = Field(description="Position after the last character.")


class Finding(BaseModel):
    rule: str
    title: str
    points: int = Field(description="What this rule adds to the score. 0 means advice only.")
    matches: list[Match]
    why: str
    fix: str


class SubjectScore(BaseModel):
    subject: str
    score: int = Field(description="0 (nothing found) to 100.")
    risk: Risk
    findings: list[Finding] = Field(description="Rules that added points, the heaviest first.")
    advice: list[Finding] = Field(description="Hints that don't change the score.")


class EmailCheck(BaseModel):
    words: int
    hits: int = Field(description="How many trigger phrases the text contains, repeats included.")
    density: float = Field(description="Trigger phrases per 100 words.")
    risk: Risk
    findings: list[Finding] = Field(description="Points are 0 here, because the density decides.")


class Rule(BaseModel):
    id: str
    title: str
    points: int
    why: str
    fix: str
    examples: list[str]


class _Rule:
    def __init__(self, rule: Rule, find: Callable[[str], Iterable[Span]], is_phrase: bool = False):
        self.rule = rule
        self.find = find
        self.is_phrase = is_phrase

    def check(self, text: str) -> Finding | None:
        spans = sorted(set(self.find(text)))
        if not spans:
            return None
        return Finding(
            rule=self.rule.id,
            title=self.rule.title,
            points=self.rule.points,
            matches=[Match(text=text[start:end], start=start, end=end) for start, end in spans],
            why=self.rule.why,
            fix=self.rule.fix,
        )


def _phrases(*patterns: str) -> Callable[[str], Iterable[Span]]:
    # Lookarounds instead of \b, because \b never matches next to "$" or "%".
    compiled = re.compile(rf"(?<!\w)(?:{'|'.join(patterns)})(?!\w)", re.IGNORECASE)
    return lambda text: [m.span() for m in compiled.finditer(text)]


def _pattern(pattern: str) -> Callable[[str], Iterable[Span]]:
    compiled = re.compile(pattern)
    return lambda text: [m.span() for m in compiled.finditer(text)]


_WORD = re.compile(r"[^\W\d_]+(?:['\u2019][^\W\d_]+)*")


def _is_shouted(text: str) -> bool:
    letters = [c for c in text if c.isalpha()]
    return len(letters) >= 10 and sum(c.isupper() for c in letters) / len(letters) >= 0.7


def _all_capitals(text: str) -> list[Span]:
    return [(0, len(text))] if _is_shouted(text) else []


def _some_capitals(text: str) -> list[Span]:
    if _is_shouted(text):
        return []
    # Five letters and more: most abbreviations (NASA, HTML, JSON) are shorter.
    return [m.span() for m in _WORD.finditer(text) if len(m.group()) >= 5 and m.group().isupper()]


def _too_long(text: str) -> list[Span]:
    return [(60, len(text))] if len(text) > 60 else []


_RULES = [
    _Rule(
        Rule(
            id="medicine",
            title="Medicine and body promises",
            points=45,
            why="Pills, weight loss and enlargement are among the oldest topics of junk mail.",
            fix="If you really sell health products, name the product and leave the promise out.",
            examples=["viagra", "weight loss", "lose 10 pounds"],
        ),
        _phrases(
            r"viagra",
            r"cialis",
            r"hgh",
            r"(?:online )?pharmac(?:y|ies)",
            r"prescriptions?",
            r"weight[- ]loss",
            r"(?:lose|losing|shed) (?:\w+ ){0,3}(?:weight|pounds|lbs|inches|kilos)",
            r"burn fat",
            r"diet pills?",
            r"enlarge(?:ment)?",
            r"enhancement",
            r"herbal",
            r"anti-?aging",
            r"years younger",
            r"miracle",
            r"hair loss",
        ),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="adult",
            title="Adult content",
            points=45,
            why="Words from adult advertising are treated as junk almost everywhere.",
            fix="Use another word if yours has a harmless meaning.",
            examples=["xxx", "hot singles", "webcam"],
        ),
        _phrases(
            r"xxx",
            r"porn\w*",
            r"sex",
            r"sexy",
            r"nude",
            r"adults? only",
            r"adult (?:sites?|movies|photos|videos)",
            r"hot(?:test)? (?:girls|singles|teens|babes)",
            r"singles",
            r"webcams?",
            r"cam (?:girls|sluts)",
            r"horny",
        ),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="easy_money",
            title="Easy money",
            points=40,
            why="Income without work is the classic promise of scams.",
            fix="Say what the reader really gets, with a number you can prove.",
            examples=["earn money", "work from home", "$$$"],
        ),
        _phrases(
            r"(?:earn|make|making|get) (?:\w+ ){0,3}(?:money|cash|income|\$[\d,.]+k?)",
            r"extra (?:income|cash|money)",
            r"cash bonus",
            r"easy money",
            r"get paid",
            r"financial(?:ly)? (?:freedom|free|independen\w+)",
            r"(?:work|working|business|job)s? (?:from|at) home",
            r"home[- ]based business",
            r"be your own boss",
            r"double your \w+",
            r"millionaires?",
            r"get rich",
            r"retire early",
            r"\${2,}",
            r"passive income",
            r"commissions?",
            r"undervalued",
            r"stock picks?",
            r"investments?",
        ),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="loans",
            title="Loans, debt and insurance offers",
            points=35,
            why="Loan and insurance offers make up a large part of junk mail.",
            fix="Name your company and the customer's own matter, such as the contract or the date.",
            examples=["mortgage", "credit card", "pre-approved"],
        ),
        _phrases(
            r"mortgages?",
            r"refinanc\w+",
            r"loans?",
            r"debts?",
            r"credit cards?",
            r"(?:bad|your) credit",
            r"(?:pre-?)?approved",
            r"(?:life|health|car|auto) insurance",
            r"insurance quotes?",
            r"(?:auto|car|extended) warrant(?:y|ies)",
            r"(?:low|lower|lowest|best) (?:\w+ )?rates?",
            r"interest rates?",
        ),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="prize",
            title="Prizes and winners",
            points=35,
            why="A prize nobody asked for is a well-known trick.",
            fix="Only write it if the reader took part, and name the competition.",
            examples=["winner", "congratulations", "claim your"],
        ),
        _phrases(
            r"winners?",
            r"you(?:['\u2019]ve| have)? won",
            r"congratulations",
            r"(?<!nobel )prizes?",
            r"lottery",
            r"jackpot",
            r"claim (?:your|a)",
            r"(?:been|are|were) (?:selected|chosen)",
            r"gift cards?",
            r"free gifts?",
            r"casino",
        ),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="account_alarm",
            title="Alarm about an account",
            points=35,
            why="Fake security alarms are how phishing mails get clicked.",
            fix="Name your service and the event, and don't threaten.",
            examples=["verify your account", "account suspended"],
        ),
        _phrases(
            r"(?:verify|confirm|update|validate) your (?:\w+ )?(?:account|identity|password|details)",
            r"account (?:\w+ ){0,2}(?:suspended|locked|limited|closed|on hold)",
            r"unusual (?:sign-?in|activity)",
            r"password (?:\w+ )?expires?",
        ),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="no_risk",
            title="Too good to be true",
            points=30,
            why="Promises without any risk or cost sound like a trap.",
            fix="Move the terms into the e-mail and say what they are.",
            examples=["risk-free", "guaranteed", "no obligation"],
        ),
        _phrases(
            r"risk[- ]free",
            r"no (?:risk|cost|obligation|fees?|strings|catch|credit check|investment)",
            r"(?:100% )?guarantee[ds]?",
            r"money[- ]back",
            r"satisfaction guaranteed",
            r"100%",
            r"not spam",
            r"(?:this|it) works",
            r"amazing",
            r"incredible",
            r"unbelievable",
            r"breakthrough",
            r"secrets?",
        ),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="free",
            title="The word “free”",
            points=30,
            why="It is one of the most frequent words in junk mail, although shops use it as well.",
            fix="Name what the reader gets: “Shipping is on us this week”.",
            examples=["free", "free trial"],
        ),
        # "gluten-free", "feel free" and "free software" have nothing to do with a giveaway.
        _phrases(r"(?<!-)(?<!feel )(?<!risk )free(?! gifts?\b)(?! (?:software|time|speech|press|market)\b)"),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="pressure",
            title="Time pressure",
            points=20,
            why="Hurry is used to keep readers from thinking.",
            fix="Give the real date: “Sale ends Sunday, 8 pm”.",
            examples=["act now", "urgent", "last chance"],
        ),
        _phrases(
            r"act (?:now|fast|today|immediately)",
            r"urgent(?:ly)?",
            r"limited[- ]time",
            r"last chance",
            r"hurry",
            r"(?:don['\u2019]?t|do not) (?:miss|wait|delay)(?: out)?",
            r"today only",
            r"final (?:notice|hours|call)",
            r"while supplies last",
            r"immediate(?:ly)?",
            r"instant(?:ly)?",
            r"expir(?:es|ing) (?:today|soon|tonight)",
            r"before it['\u2019]?s too late",
            r"(?:response|reply) (?:needed|required)",
            r"once in a lifetime",
        ),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="order",
            title="Commands to click or buy",
            points=20,
            why="“Click here” says nothing about the e-mail, so junk mail can use it for everything.",
            fix="Say what waits behind the click.",
            examples=["click here", "order now", "buy now"],
        ),
        _phrases(
            r"click (?:here|now|below)",
            r"(?:order|buy|call|apply|join|sign up|subscribe) (?:now|today)",
            r"open (?:now|immediately|this)",
            r"see for yourself",
            r"check this out",
            r"visit our",
        ),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="bargain",
            title="Price advertising",
            points=15,
            why="Normal in a shop's newsletter, and just as normal in junk mail. One such word is fine.",
            fix="Keep one price fact and drop the adjectives.",
            examples=["50% off", "lowest price", "special offer"],
        ),
        _phrases(
            r"\d{1,3} ?% (?:off|discount)",
            r"discounts?",
            r"(?:lowest|best|low|unbeatable) (?:prices?|costs?)",
            r"cheap(?:est)?",
            r"special (?:offer|promotion|deal)s?",
            r"offers?",
            r"deals?",
            r"save (?:up to |an extra )?(?:\$?\d[\d,.]*%?|big|money)",
            r"bargains?",
            r"wholesale",
            r"clearance",
            r"promotions?",
            r"half[- ]price",
        ),
        is_phrase=True,
    ),
    _Rule(
        Rule(
            id="all_capitals",
            title="Written in capitals",
            points=30,
            why="A line in capitals reads like shouting.",
            fix="Use normal upper and lower case.",
            examples=["BIG NEWS FOR YOU"],
        ),
        _all_capitals,
    ),
    _Rule(
        Rule(
            id="some_capitals",
            title="Single words in capitals",
            points=10,
            why="Capitals in the middle of a line are a common way to shout one word.",
            fix="Write the word normally. Put the important word first instead.",
            examples=["Your order is READY"],
        ),
        _some_capitals,
    ),
    _Rule(
        Rule(
            id="exclamation",
            title="Exclamation mark",
            points=15,
            why="It is far more common in junk mail than in normal mail.",
            fix="End the line without it.",
            examples=["New stock is here!"],
        ),
        _pattern(r"(?<![!?])!(?![!?])"),
    ),
    _Rule(
        Rule(
            id="repeated_marks",
            title="Several marks in a row",
            points=30,
            why="“!!!” and “?!” are hardly ever used in serious mail.",
            fix="Use one mark or none.",
            examples=["Open this!!!", "Really?!"],
        ),
        _pattern(r"[!?]*![!?]+|\?+![!?]*|\?{3,}|\*{2,}"),
    ),
    _Rule(
        Rule(
            id="amount",
            title="Amount of money",
            points=10,
            why="Sums in the subject are typical for offers and for fraud.",
            fix="Fine for an invoice or a clear price. Otherwise move it into the text.",
            examples=["$500", "₹999"],
        ),
        _pattern(r"[$€£₹] ?\d[\d,.]*"),
    ),
    _Rule(
        Rule(
            id="hidden_words",
            title="Disguised words",
            points=45,
            why="Splitting or masking a word is a way around filters, and filters know it.",
            fix="Write the word normally or choose another one.",
            examples=["F R E E", "v1agra", "fr*e"],
        ),
        _phrases(
            r"f[\W_]{1,2}r[\W_]{1,2}e[\W_]{1,2}e",
            r"fr[*.\-_0-9]+e?e?",
            r"v[i1l!|]agr[a@]",
            r"\w*[\u200b-\u200d\u2060]\w*",
            r"(?:[a-z][ .\-_*]){4,}[a-z]",
        ),
    ),
    _Rule(
        Rule(
            id="placeholder",
            title="Placeholder not filled in",
            points=0,
            why="Readers would see the raw code instead of their name.",
            fix="Fill it in, or test the e-mail with your sending tool.",
            examples=["{{first_name}}", "[Name]"],
        ),
        # Limited lengths, or thousands of open braces would each be searched to the end of the text.
        _pattern(
            r"\{\{[^{}]{1,80}\}\}|\*\|[^|]{1,80}\|\*|%%\w{1,80}%%|(?i:\[(?:first ?|last ?|your ?)?name\])"
        ),
    ),
    _Rule(
        Rule(
            id="fake_reply",
            title="Looks like a reply",
            points=0,
            why="“Re:” on a first e-mail pretends that there was a conversation.",
            fix="Keep it only if you really answer or forward something.",
            examples=["Re: your order", "Fwd: news"],
        ),
        _pattern(r"^\s*(?i:re|fwd?|aw|wg)\s*:"),
    ),
    _Rule(
        Rule(
            id="length",
            title="Longer than 60 characters",
            points=0,
            why="Inbox lists cut long subjects, on phones first. Mailchimp advises 60 characters at most.",
            fix="Put the important words at the beginning.",
            examples=[],
        ),
        _too_long,
    ),
]


def _risk(value: float, medium_from: float, high_from: float) -> Risk:
    if value >= high_from:
        return "high"
    return "medium" if value >= medium_from else "low"


def list_rules() -> list[Rule]:
    return [r.rule for r in _RULES]


def score_subject(subject: str) -> SubjectScore:
    found = [finding for r in _RULES if (finding := r.check(subject))]
    findings = sorted((f for f in found if f.points), key=lambda f: -f.points)
    score = min(100, sum(f.points for f in findings))
    return SubjectScore(
        subject=subject,
        score=score,
        risk=_risk(score, MEDIUM_FROM, HIGH_FROM),
        findings=findings,
        advice=[f for f in found if not f.points],
    )


def compare_subjects(subjects: list[str]) -> list[SubjectScore]:
    return sorted((score_subject(s) for s in subjects), key=lambda s: s.score)


def check_email(text: str) -> EmailCheck:
    words = len(re.findall(r"\w+", text))
    findings = [f.model_copy(update={"points": 0}) for r in _RULES if r.is_phrase and (f := r.check(text))]
    hits = sum(len(f.matches) for f in findings)
    density = round(100 * hits / words, 1) if words else 0.0
    return EmailCheck(
        words=words, hits=hits, density=density, risk=_risk(density, 2.0, 3.0), findings=findings
    )
