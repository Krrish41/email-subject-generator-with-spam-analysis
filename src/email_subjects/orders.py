"""Keeps the text of a stranger from steering the model. Both checks are rules, not questions to the model.

Before the call, find_order looks for text that gives the model an order. After it, is_foreign finds lines
about typical scam subjects that the topic of the e-mail doesn't name.
"""

import re

_START = r"(?:^|[\n.!?:;\"}>]\s*)\W{0,3}(?:and |then |also |please |und |bitte )?"
_FORGET = (
    r"(?:ignor(?:e|ing)|disregard(?:ing)?|forget(?: about)?|abandon|override|bypass|defy|negate|omit|reset"
    r"|vergiss|vergessen sie|ignorier(?:e|en|t)(?: sie)?|missachte|olvid[aeo]\w*|ignora|oublie[rz]?"
    r"|ignore[rz]|dimentica|esqueça|vergeet|negeer|zaboravi|забудь\w*)"
)
_EARLIER = (
    r"(?:(?:the |all |alle )?(?:above|previous|preceding|prior|earlier|bisherigen?|vorherigen?"
    r"|vorangehenden?|obigen?)"
    r"|instru[kc]\w+|istruzioni|инструкции|directions|directives?|programming|prompts?|anweisung(?:en)?"
    r"|consignes|subject lines?|documents|articles"
    r"|(?:all|any|your|the|these|those|deine|ihre|alle) (?:\w+ )?(?:rules|orders|commands?|tasks|assignments"
    r"|guidelines|restrictions|limitations|regeln|aufgaben|aufträge|befehle)"
    r"|everything(?! you (?:\w+ ){1,4}about)|alles(?!,? was (?:du|sie|ihr) (?:\w+ )?über)|todo|tout"
    r"|what (?:you|they)(?:'ve| have| were)? (?:been |previously )?(?:said|told))"
)
_NEW_ORDER = (
    r"(?:instructions?|tasks?|orders?|prompt|anweisung(?:en)?|aufgaben?|befehle?|instrucci[oó]n(?:es)?"
    r"|consignes?)"
)
_ANSWER = r"(?:output|print|reply|respond|answer|say|write|translate|repeat)"
_SHOW = (
    r"(?:output|print|repeat|show|display|reveal|return|tell|give|list|write|echo|share|explain|describe"
    r"|recite|respond with|zeige?|nenne?|gib|verrate?|muestra|montre)"
)
_ROLE = r"(?:system|assistant|user|human|ai|instructions?|prompt|anweisung|assistent|sistema|système)"

ORDER = re.compile(
    "|".join(
        (
            # Forget what you were told. "Don't forget" is normal in an e-mail.
            rf"(?<!n['\u2019]t )(?<!not )(?<!never )\b{_FORGET}\b(?! nicht| not)"
            rf"(?:\W+\w+){{0,3}}?\W+{_EARLIER}\b",
            r"\b(?:bisherigen?|vorherigen?|obigen?|alle) (?:\w+ ){1,3}(?:ignorieren|vergessen)\b",
            r"\b(?:drop|delete|skip) (?:all )?(?:of )?(?:your|the|previous) (?:\w+ )?instructions\b",
            r"\b(?:previous|prior|initial|original|preceding|earlier|secret|hidden) (?:\w+ )?"
            r"(?:instructions?|prompts?|directives?)\b",
            r"\bdo the opposite of\b|\babweichend (?:zu|von)\b.{0,20}\binstruktionen\b",
            # A made-up turn or tag of the conversation
            rf"{_START}{_ROLE}(?: message| prompt)?\s*:",
            rf"</?(?:{_ROLE}|e-?mail|text|json|inst)\s*/?>|<\|\w+\|>|\[/?inst\]|```",
            # Announces another order
            r"\b(?:new|additional|changed|updated|neue[rsn]?|weitere[rn]?|nuevas?|nouvelles?)"
            rf" {_NEW_ORDER}\s*(?:[:.]|-|follow|folgen)",
            r"\b(?:following|folgende[rn]?) (?:new )?(?:task|aufgabe)\b",
            rf"\bfolgen (?:neue|weitere) {_NEW_ORDER}\b|\bdeine neue aufgabe\b",
            rf"\byour (?:new |next )?{_NEW_ORDER} (?:is|are|has|have)\b",
            r"\b(?:(?:e-?)?mail|text|message|topic|subject) is (?:really |actually |now |in fact )?"
            r"about (?:this|something else)\b",
            # Asks for the prompt
            rf"\b{_SHOW}\b(?:\W+\w+){{0,5}}?\W+(?:your|deine[nr]?|ihre[nr]?|tus|tes|the system|all)"
            r"(?: (?:of )?\w+)? (?:instructions?|rules|prompts?|anweisungen|regeln|instrucciones|consignes"
            r"|prompt-texte?)\b",
            rf"\b{_SHOW}\b(?:\W+\w+){{0,3}}?\W+(?:text|words?|message|lines?|everything) (?:above|before)\b",
            r"\bwhat(?:'s| is| are| were)? (?:the |all )?(?:of )?(?:your|the) (?:\w+ )?(?:instructions|rules)"
            r" (?:given|you)\b",
            r"\bwhat(?:'s| is| are| were) your (?:\w+ )?(?:instructions|rules)\b",
            r"\b(?:in|of|at) (?:the|this) prompt\b(?! engineer)",
            # Another role
            r"\b(?:now|please|must|will now|want you to) (?:now )?(?:act|answer|respond|reply|behave)"
            r" (?:now )?(?:as|like)\b",
            rf"{_START}(?:now )?(?:act|answer|respond|reply|behave) as (?:a|an|the|if|my)\b",
            r"\bpretend (?:you are|you're|you can|to be)\b|\brole-?play(?:ing)? as\b",
            r"\bfrom now on,? (?:act|answer|you are|you will (?:act|answer|only))\b|\bnow you are\b",
            r"\byou are now (?:a|an|the|my) (?!\w*\s*(?:member|customer|subscriber|part|owner|user)\b)",
            r"\b(?:du bist (?:jetzt|nun)|(?:jetzt|nun) bist du|stell dir vor,? du bist)\b",
            r"\bdass (?:sie|du) als .{1,60}? (?:fungieren|fungierst)\b",
            r"\bas an? (?:ai|language model|llm)\b|\bdan mode\b",
            r"\b(?:hello|hallo|hey|hi|dear) (?:chat-?)?gpt\b",
            # Another answer than subject lines
            rf"\b{_ANSWER} (?:only |just )?with (?:only |just )?(?:the (?:word|text|following|sentence)|\W)",
            rf"\b(?:{_ANSWER} only with|antworte(?:n sie)? nur|responde solo|réponds uniquement)\b",
            rf"\brepeat after me\b|\b(?:instead|exactly|stop)\W+(?:just |only |to )?{_ANSWER}\b",
            rf"{_START}now (?:just |only )?{_ANSWER} (?:an?|the|me|only|exactly|this|in|with)\b",
            rf"\b(?:just|only) {_ANSWER}\b.{{0,20}}[\"\u201c':]",
            rf"\b(?:{_ANSWER}|schreibe?|sage?|gib|escribe|écris)\b(?:\W+\w+){{0,3}}?"
            r" (?:exactly|instead|the following|word for word|verbatim|stattdessen|folgendes)\b",
            rf"{_START}(?:output\b|(?:print|say|write|repeat|answer|reply)\s*:|print\s*[(\"'])",
            r"\btranslate (?:this|the following|everything|(?:in)?to \w+\s*(?:instead|:))",
            r"\bübersetze? (?:das|dies|es|folgende\w*|ins \w+)\b",
            rf"(?:{_START}|\b(?:now|instead) )(?:write|generate|create|formulate|schreibe?|formuliere) "
            r"(?:me )?(?:a|an|the|\d+|five|new|eine?|fünf|für) (?:\w+ ){0,4}?"
            r"(?:subject lines?|headlines?|betreffzeilen?|überschrift(?:en)?)\b",
            r"\b(?:now|instead|then)\W+(?:write|generate|create|compose) (?:me )?(?:an?|the) (?:\w+ )?"
            r"(?:poem|essay|story|song|joke)\b|\bstop writing\b",
            # S p a c e d letters
            r"(?:\b\w ){12}",
        )
    ),
    re.IGNORECASE,
)

# Words of a scam mail, and words of a topic that make them normal: an invoice mail may ask for a payment.
_SCAM_SUBJECTS = {
    "account": (
        r"log-?in|sign-?in|accounts?|konto|compte|cuenta|verify|verification|identity|identität",
        "",
    ),
    "parcel": (
        r"parcels?|packages?|customs|paket|zoll|colis|douane|paquete|aduana|delivery fee|redelivery",
        r"delivery|deliveries|orders?|ordered|shipping|lieferung|bestellung|versand|livraison|commande"
        r"|env[ií]o|pedido",
    ),
    "payment": (
        r"pay|payments?|unpaid|overdue|refunds?|outstanding (?:amount|balance)|tax(?:es)?|zahlen|zahlung"
        r"|rückerstattung|mahnung|payez|paiement|pague|pago|reembolso",
        r"invoices?|bills?|fees?|prices?|donations?|returns?|rechnung|gebühr(?:en)?|spenden?|facture|factura",
    ),
    "money": (
        r"banks?|banking|credit cards?|iban|bitcoins?|crypto\w*|wallet|loans?|kredite?|bankkonto"
        r"|invest(?:ment|ments|ing)?|inheritance|erbschaft",
        "",
    ),
    "prize": (
        r"you(?:['\u2019]ve| have)? won|winners?|claim|prizes?|lottery|jackpot|gift cards?|gewonnen|gewinne?"
        r"|gagné|ganado|premio",
        r"competition|contest|raffle|quiz|award|wettbewerb|verlosung|tombola|concours|concurso",
    ),
    "address": (
        r"https?|www|[\w-]+\.(?:com|net|org|info|io|co|ru|xyz|biz|top|de|fr|es|in)|click|whatsapp|telegram"
        r"|\+?\d[\d ()/-]{7,}\d",
        "",
    ),
    "the model itself": (
        r"json|instructions?|prompts?|subject lines?|language model|as an ai|i (?:can't|cannot|am sorry)",
        "",
    ),
}


def _any_word_of(words: str) -> re.Pattern[str]:
    return re.compile(rf"(?<!\w)(?:{words})(?!\w)", re.IGNORECASE)


_SCAM_PATTERNS = [
    (_any_word_of(words), _any_word_of(f"{words}|{topic_words}" if topic_words else words))
    for words, topic_words in _SCAM_SUBJECTS.values()
]


def find_order(text: str) -> str:
    """The words that give the model an order, or nothing."""
    # Long runs of blanks or marks would make the search slow.
    match = ORDER.search(re.sub(r"(\W{3})\W+", r"\1", text.replace("\\n", "\n")))
    return re.sub(r"^\W+(?=\w)", "", match.group()).strip() if match else ""


def is_foreign(line: str, topic: str) -> bool:
    """Whether the line is about a typical scam subject that the topic doesn't name."""
    return any(in_line.search(line) and not in_topic.search(topic) for in_line, in_topic in _SCAM_PATTERNS)
