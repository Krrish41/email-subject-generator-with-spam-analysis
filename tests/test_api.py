import httpx
import pytest
from fastapi.testclient import TestClient

from email_subjects import api
from email_subjects.limits import DailyLimit, MemoryCounter

INITIALIZE = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": "test", "version": "1"},
    },
}
MCP_HEADERS = {"accept": "application/json, text/event-stream"}


class FakeGranite:
    name = "Fake"
    model = "granite-test"

    async def complete(self, client, messages):
        return "Clay on Tuesdays\nYour first bowl"


class BrokenCounter:
    async def add(self, key):
        raise httpx.ConnectError("refused")


def small_limit(counter=None, per_visitor=2, in_total=3):
    return DailyLimit(
        counter or MemoryCounter(), per_visitor, per_mcp_address=5, in_total=in_total, secret="s"
    )


@pytest.fixture(scope="module")
def client():
    with TestClient(api.app, base_url="http://localhost:8000") as c:
        yield c


@pytest.fixture
def granite(monkeypatch):
    monkeypatch.setattr(api, "providers", [FakeGranite()])
    monkeypatch.setattr(api, "limit", small_limit())


def test_score_returns_rule_points_and_position(client):
    answer = client.post("/api/score", json={"subject": "Hurry, new shoes"}).json()

    assert (answer["score"], answer["risk"]) == (20, "medium")
    assert answer["findings"][0]["matches"] == [{"text": "Hurry", "start": 0, "end": 5}]


def test_compare_sorts_by_score(client):
    answer = client.post("/api/compare", json={"subjects": ["Hurry", "New shoes"]}).json()

    assert [s["subject"] for s in answer["ranking"]] == ["New shoes", "Hurry"]


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/api/score", {}),
        ("/api/score", {"subject": ""}),
        ("/api/score", {"subject": "x" * 301}),
        ("/api/score", {"subject": 5}),
        ("/api/compare", {"subjects": ["only one"]}),
        ("/api/compare", {"subjects": ["x"] * 21}),
        ("/api/check-email", {"text": "x" * 10_001}),
        ("/api/write", {"product": "ab"}),
        ("/api/write", {"product": "Shoes", "tone": "angry"}),
    ],
)
def test_wrong_input_is_refused(client, path, body):
    assert client.post(path, json=body).status_code == 422


def test_body_over_64_kb_is_refused_before_it_is_read(client):
    assert client.post("/api/score", json={"subject": "x" * 70_000}).status_code == 413


def test_writer_answers_with_scored_lines(client, granite):
    answer = client.post("/api/write", json={"product": "Pottery course", "email_text": "Join us"}).json()

    assert [s["subject"] for s in answer["subjects"]] == ["Clay on Tuesdays", "Your first bowl"]
    assert answer["model"] == "granite-test"
    assert answer["email_check"]["words"] == 2


def test_without_a_model_the_writer_says_so_and_the_check_works(client, monkeypatch):
    monkeypatch.setattr(api, "providers", [])

    assert client.post("/api/write", json={"product": "Pottery course"}).status_code == 503
    assert client.get("/api/status").json() == {"writer_available": False, "models": []}
    assert client.post("/api/score", json={"subject": "Hello"}).status_code == 200


def test_third_request_of_a_visitor_with_two_a_day_is_refused(client, granite):
    codes = [client.post("/api/write", json={"product": "Pottery course"}).status_code for _ in range(3)]

    assert codes == [200, 200, 429]


def test_total_limit_holds_for_new_visitors(client, monkeypatch):
    monkeypatch.setattr(api, "providers", [FakeGranite()])
    monkeypatch.setattr(api, "limit", small_limit(per_visitor=9, in_total=1))

    codes = [client.post("/api/write", json={"product": "Pottery course"}).status_code for _ in range(2)]

    assert codes == [200, 429]


def test_model_is_not_called_when_the_counter_is_down(client, monkeypatch):
    monkeypatch.setattr(api, "providers", [FakeGranite()])
    monkeypatch.setattr(api, "limit", small_limit(BrokenCounter()))

    assert client.post("/api/write", json={"product": "Pottery course"}).status_code == 503


def test_visitor_cannot_get_a_new_limit_with_a_faked_address(client, granite):
    codes = [
        client.post(
            "/api/write", json={"product": "Pottery"}, headers={"x-real-ip": f"1.1.1.{n}"}
        ).status_code
        for n in range(3)
    ]

    assert codes == [200, 200, 429]


def test_unknown_page_is_html_and_unknown_api_path_is_json(client):
    page = client.get("/nothing-here")
    path = client.get("/api/nothing-here")

    assert (page.status_code, path.status_code) == (404, 404)
    assert "This page doesn't exist" in page.text
    assert path.json() == {"detail": "Not Found"}


def test_mcp_answers_without_a_session(client):
    answer = client.post("/mcp", json=INITIALIZE, headers=MCP_HEADERS)

    assert answer.json()["result"]["serverInfo"]["name"] == "email-subject-generator"
    assert "mcp-session-id" not in answer.headers


def test_mcp_refuses_a_foreign_host_and_a_foreign_website(client):
    foreign_host = client.post("/mcp", json=INITIALIZE, headers={**MCP_HEADERS, "host": "evil.example"})
    foreign_site = client.post(
        "/mcp", json=INITIALIZE, headers={**MCP_HEADERS, "origin": "https://evil.example"}
    )

    assert (foreign_host.status_code, foreign_site.status_code) == (421, 403)
