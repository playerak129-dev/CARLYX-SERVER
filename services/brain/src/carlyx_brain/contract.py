"""Strict, side-effect-free contract shared by brain adapters."""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class ClarifyingQuestion(StrictModel):
    id: str = Field(min_length=1, max_length=40)
    question: str = Field(min_length=1, max_length=500)
    reason: str = Field(min_length=1, max_length=500)
    required: bool


class ProposedStep(StrictModel):
    id: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(min_length=1, max_length=1200)
    proposedCapability: str = Field(min_length=1, max_length=100)
    riskHint: Literal["read_only", "reversible", "sensitive", "irreversible"]
    successCriteria: list[str] = Field(max_length=8)


class MissionPlan(StrictModel):
    schemaVersion: Literal["1"]
    summary: str = Field(min_length=1, max_length=1200)
    assumptions: list[str] = Field(max_length=12)
    clarifyingQuestions: list[ClarifyingQuestion] = Field(max_length=12)
    steps: list[ProposedStep] = Field(max_length=20)
    risks: list[str] = Field(max_length=20)
    executionStarted: Literal[False]


class PlanRequest(StrictModel):
    goal: str = Field(min_length=1, max_length=8000)
    context: str = Field(default="", max_length=8000)


def validate_plan_payload(payload: object) -> MissionPlan:
    """Reject unknown fields, invalid enums, and any claim that execution began."""
    return MissionPlan.model_validate(payload)
