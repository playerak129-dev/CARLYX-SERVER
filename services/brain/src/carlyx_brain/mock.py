"""Deterministic offline fixture for contract and fail-closed tests."""
from .contract import MissionPlan, PlanRequest


def mock_plan(request: PlanRequest) -> MissionPlan:
    goal = request.goal.strip()
    return MissionPlan(
        schemaVersion="1",
        summary=f"Draft plan for: {goal[:240]}",
        assumptions=[],
        clarifyingQuestions=[],
        steps=[
            {
                "id": "s1",
                "title": "Clarify and validate the mission",
                "description": "Confirm the goal, constraints, and measurable completion criteria.",
                "proposedCapability": "mission_planning",
                "riskHint": "read_only",
                "successCriteria": ["The mission scope and success criteria are explicit."],
            }
        ],
        risks=["This is an offline mock, not an AI-generated or executed plan."],
        executionStarted=False,
    )
