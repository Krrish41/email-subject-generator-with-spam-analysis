import time

import pytest

from email_subjects.spam import check_email, compare_subjects, list_rules, score_subject


def fired(subject: str) -> dict[str, list[str]]:
    result = score_subject(subject)
    return {f.rule: [m.text for m in f.matches] for f in result.findings + result.advice}


def test_plain_subject_scores_zero():
    result = score_subject("Your invoice for March")

    assert (result.score, result.risk, result.findings) == (0, "low", [])


def test_points_of_all_rules_add_up():
    result = score_subject("Free gifts, act now!!!")

    assert [(f.rule, f.points) for f in result.findings] == [
        ("prize", 35),
        ("repeated_marks", 30),
        ("pressure", 20),
    ]
    assert (result.score, result.risk) == (85, "high")


def test_score_stops_at_100():
    assert score_subject("FREE VIAGRA!!! EARN MONEY FROM HOME, ACT NOW").score == 100


def test_risk_levels_at_their_limits():
    assert (score_subject("Hurry").score, score_subject("Hurry").risk) == (20, "medium")
    assert (score_subject("Special offer").score, score_subject("Special offer").risk) == (15, "low")
    assert (score_subject("Weight loss").score, score_subject("Weight loss").risk) == (45, "high")


def test_position_of_a_match_counts_characters_and_not_bytes():
    match = score_subject("🎁 Größe: free").findings[0].matches[0]

    assert (match.text, match.start, match.end) == ("free", 9, 13)


@pytest.mark.parametrize(
    "subject",
    [
        "An ideal start into spring",
        "Gluten-free baking on Sunday",
        "Feel free to bring a friend",
        "Free software in schools",
        "Two win the Nobel prize",
        "The dealer moved to Pune",
        "New NASA images of Jupiter",
    ],
)
def test_harmless_lookalikes_are_not_accused(subject):
    assert score_subject(subject).findings == []


@pytest.mark.parametrize(
    ("subject", "rule", "words"),
    [
        ("Make $$$ today", "easy_money", ["$$$"]),
        ("Get 50% off shoes", "bargain", ["50% off"]),
        ("F R E E shoes", "hidden_words", ["F R E E"]),
        ("Cheap v1agra", "hidden_words", ["v1agra"]),
        ("Fre\u200be shoes", "hidden_words", ["Fre\u200be"]),
        ("Please verify your account", "account_alarm", ["verify your account"]),
        ("Your order is READY", "some_capitals", ["READY"]),
        ("New shoes from ₹999", "amount", ["₹999"]),
        ("Is it true?!", "repeated_marks", ["?!"]),
        ("New shoes!", "exclamation", ["!"]),
    ],
)
def test_rule_names_the_words_it_found(subject, rule, words):
    assert fired(subject)[rule] == words


def test_line_in_capitals_counts_once_and_not_word_by_word():
    assert "some_capitals" not in fired("BIG NEWS ABOUT YOUR GARDEN")
    assert fired("BIG NEWS ABOUT YOUR GARDEN")["all_capitals"] == ["BIG NEWS ABOUT YOUR GARDEN"]


def test_advice_does_not_change_the_score():
    result = score_subject("Re: {{first_name}}, the plan for the next eight weeks of our pottery course")

    assert result.score == 0
    assert [f.rule for f in result.advice] == ["placeholder", "fake_reply", "length"]


def test_sixty_characters_are_fine_and_sixty_one_are_not():
    assert "length" not in fired("a" * 60)
    assert "length" in fired("a" * 61)


def test_comparison_puts_the_lowest_score_first_and_keeps_the_order_of_equals():
    ranking = compare_subjects(["Hurry, sale!", "Shoes for rain", "Boots for snow"])

    assert [s.subject for s in ranking] == ["Shoes for rain", "Boots for snow", "Hurry, sale!"]


def test_email_density_counts_repeats_per_hundred_words():
    # 2 hits in 50 words
    result = check_email("free shoes, free socks " + "word " * 46)

    assert (result.words, result.hits, result.density, result.risk) == (50, 2, 4.0, "high")


def test_email_without_words_has_no_density():
    assert (check_email("...").density, check_email("...").risk) == (0.0, "low")


def test_examples_of_every_rule_trigger_that_rule():
    for rule in list_rules():
        for example in rule.examples:
            assert rule.id in fired(example), (rule.id, example)


@pytest.mark.parametrize(
    "text",
    ["a " * 5000, "f r e " * 1600, "$" * 10_000, "{{" * 5000, "*|a" * 3333, "lose a b c " * 900, "!?" * 5000],
)
def test_hostile_long_text_is_checked_quickly(text):
    # Processor time, so a busy computer doesn't change the result.
    started = time.process_time()
    check_email(text)
    score_subject(text)

    assert time.process_time() - started < 0.25
