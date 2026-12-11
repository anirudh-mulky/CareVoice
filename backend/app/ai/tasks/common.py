"""Template pieces shared by the AI tasks (shape of templates.red_flags / minor_symptoms)."""

from pydantic import BaseModel, Field

from app.rules.languages import base


class FlagSpec(BaseModel):
    id: str
    label_en: str
    keywords: dict[str, list[str]] = Field(default_factory=dict)  # lang -> keywords
    concepts: list[str] = Field(default_factory=list)  # lexicon concept ids


class MinorSpec(BaseModel):
    id: str
    symptom_en: str
    remedy_en: str
    keywords: dict[str, list[str]] = Field(default_factory=dict)
    concepts: list[str] = Field(default_factory=list)


def for_llm(data: BaseModel) -> BaseModel:
    """The input as the LLM gets it: template keywords only in English and the patient's
    language. The LLM reads every language without them, and sending all of them doubles the
    prompt, which runs into the provider's tokens-per-minute limit. The rule engine still
    gets every keyword."""
    language = getattr(data, "language", None)
    if language is None:
        return data
    keep = {"en", base(language)}
    update = {
        name: [
            item.model_copy(
                update={"keywords": {k: v for k, v in item.keywords.items() if k in keep}}
            )
            for item in getattr(data, name)
        ]
        for name in ("red_flags", "minor_symptoms")
        if hasattr(data, name)
    }
    return data.model_copy(update=update)


class TemplateRef(BaseModel):
    name: str
    condition: str
