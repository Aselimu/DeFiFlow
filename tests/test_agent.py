"""The agent loop, run through the real Anthropic SDK with a scripted HTTP transport. No live model."""
import json
from copy import deepcopy
from unittest import TestCase
from unittest.mock import patch

import anthropic
import httpx
from fastapi.testclient import TestClient

from backend import agent, main
from backend.agents import configured_agents
from test_playground import fixture

BUDGET = {"repay_usd": 160, "add_avax": 20}


def use(name, data):
    return {"type": "tool_use", "id": f"toolu_{name}", "name": name, "input": data}


def say(text):
    return {"type": "text", "text": text}


class Scripted:
    """Stands in for agents.Claude and answers each request with the next scripted reply."""
    model = "claude-opus-5-5"

    def __init__(self, *replies):
        self.calls, self.replies = [], list(replies)
        self.client = anthropic.AsyncAnthropic(
            api_key="local-test", base_url="https://api.anthropic.com", max_retries=0,
            http_client=httpx.AsyncClient(transport=httpx.MockTransport(self.reply)))

    def reply(self, request):
        self.calls.append(json.loads(request.content))
        content = self.replies.pop(0)
        if isinstance(content, int):
            return httpx.Response(content, json={"type": "error", "error": {"type": "x", "message": "secret detail"}})
        if isinstance(content, str):
            content, stop = [], content
        else:
            stop = "tool_use" if any(b["type"] == "tool_use" for b in content) else "end_turn"
        return httpx.Response(200, json={
            "id": "msg_test", "type": "message", "role": "assistant", "model": self.model, "content": content,
            "stop_reason": stop, "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}})


class AgentTest(TestCase):
    client = TestClient(main.app)

    def chat(self, provider, message="Repay 150 USD instead", graph=None, **extra):
        with patch.object(main, "agents", provider):
            response = self.client.post("/playground/chat", json={
                "message": message, "graph": graph or fixture(), "budget": BUDGET, **extra})
        self.assertEqual(response.status_code, 200, response.text)
        events = [json.loads(line) for line in response.text.splitlines()]
        return events[:-1], events[-1]

    def flow(self, amount):
        graph = deepcopy(fixture())
        graph["nodes"][3]["value"] = amount
        return graph

    def tool_result(self, provider, call):
        return provider.calls[call]["messages"][-1]["content"][0]

    def test_rejected_drafts_go_back_and_only_the_accepted_one_is_presented(self):
        broken = self.flow(150)
        broken["edges"].pop()
        provider = Scripted([use("simulate_flow", broken)], [use("simulate_flow", self.flow(200))],
                            [use("simulate_flow", self.flow(150))],
                            [use("present_flow", {"draft": 3, "mode": "revision"})], [say("Now repays 150 USD.")])
        steps, result = self.chat(provider)
        self.assertEqual([s["state"] for s in steps], ["warn", "gate", "ok"])
        self.assertEqual(result["flow"], {"graph": self.flow(150), "mode": "revision"})
        self.assertEqual(result["text"], "Now repays 150 USD.")
        self.assertTrue(self.tool_result(provider, 1)["is_error"])
        self.assertIn("budget gate", self.tool_result(provider, 2)["content"])
        self.assertEqual(json.loads(self.tool_result(provider, 3)["content"])["passed"], "3/3")

    def test_a_rejected_or_unknown_draft_cannot_be_presented(self):
        provider = Scripted([use("simulate_flow", self.flow(200))],
                            [use("present_flow", {"draft": 1, "mode": "new"})], [say("Over budget.")])
        _, result = self.chat(provider)
        self.assertIsNone(result["flow"])
        self.assertTrue(self.tool_result(provider, 2)["is_error"])

    def test_context_has_history_canvas_and_simulation(self):
        provider = Scripted([say("It ends at 1.01.")])
        _, result = self.chat(provider, "Why does it fail?", history=[
            {"role": "assistant", "text": "dropped"}, {"role": "user", "text": "Build it"},
            {"role": "assistant", "text": "Built."}])
        sent = provider.calls[0]["messages"]
        self.assertEqual([m["role"] for m in sent], ["user", "assistant", "user"])
        self.assertIn('"passed": "2/3"', sent[-1]["content"])
        self.assertIn('"health_factor": "1.2500"', sent[-1]["content"])
        self.assertIn("Why does it fail?", sent[-1]["content"])
        self.assertIsNone(result["flow"])

    def test_broken_canvas_is_explained_to_the_model_not_rejected(self):
        graph = fixture()
        graph["edges"].pop()
        provider = Scripted([use("run_current_flow", {})], [say("It is missing a connection.")])
        _, result = self.chat(provider, "run it", graph=graph)
        self.assertIn("Complete the output connections of pay", provider.calls[0]["messages"][-1]["content"])
        self.assertTrue(self.tool_result(provider, 1)["is_error"])
        self.assertFalse(result["run"])

    def test_running_the_current_flow(self):
        _, result = self.chat(Scripted([use("run_current_flow", {})], [say("2 of 3 pass.")]), "çalıştır")
        self.assertTrue(result["run"])

    def test_failures_are_reported_without_a_silent_fallback(self):
        for reply, expected in ((401, "API key"), (429, "rate limit"), (500, "500"), ("refusal", "declined"),
                                ("max_tokens", "too long")):
            with self.subTest(reply=reply):
                _, event = self.chat(Scripted(reply))
                self.assertEqual(event["type"], "error")
                self.assertIn(expected, event["detail"])
                self.assertNotIn("secret", event["detail"])

    def test_the_loop_is_bounded(self):
        provider = Scripted(*[[use("simulate_flow", self.flow(150))]] * 20)
        steps, event = self.chat(provider)
        self.assertEqual(event["type"], "error")
        self.assertEqual(len(provider.calls), agent.MAX_TURNS)
        self.assertEqual(len(steps), agent.MAX_DRAFTS)
        self.assertEqual(provider.calls[-1]["tool_choice"], {"type": "none"})

    def test_without_a_key_nothing_stands_in_for_the_model(self):
        _, event = self.chat(None)
        self.assertEqual(event["type"], "error")
        self.assertIn("ANTHROPIC_API_KEY", event["detail"])
        with patch.dict("os.environ", {"ANTHROPIC_API_KEY": " "}):
            self.assertIsNone(configured_agents())

    def test_agent_can_backtest_the_canvas_and_its_own_draft(self):
        provider = Scripted([use("backtest_flow", {"draft": 0})], [use("simulate_flow", self.flow(150))],
                            [use("backtest_flow", {"draft": 1})], [use("backtest_flow", {"draft": 9})],
                            [say("The canvas survives as many windows.")])
        _, result = self.chat(provider)
        self.assertIsNone(result["flow"])
        for call in (1, 3):
            self.assertFalse(self.tool_result(provider, call).get("is_error"))
            self.assertIn("ftx", self.tool_result(provider, call)["content"].lower())
        self.assertTrue(self.tool_result(provider, 4)["is_error"])
