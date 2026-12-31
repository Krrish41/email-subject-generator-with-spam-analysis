import asyncio
import json
import sys

from mcp import Client, StdioServerParameters
from mcp.client.stdio import stdio_client

from email_subjects.limits import LimitReached
from email_subjects.mcp_server import create_server

CHECKS = ["check_email_text", "compare_subject_lines", "explain_spam_rules", "score_subject_line"]


def call(server, tool, arguments=None):
    async def go():
        async with Client(server) as client:
            return await client.call_tool(tool, arguments or {})

    return asyncio.run(go())


def tool_names(server):
    async def go():
        async with Client(server) as client:
            return sorted(t.name for t in (await client.list_tools()).tools)

    return asyncio.run(go())


async def used_up(request, headers):
    raise LimitReached("All model requests for today are used up.")


def test_writer_is_offered_only_when_there_is_a_model():
    assert tool_names(create_server(None)) == CHECKS
    assert tool_names(create_server(used_up)) == [*CHECKS, "write_subject_lines"]


def test_score_is_structured_and_readable_as_text():
    result = call(create_server(None), "score_subject_line", {"subject": "Hurry, new shoes"})

    assert (result.structured_content["score"], result.structured_content["risk"]) == (20, "medium")
    assert json.loads(result.content[0].text)["findings"][0]["rule"] == "pressure"


def test_comparison_starts_with_the_lowest_score():
    result = call(create_server(None), "compare_subject_lines", {"subjects": ["Hurry", "New shoes"]})

    assert [s["subject"] for s in result.structured_content["ranking"]] == ["New shoes", "Hurry"]


def test_rule_book_names_the_limits():
    result = call(create_server(None), "explain_spam_rules").structured_content

    assert (result["medium_from"], result["high_from"]) == (20, 45)


def test_too_long_subject_is_an_error_the_model_can_read():
    result = call(create_server(None), "score_subject_line", {"subject": "x" * 301})

    assert result.is_error
    assert "300" in result.content[0].text


def test_reached_limit_is_an_error_the_model_can_read():
    result = call(create_server(used_up), "write_subject_lines", {"product": "Pottery course"})

    assert result.is_error
    assert "used up" in result.content[0].text


def test_local_server_speaks_over_standard_input_and_output():
    async def go():
        command = StdioServerParameters(command=sys.executable, args=["-m", "email_subjects.mcp_server"])
        async with Client(stdio_client(command)) as client:
            return await client.call_tool("score_subject_line", {"subject": "Hurry"})

    assert asyncio.run(go()).structured_content["score"] == 20
