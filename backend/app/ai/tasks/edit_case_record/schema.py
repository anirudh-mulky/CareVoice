"""edit_case_record: one spoken sentence -> proposed changes to the case record.

The output is only a proposal: the doctor sees each change as before/after and applies it.
"""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.ai.tasks.extract_case_record.schema import CaseRecord


class RecordChange(BaseModel):
    model_config = ConfigDict(extra="ignore")

    op: Literal["set", "add", "remove"]
    path: str = Field(min_length=1, max_length=120)  # "discharge_medicines[1].frequency"
    value: Any = None


class EditCaseRecordInput(BaseModel):
    record: CaseRecord
    transcript: str


class EditCaseRecordOutput(BaseModel):
    model_config = ConfigDict(extra="ignore")

    changes: list[RecordChange] = Field(default_factory=list)
    not_understood: str | None = None  # what was unclear, when nothing could be changed
