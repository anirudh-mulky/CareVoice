"""Translation through the configured LLM (TRANSLATE_PROVIDER=llm).

Used for the short live texts (the doctor's extra instructions and replies); template
content always comes from the doctor-verified translations instead.
"""

from pydantic import BaseModel

from app.providers.base import LLM
from app.rules.language import SCRIPT_NAMES
from app.rules.languages import LANGUAGES, base


def language_name(code: str) -> str:
    """'mni' -> 'Manipuri (in Bengali script)': the script matters where several are used."""
    lang = LANGUAGES.get(base(code))
    if lang is None:
        return code
    return (
        f"{lang.name} (in {SCRIPT_NAMES[lang.script]} script)" if lang.code != "en" else "English"
    )


PROMPT = """You translate short messages between a patient and their hospital care team.
Translate the TEXT from {src} to {dst}. Keep the meaning exactly: do not add, remove,
soften or exaggerate anything, and do not give advice. Keep each symptom word precise
(itching is not pain, swelling is not redness). Keep medicine names, doses and numbers as
they are. Use simple, everyday words. If a word has no safe translation, keep it
in English. Return only the translation.

TEXT:
{text}"""


class Translation(BaseModel):
    translated_text: str


class LLMTranslator:
    def __init__(self, llm: LLM) -> None:
        self.llm = llm
        self.name = f"llm:{llm.name}"

    async def translate(self, text: str, src: str, dst: str) -> str:
        if base(src) == base(dst) or not text.strip():
            return text
        prompt = PROMPT.format(
            src=language_name(src),
            dst=language_name(dst),
            text=text.strip(),
        )
        result = await self.llm.json("translate", prompt, Translation)
        return result.translated_text.strip() or text
