from __future__ import annotations

from pydantic import BaseModel


class TranslateRequest(BaseModel):
    text: str
    native_language: str = "pt"


class TranslateResponse(BaseModel):
    original: str
    translated: str


class TranslateWordRequest(BaseModel):
    word: str
    sentence: str = ""
    source_language: str = ""
    native_language: str = "pt"
    contextual: bool = False  # True: sentido da palavra NESTA frase (usa IA)


class TTSRequest(BaseModel):
    text: str
    lang: str = "en-US"  # "en-US" ou "pt-BR"


class SpeechErrorItem(BaseModel):
    wrong_fragment: str
    correct_fragment: str
    explanation_pt_br: str


class SpeechAnalysis(BaseModel):
    student_transcript: str
    errors: list[SpeechErrorItem] = []
    corrected_sentence: str
    feedback_pt_br: str
