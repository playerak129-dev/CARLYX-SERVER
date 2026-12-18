import pytest
from pydantic import ValidationError

from carlyx_brain.contract import MissionPlan, PlanRequest, validate_plan_payload
from carlyx_brain.mock import mock_plan


def valid_payload():
    return {
        "schemaVersion": "1",
        "summary": "Draft only",
        "assumptions": [],
        "clarifyingQuestions": [],
        "steps": [{
            "id": "s1", "title": "Review", "description": "Review the request.",
            "proposedCapability": "mission_planning", "riskHint": "read_only",
            "successCriteria": ["Scope is clear."],
        }],
        "risks": [],
        "executionStarted": False,
    }


def test_accepts_valid_plan():
    assert validate_plan_payload(valid_payload()).executionStarted is False


def test_rejects_unknown_fields_and_unregistered_commands():
    payload = valid_payload()
    payload["shellCommand"] = "rm -rf /"
    with pytest.raises(ValidationError):
        validate_plan_payload(payload)


def test_rejects_execution_claim():
    payload = valid_payload()
    payload["executionStarted"] = True
    with pytest.raises(ValidationError):
        validate_plan_payload(payload)


def test_rejects_unknown_risk_hint():
    payload = valid_payload()
    payload["steps"][0]["riskHint"] = "approved"
    with pytest.raises(ValidationError):
        validate_plan_payload(payload)


def test_rejects_oversized_goal():
    with pytest.raises(ValidationError):
        PlanRequest(goal="x" * 8001)


def test_mock_is_deterministic_and_never_executes():
    request = PlanRequest(goal="Organize a YouTube channel")
    first = mock_plan(request)
    second = mock_plan(request)
    assert first == second
    assert first.executionStarted is False
    assert first.steps[0].proposedCapability == "mission_planning"
