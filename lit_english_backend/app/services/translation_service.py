"""
Tradução das falas do tutor para a língua nativa do aluno, para o botão "Traduzir".

Usa a Groq (mesma IA de texto usada na análise gramatical da Conversa com IA
Tutor -- ver conversation_ai.py), em vez da sessão de voz em tempo real da
Azure: assim a tradução não fica dependendo de credenciais/estado do módulo
de voz, e usa o mesmo padrão confiável (JSON mode) já usado no resto da
plataforma.
"""

from __future__ import annotations

import json
import logging
import os

logger = logging.getLogger("lit.translation")

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
GROQ_MODEL = os.environ.get("GROQ_MODEL", "openai/gpt-oss-120b")

_LANGUAGE_NAMES = {
    "pt": "português do Brasil", "portugues": "português do Brasil",
    "en": "inglês", "ingles": "inglês", "it": "italiano", "italiano": "italiano",
    "fr": "francês", "frances": "francês", "zh": "mandarim (chinês simplificado)", "mandarim": "mandarim (chinês simplificado)", "es": "espanhol", "espanhol": "espanhol",
    "de": "alemão", "alemao": "alemão",
}


def _system_prompt(native_language: str) -> str:
    name = _LANGUAGE_NAMES.get((native_language or "pt").strip().lower(), "português do Brasil")
    return (
    f"A mensagem recebida está na LÍNGUA-ALVO que o aluno está aprendendo. "
    f"Traduza essa mensagem exclusivamente para a LÍNGUA NATIVA do aluno: {name}. "
    "A tradução aparece abaixo da mensagem original quando o aluno clica em 'Traduzir'. "
    "NUNCA traduza para a língua-alvo, nunca mantenha a resposta na língua-alvo e nunca altere a mensagem original. "
    "Faça uma tradução natural e coloquial, preservando o sentido. "
    'Responda APENAS com um JSON no formato exato: {"translated": "..."}, sem nenhum texto antes ou depois.'
)


async def translate_to_native(text: str, native_language: str = "pt") -> str:
    text = text.strip()
    if not text:
        return ""

    api_key = os.environ.get("GROQ_API_KEY")
    if not api_key:
        logger.warning("GROQ_API_KEY não configurada -- tradução indisponível.")
        return text

    payload = {
        "model": GROQ_MODEL,
        "messages": [
            {"role": "system", "content": _system_prompt(native_language)},
            {"role": "user", "content": text},
        ],
        "temperature": 0.2,
        "max_tokens": 200,
        "response_format": {"type": "json_object"},
    }

    try:
        import httpx

        async with httpx.AsyncClient(timeout=15.0) as client:
            r = await client.post(
                GROQ_API_URL,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            r.raise_for_status()
            data = r.json()
            content = data["choices"][0]["message"]["content"]
            parsed = json.loads(content)
            translated = str(parsed.get("translated", "")).strip()
            return translated or text
    except Exception as exc:
        logger.warning("Falha ao traduzir via Groq: %s", exc)
        return text


def _word_system_prompt(native_language: str) -> str:
    name = _LANGUAGE_NAMES.get((native_language or "pt").strip().lower(), "português do Brasil")
    return (
        "O aluno está lendo uma frase na LÍNGUA-ALVO e tocou em UMA palavra para ver o significado. "
        f"Traduza APENAS essa palavra para {name}, com o sentido que ela tem NESTA frase "
        "(não o sentido mais comum fora de contexto). "
        "Responda com a palavra ou expressão curta equivalente, sem explicações, sem aspas e sem a frase inteira. "
        'Responda APENAS com um JSON no formato exato: {"translated": "..."}, sem nenhum texto antes ou depois.'
    )


async def translate_word_in_context(word: str, sentence: str, native_language: str = "pt") -> str:
    """Traduz uma palavra da frase, levando em conta o contexto da frase."""
    word = (word or "").strip()
    sentence = (sentence or "").strip()
    if not word:
        return ""

    api_key = os.environ.get("GROQ_API_KEY")
    if not api_key:
        logger.warning("GROQ_API_KEY não configurada -- tradução indisponível.")
        return ""

    user_content = f'Frase: "{sentence}"\nPalavra: "{word}"' if sentence else f'Palavra: "{word}"'
    payload = {
        "model": GROQ_MODEL,
        "messages": [
            {"role": "system", "content": _word_system_prompt(native_language)},
            {"role": "user", "content": user_content},
        ],
        "temperature": 0.1,
        "max_tokens": 80,
        "response_format": {"type": "json_object"},
    }

    try:
        import httpx

        async with httpx.AsyncClient(timeout=15.0) as client:
            r = await client.post(
                GROQ_API_URL,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            r.raise_for_status()
            parsed = json.loads(r.json()["choices"][0]["message"]["content"])
            return str(parsed.get("translated", "")).strip()
    except Exception as exc:
        logger.warning("Falha ao traduzir palavra via Groq: %s", exc)
        return ""


# ---------------------------------------------------------------------------
# Tradução simples de palavra via Google Translate (endpoint público, sem
# chave) -- o mesmo serviço que o backend já usa como proxy no TTS. É o
# caminho principal do toque em palavras; a IA (Groq) fica como reserva.
# ---------------------------------------------------------------------------

GOOGLE_TRANSLATE_URL = "https://translate.googleapis.com/translate_a/single"

_GOOGLE_CODES = {
    "ingles": "en", "inglês": "en", "en": "en", "english": "en",
    "italiano": "it", "it": "it",
    "frances": "fr", "francês": "fr", "fr": "fr",
    "espanhol": "es", "es": "es",
    "alemao": "de", "alemão": "de", "de": "de",
    "mandarim": "zh-CN", "zh": "zh-CN", "chinese": "zh-CN",
    "portugues": "pt", "português": "pt", "pt": "pt", "pt-br": "pt",
}


_BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

GOOGLE_TRANSLATE_URL_ALT = "https://clients5.google.com/translate_a/t"
MYMEMORY_URL = "https://api.mymemory.translated.net/get"

_MYMEMORY_CODES = {"zh-CN": "zh-CN", "pt": "pt-BR"}


async def _google_alt_translate(word: str, sl: str, tl: str) -> str:
    """Segundo endpoint público do Google (reserva do primeiro)."""
    try:
        import httpx

        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.get(
                GOOGLE_TRANSLATE_URL_ALT,
                params={"client": "dict-chrome-ex", "sl": sl, "tl": tl, "q": word},
                headers={"User-Agent": _BROWSER_UA},
            )
            r.raise_for_status()
            data = r.json()
            first = data[0] if isinstance(data, list) and data else ""
            if isinstance(first, list):
                first = first[0] if first else ""
            return str(first or "").strip()
    except Exception as exc:
        logger.warning("Falha ao traduzir palavra via Google (alt): %s", exc)
        return ""


async def mymemory_translate_word(word: str, source_language: str, native_language: str = "pt") -> str:
    """Tradução via MyMemory (API pública gratuita, sem chave). Devolve "" se falhar."""
    word = (word or "").strip()
    if not word:
        return ""
    sl = _GOOGLE_CODES.get((source_language or "").strip().lower(), "en")
    if sl == "auto":
        sl = "en"
    tl = _GOOGLE_CODES.get((native_language or "pt").strip().lower(), "pt")
    if sl == tl:
        return ""
    sl = _MYMEMORY_CODES.get(sl, sl)
    tl = _MYMEMORY_CODES.get(tl, tl)
    try:
        import httpx

        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.get(MYMEMORY_URL, params={"q": word, "langpair": f"{sl}|{tl}"})
            r.raise_for_status()
            translated = str((r.json().get("responseData") or {}).get("translatedText") or "").strip()
            if translated.upper().startswith(("MYMEMORY WARNING", "PLEASE SELECT")):
                return ""
            return translated
    except Exception as exc:
        logger.warning("Falha ao traduzir palavra via MyMemory: %s", exc)
        return ""


async def google_translate_word(word: str, source_language: str, native_language: str = "pt") -> str:
    """Traduz uma palavra com o Google Translate. Devolve "" se falhar."""
    word = (word or "").strip()
    if not word:
        return ""
    sl = _GOOGLE_CODES.get((source_language or "").strip().lower(), "auto")
    tl = _GOOGLE_CODES.get((native_language or "pt").strip().lower(), "pt")
    if sl == tl:
        return ""

    try:
        import httpx

        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.get(
                GOOGLE_TRANSLATE_URL,
                params={"client": "gtx", "sl": sl, "tl": tl, "dt": "t", "q": word},
                headers={
                    "User-Agent": (
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                        "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
                    ),
                },
            )
            r.raise_for_status()
            data = r.json()
            # Formato: [[["traduzido", "original", ...], ...], ...]
            pieces = [seg[0] for seg in (data[0] or []) if seg and seg[0]]
            result = "".join(pieces).strip()
            if result:
                return result
    except Exception as exc:
        logger.warning("Falha ao traduzir palavra via Google Translate: %s", exc)
    return await _google_alt_translate(word, sl, tl)
