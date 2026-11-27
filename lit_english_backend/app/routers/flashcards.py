"""
Rotas de Flashcards:
- Professor: criar, listar, editar e excluir flashcards
- Aluno: revisar flashcards (spaced repetition SM-2), respeitando limite por janela de tempo
"""
import logging
import random
import re
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import case, nullsfirst
from sqlalchemy.orm import Session

from app.activity_queue import should_defer_flashcards
from app.ai_judge import judge_answer
from app.ai_translate import TranslationUnavailable, build_target_language_flashcard, translate_to_portuguese
from app.card_sides import orient_card, orient_many
from app.auth import get_current_approved_user, get_current_professor
from app.database import get_db
from app.lit_points import maybe_award_flashcard_daily_bonus
from app.language import student_language, student_source_language
from app.models import (
    CardProgress,
    Flashcard,
    FlashcardAssignment,
    FlashcardBatch,
    FlashcardBatchItem,
    FlashcardBatchStudent,
    FlashcardSource,
    StarterFlashcard,
    QAAnswerLog,
    ReviewCardStatus,
    ReviewMode,
    ReviewLog,
    User,
    UserRole,
)
from app.schemas import (
    CardProgressOut,
    FlashcardBatchCardOut,
    FlashcardBatchCreatePayload,
    FlashcardBatchOut,
    FlashcardBatchRenamePayload,
    FlashcardBatchResendPayload,
    FlashcardBatchStudentOut,
    FlashcardCreate,
    FlashcardOut,
    FlashcardPronunciationResult,
    FlashcardResendPayload,
    FlashcardSelfAdd,
    StarterCatalogCardOut,
    StarterCatalogUpsert,
    FlashcardStarterClaim,
    FlashcardUpdate,
    FlashcardFrontUpdate,
    ReviewCardOut,
    ReviewQueueOut,
    ReviewResultOut,
    ReviewSubmit,
    VocabularyItemOut,
)
from app.routers.pronunciation import PronunciationAssessmentUnavailable, assess_pronunciation, transcribe
from app.sm2 import calculate_sm2

router = APIRouter(prefix="/flashcards", tags=["Flashcards"])
logger = logging.getLogger(__name__)

# A revisão não possui mais limite diário/por janela. Cada carregamento
# monta um ciclo de no máximo 20 interações, e o frontend pergunta se o aluno
# quer continuar quando houver mais cards devidos.
REVIEW_CYCLE_SIZE = 20


def _normalize_answer(text: str) -> str:
    return (text or "").strip().lower()


_WHISPER_LANGUAGE = {
    "ingles": "english",
    "italiano": "italian",
    "frances": "french",
    "espanhol": "spanish",
    "alemao": "german",
    "portugues": "portuguese",
    "mandarim": "chinese",
}

_ANSWER_LANGUAGE = {
    "italiano": "italiano",
    "frances": "francês",
    "ingles": "inglês",
    "espanhol": "espanhol",
    "alemao": "alemão",
    "portugues": "português",
    "mandarim": "mandarim",
}

_SPEAK_MODES = (ReviewMode.type_speak, ReviewMode.type_target)


# Mesmo padrão de rótulo de tópico usado no front (splitTopicLabel em
# revisar.js): "Future: I will go to the store" -> "I will go to the store".
_TOPIC_LABEL_RE = re.compile(r"^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s\-]{1,29})\s*:\s*(.+)$", re.DOTALL)


def _strip_topic_label(text: str) -> str:
    raw = (text or "").strip()
    match = _TOPIC_LABEL_RE.match(raw)
    return match.group(2).strip() if match else raw


def _judge_spoken_answer(*, student: User, expected: str, given: str, context: str) -> dict:
    """Julga uma resposta na língua-alvo (falada/transcrita ou digitada).

    Usa o mesmo juiz dos Exercícios (`judge_answer`) para qualquer língua:
    gramática correta + mesmo sentido; sinônimos perfeitos e paráfrases são
    aceitos, a frase não precisa ser literal.
    """
    lang = student_language(student)
    language = None if lang == "ingles" else _ANSWER_LANGUAGE.get(lang, lang)
    result = judge_answer(expected=expected, given=given, context=context, language=language)
    return {"correct": result["correct"], "reason": result["reason"], "confidence": None}


def _card_sides(flashcard: Flashcard, student: User) -> tuple[str, str]:
    """(texto na língua-alvo, texto na língua nativa), corrigindo cards salvos com os lados trocados."""
    target_text, native_text = orient_card(
        flashcard.front,
        flashcard.back,
        student_language(student),
        student.native_language or "pt",
    )
    return target_text, native_text


def _check_typed_answer(
    *,
    given: str,
    student: User,
    flashcard: Flashcard,
) -> dict:
    """
    Verifica a resposta digitada na língua-alvo (língua nativa -> língua-alvo).

    Mostramos `flashcard.back` (língua nativa) e o aluno digita a frase de
    `flashcard.front`. A correção é a mesma da fala e dos Exercícios: aceita
    frases equivalentes e gramaticalmente corretas, não só a literal.
    """
    target_text, native_text = _card_sides(flashcard, student)
    # Mandarim: exercício digitado pede a língua nativa; os exercícios de
    # pronúncia continuam avaliando a língua-alvo normalmente.
    expected_text = native_text if student_language(student) == "mandarim" else target_text
    context_text = target_text if student_language(student) == "mandarim" else native_text
    if student_language(student) == "mandarim":
        # A resposta digitada é em português, não em caracteres chineses.
        result = judge_answer(
            expected=_strip_topic_label(expected_text),
            given=given,
            context=context_text,
            language="português",
        )
        return {"correct": result["correct"], "reason": result["reason"], "confidence": None}
    return _judge_spoken_answer(
        student=student,
        expected=_strip_topic_label(expected_text),
        given=given,
        context=context_text,
    )


def _require_assigned_flashcard(flashcard_id: int, student_id: int, db: Session) -> Flashcard:
    flashcard = db.query(Flashcard).filter(Flashcard.id == flashcard_id).first()
    if not flashcard:
        raise HTTPException(status_code=404, detail="Flashcard não encontrado.")
    assigned = (
        db.query(FlashcardAssignment)
        .filter(
            FlashcardAssignment.flashcard_id == flashcard_id,
            FlashcardAssignment.student_id == student_id,
        )
        .first()
    )
    if not assigned:
        raise HTTPException(status_code=404, detail="Flashcard não encontrado.")
    return flashcard


def _apply_sm2(progress: CardProgress, quality: int) -> None:
    result = calculate_sm2(
        quality=quality,
        repetitions=progress.repetitions,
        interval_days=progress.interval_days,
        ease_factor=progress.ease_factor,
    )
    progress.repetitions = result.repetitions
    progress.interval_days = result.interval_days
    progress.ease_factor = result.ease_factor
    progress.next_review = result.next_review
    progress.last_reviewed = datetime.utcnow()


def _card_mode(progress: CardProgress | None) -> ReviewMode:
    if progress and progress.review_mode:
        # Cards in Dominando must never fall back to the normal flip card.
        # This also repairs older progress records created before the
        # Dominando -> type_pt -> type_speak flow was enforced.
        if progress.review_status == ReviewCardStatus.dominando and progress.review_mode == ReviewMode.flip:
            return ReviewMode.type_pt
        if progress.review_mode == ReviewMode.type_target:
            return ReviewMode.type_speak
        return progress.review_mode
    return ReviewMode.type_pt if progress and progress.review_status == ReviewCardStatus.dominando else ReviewMode.flip


def _normalize_progress_mode(progress: CardProgress | None) -> bool:
    """Repair inconsistent persisted progress and report whether it changed."""
    if not progress:
        return False
    changed = False
    if progress.review_status == ReviewCardStatus.dominando:
        if progress.review_mode in (None, ReviewMode.flip, ReviewMode.type_target):
            progress.review_mode = ReviewMode.type_pt if progress.review_mode != ReviewMode.type_target else ReviewMode.type_speak
            changed = True
    elif progress.review_status == ReviewCardStatus.concluido and progress.review_mode == ReviewMode.type_target:
        progress.review_mode = ReviewMode.flip
        changed = True
    return changed


def _card_status(progress: CardProgress | None) -> ReviewCardStatus | None:
    return progress.review_status if progress else None


# ============================================================
# PROFESSOR: CRUD de flashcards
# ============================================================

def _validate_student_ids(student_ids: list[int], db: Session) -> None:
    found = (
        db.query(User.id)
        .filter(User.id.in_(student_ids), User.role == UserRole.aluno)
        .count()
    )
    if found != len(set(student_ids)):
        raise HTTPException(status_code=404, detail="Um ou mais alunos selecionados não foram encontrados.")


@router.post("", response_model=FlashcardOut, status_code=status.HTTP_201_CREATED)
def create_flashcard(
    data: FlashcardCreate,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    _validate_student_ids(data.student_ids, db)

    card = Flashcard(front=data.front, back=data.back, description=(data.description or "").strip() or None, source=FlashcardSource.professor)
    db.add(card)
    db.flush()

    for student_id in set(data.student_ids):
        db.add(FlashcardAssignment(flashcard_id=card.id, student_id=student_id))

    db.commit()
    db.refresh(card)
    return card


@router.get("", response_model=list[FlashcardOut])
def list_flashcards(
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    """Lista todos os flashcards cadastrados (visão do professor)."""
    return db.query(Flashcard).order_by(Flashcard.created_at.desc()).all()


@router.put("/{flashcard_id}", response_model=FlashcardOut)
def update_flashcard(
    flashcard_id: int,
    data: FlashcardUpdate,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    card = db.query(Flashcard).filter(Flashcard.id == flashcard_id).first()
    if not card:
        raise HTTPException(status_code=404, detail="Flashcard não encontrado.")

    if data.front is not None:
        card.front = data.front
    if data.back is not None:
        card.back = data.back
    if data.description is not None:
        card.description = data.description.strip() or None

    if data.student_ids is not None:
        if len(data.student_ids) == 0:
            raise HTTPException(status_code=400, detail="Selecione ao menos um aluno.")
        _validate_student_ids(data.student_ids, db)
        db.query(FlashcardAssignment).filter(FlashcardAssignment.flashcard_id == card.id).delete()
        for student_id in set(data.student_ids):
            db.add(FlashcardAssignment(flashcard_id=card.id, student_id=student_id))

    db.commit()
    db.refresh(card)
    return card


@router.patch("/{flashcard_id}/front", response_model=FlashcardOut)
def update_student_flashcard_front(
    flashcard_id: int,
    data: FlashcardFrontUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_approved_user),
):
    """Aluno aprovado pode ajustar somente a frente de um card ao qual foi atribuído."""
    if current_user.role != UserRole.aluno:
        raise HTTPException(status_code=403, detail="Apenas alunos podem editar a frente dos flashcards.")

    card = (
        db.query(Flashcard)
        .join(FlashcardAssignment, FlashcardAssignment.flashcard_id == Flashcard.id)
        .filter(Flashcard.id == flashcard_id, FlashcardAssignment.student_id == current_user.id)
        .first()
    )
    if not card:
        raise HTTPException(status_code=404, detail="Flashcard não encontrado para este aluno.")

    front = data.front.strip()
    if not front:
        raise HTTPException(status_code=422, detail="A frente do flashcard não pode ficar vazia.")

    # Ao mudar a frente, o verso (tradução) precisa acompanhar a nova frase;
    # senão a frente editada ficaria com a tradução da frase antiga.
    back = card.back
    try:
        target_language = student_language(current_user)
        native_language = current_user.native_language or "pt"
        if target_language in {"ingles", "italiano", "frances", "mandarim"} and native_language == "pt":
            back = translate_to_portuguese(front, target_language)
        else:
            front, back = build_target_language_flashcard(
                front,
                native_language=native_language,
                target_language=target_language,
            )
    except (TranslationUnavailable, ValueError):
        raise HTTPException(
            status_code=502,
            detail="Não foi possível gerar a tradução da nova frase agora. Tente de novo em instantes.",
        )

    card.front = front
    card.back = back
    db.commit()
    db.refresh(card)
    return card


@router.delete("/{flashcard_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_flashcard(
    flashcard_id: int,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    card = db.query(Flashcard).filter(Flashcard.id == flashcard_id).first()
    if not card:
        raise HTTPException(status_code=404, detail="Flashcard não encontrado.")

    # Remove o progresso de revisão (SM-2) e o histórico de revisões deste
    # card. As atribuições (FlashcardAssignment) já são removidas pelo
    # cascade da relationship "assignments" do model Flashcard.
    db.query(CardProgress).filter(CardProgress.flashcard_id == flashcard_id).delete()
    db.query(ReviewLog).filter(ReviewLog.flashcard_id == flashcard_id).delete()
    db.query(FlashcardBatchItem).filter(FlashcardBatchItem.flashcard_id == flashcard_id).delete()
    # QAAnswerLog mantém o histórico de respostas do QA mesmo se o flashcard
    # gerado a partir dela for excluído — só desvincula.
    db.query(QAAnswerLog).filter(QAAnswerLog.flashcard_id == flashcard_id).update(
        {QAAnswerLog.flashcard_id: None}
    )

    db.delete(card)
    db.commit()
    return None


@router.post("/resend", status_code=200)
def resend_flashcards(
    payload: FlashcardResendPayload,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    """
    Reenvia (atribui) um ou mais flashcards já existentes a outro(s) aluno(s),
    sem afetar quem já os recebeu. Usado pelo botão "Selecionar" no
    Vocabulário do aluno.
    """
    cards = db.query(Flashcard).filter(Flashcard.id.in_(payload.flashcard_ids)).all()
    found_card_ids = {c.id for c in cards}
    missing_cards = set(payload.flashcard_ids) - found_card_ids
    if missing_cards:
        raise HTTPException(status_code=404, detail=f"Flashcard(s) não encontrado(s): {list(missing_cards)}")

    _validate_student_ids(payload.student_ids, db)

    # Assignments já existentes, pra não duplicar (violaria a constraint única).
    existing = (
        db.query(FlashcardAssignment.flashcard_id, FlashcardAssignment.student_id)
        .filter(
            FlashcardAssignment.flashcard_id.in_(payload.flashcard_ids),
            FlashcardAssignment.student_id.in_(payload.student_ids),
        )
        .all()
    )
    existing_pairs = {(fid, sid) for fid, sid in existing}

    total = 0
    for flashcard_id in payload.flashcard_ids:
        for student_id in set(payload.student_ids):
            if (flashcard_id, student_id) in existing_pairs:
                continue
            db.add(FlashcardAssignment(flashcard_id=flashcard_id, student_id=student_id))
            total += 1

    db.commit()
    return {"assigned": total}


@router.post("/batch", response_model=FlashcardBatchOut, status_code=status.HTTP_201_CREATED)
def create_flashcard_batch(
    payload: FlashcardBatchCreatePayload,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    """
    Cria vários flashcards de uma vez (um "deck"), já atribuídos aos alunos
    selecionados, e agrupa tudo num lote que aparece no Histórico — mesmo
    padrão usado no envio de exercícios em lote.
    """
    _validate_student_ids(payload.student_ids, db)

    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Informe um nome para o deck.")

    now = datetime.utcnow()
    batch = FlashcardBatch(name=name, sent_at=now)
    db.add(batch)
    db.flush()  # gera batch.id

    student_ids = set(payload.student_ids)
    created_cards = []
    for card_in in payload.cards:
        card = Flashcard(
            front=card_in.front.strip(),
            back=card_in.back.strip(),
            source=FlashcardSource.professor,
        )
        db.add(card)
        db.flush()  # gera card.id
        db.add(FlashcardBatchItem(batch_id=batch.id, flashcard_id=card.id))
        for student_id in student_ids:
            db.add(FlashcardAssignment(flashcard_id=card.id, student_id=student_id))
        created_cards.append(card)

    for student_id in student_ids:
        db.add(FlashcardBatchStudent(batch_id=batch.id, student_id=student_id))

    db.commit()

    students = db.query(User).filter(User.id.in_(student_ids)).all()
    return FlashcardBatchOut(
        batch_id=batch.id,
        batch_name=batch.name,
        sent_at=batch.sent_at,
        students=[FlashcardBatchStudentOut(id=s.id, name=s.name) for s in students],
        cards=[FlashcardBatchCardOut(id=c.id, front=c.front, back=c.back) for c in created_cards],
    )


# ============================================================
# PROFESSOR: histórico de lotes (decks) de flashcards
# ============================================================

@router.get("/batches", response_model=list[FlashcardBatchOut])
def list_flashcard_batches(
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    """Lista todos os decks de flashcards enviados, do mais recente para o mais antigo."""
    batches = db.query(FlashcardBatch).order_by(FlashcardBatch.sent_at.desc()).all()

    result = []
    for batch in batches:
        cards = [item.flashcard for item in batch.items if item.flashcard]
        students = [link.student for link in batch.student_links if link.student]
        result.append(
            FlashcardBatchOut(
                batch_id=batch.id,
                batch_name=batch.name,
                sent_at=batch.sent_at,
                students=[FlashcardBatchStudentOut(id=s.id, name=s.name) for s in students],
                cards=[FlashcardBatchCardOut(id=c.id, front=c.front, back=c.back) for c in cards],
            )
        )
    return result


@router.patch("/batches/{batch_id}/rename", status_code=200)
def rename_flashcard_batch(
    batch_id: int,
    payload: FlashcardBatchRenamePayload,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    batch = db.query(FlashcardBatch).filter(FlashcardBatch.id == batch_id).first()
    if not batch:
        raise HTTPException(status_code=404, detail="Deck não encontrado.")
    new_name = payload.name.strip()
    if not new_name:
        raise HTTPException(status_code=422, detail="Informe um nome.")
    batch.name = new_name
    db.commit()
    return {"ok": True}


@router.delete("/batches/{batch_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_flashcard_batch(
    batch_id: int,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    """
    Remove um deck do histórico. Isso NÃO revoga os flashcards já atribuídos
    aos alunos (eles continuam disponíveis para revisão); apenas o registro
    do histórico (e seus vínculos de card/aluno) é excluído.
    """
    batch = db.query(FlashcardBatch).filter(FlashcardBatch.id == batch_id).first()
    if not batch:
        raise HTTPException(status_code=404, detail="Deck não encontrado.")
    db.delete(batch)
    db.commit()
    return None


@router.post("/batches/{batch_id}/resend", status_code=201)
def resend_flashcard_batch(
    batch_id: int,
    payload: FlashcardBatchResendPayload,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    """
    Reenvia todos os flashcards de um deck para os alunos informados.
    Cria um novo lote no histórico com o mesmo nome do original.
    """
    original = db.query(FlashcardBatch).filter(FlashcardBatch.id == batch_id).first()
    if not original:
        raise HTTPException(status_code=404, detail="Deck não encontrado.")

    card_ids = [item.flashcard_id for item in original.items]
    if not card_ids:
        raise HTTPException(status_code=422, detail="Deck sem flashcards.")

    students = (
        db.query(User)
        .filter(User.id.in_(payload.student_ids), User.role == UserRole.aluno)
        .all()
    )
    if not students:
        raise HTTPException(status_code=404, detail="Nenhum aluno válido informado.")

    existing = (
        db.query(FlashcardAssignment.flashcard_id, FlashcardAssignment.student_id)
        .filter(
            FlashcardAssignment.flashcard_id.in_(card_ids),
            FlashcardAssignment.student_id.in_([s.id for s in students]),
        )
        .all()
    )
    existing_pairs = {(fid, sid) for fid, sid in existing}

    now = datetime.utcnow()
    new_batch = FlashcardBatch(name=original.name, sent_at=now)
    db.add(new_batch)
    db.flush()

    for card_id in card_ids:
        db.add(FlashcardBatchItem(batch_id=new_batch.id, flashcard_id=card_id))

    total = 0
    for student in students:
        db.add(FlashcardBatchStudent(batch_id=new_batch.id, student_id=student.id))
        for card_id in card_ids:
            if (card_id, student.id) in existing_pairs:
                continue
            db.add(FlashcardAssignment(flashcard_id=card_id, student_id=student.id))
            total += 1

    db.commit()
    return {"assigned": total}


# ============================================================
# CATÁLOGO: flashcards sugeridos no primeiro acesso
# ============================================================

_PLACEHOLDER_RE = re.compile(r"<([^<>]+)>")


def _extract_placeholders(*texts: str) -> list[str]:
    found = []
    seen = set()
    for text in texts:
        for match in _PLACEHOLDER_RE.findall(text or ""):
            value = match.strip()
            if value and value.lower() not in seen:
                seen.add(value.lower())
                found.append(value)
    return found


def _first_name(full_name: str) -> str:
    return (full_name or "").strip().split()[0] if (full_name or "").strip() else ""


def _target_language_labels(target: str) -> dict[str, str]:
    labels = {
        "ingles": {
            "language": "English",
            "idioma": "inglês",
            "lingua": "inglese",
            "langue": "anglais",
        },
        "italiano": {
            "language": "Italian",
            "idioma": "italiano",
            "lingua": "italiano",
            "langue": "italien",
        },
        "frances": {
            "language": "French",
            "idioma": "francês",
            "lingua": "francese",
            "langue": "français",
        },
        "mandarim": {"language": "Chinese (Simplified)", "idioma": "mandarim", "lingua": "chinês", "langue": "chinois"},
    }
    return labels.get(target, labels["ingles"])


def _nationality_values(user: User) -> dict[str, str]:
    defaults = {
        "nationality": "Brazilian",
        "nacionalidade": "Brasileiro",
        "nazionalità": "Brasiliano",
        "nationalité": "Brésilien",
    }
    custom = (user.nationality or "").strip()
    if not custom or custom.lower() in {v.lower() for v in defaults.values()}:
        return defaults
    return {key: custom for key in defaults}


def _placeholder_values(user: User) -> dict[str, str]:
    target = student_language(user)
    first = _first_name(user.name)
    age = str(user.age) if user.age is not None else ""

    values = {
        "name": first,
        "nome": first,
        "nom": first,
        "age": age,
        "idade": age,
        "età": age,
        "âge": age,
    }
    values.update(_nationality_values(user))
    values.update(_target_language_labels(target))
    return values


def _apply_user_placeholders(text: str, user: User) -> str:
    if not text:
        return text
    values = _placeholder_values(user)

    def replacer(match: re.Match) -> str:
        key = match.group(1).strip().lower()
        if key in values and values[key]:
            return values[key]
        return match.group(0)

    return _PLACEHOLDER_RE.sub(replacer, text)


def _personalize_starter_card(card: StarterFlashcard, user: User) -> StarterCatalogCardOut:
    front = _apply_user_placeholders(card.front, user)
    back = _apply_user_placeholders(card.back, user)
    description = _apply_user_placeholders(card.description or "", user) or None
    return StarterCatalogCardOut(
        id=card.id,
        source_language=card.source_language,
        language=card.language,
        front=front,
        back=back,
        description=description,
        placeholders=card.placeholders or _extract_placeholders(card.front, card.back, card.description or ""),
        category=card.category,
    )


@router.get("/starter/catalog", response_model=list[StarterCatalogCardOut])
def get_starter_catalog(
    language: str = "ingles",
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """Retorna os exemplos ativos da língua-alvo do aluno.

    Tokens entre < > são identificados no backend e devolvidos em
    `placeholders`, mas o texto original é preservado exatamente como foi
    enviado pelo professor.
    """
    if student.role != UserRole.aluno:
        raise HTTPException(status_code=403, detail="Apenas alunos podem consultar o catálogo inicial.")

    requested = (language or "ingles").strip().lower()
    actual = student_language(student).strip().lower()
    if requested != actual:
        requested = actual
    source = student_source_language(student)

    cards = (
        db.query(StarterFlashcard)
        .filter(
            StarterFlashcard.source_language == source,
            StarterFlashcard.language == requested,
            StarterFlashcard.active.is_(True),
        )
        .order_by(StarterFlashcard.id.asc())
        .all()
    )
    return [
        _personalize_starter_card(card, student)
        for card in cards
    ]


@router.post("/starter/catalog", status_code=status.HTTP_200_OK)
def upsert_starter_catalog(
    data: StarterCatalogUpsert,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    """Cria/atualiza o pacote de exemplos usado no primeiro acesso.

    O professor pode enviar novamente a lista pelo script de seed sem criar
    duplicatas. Placeholders como <name>, <age> e <language> são detectados
    automaticamente e armazenados separadamente, enquanto o texto original
    continua intacto para aparecer no flashcard.
    """
    source_language = (data.source_language or "pt").strip().lower()
    language = (data.language or "ingles").strip().lower()
    if not source_language or not language:
        raise HTTPException(status_code=400, detail="source_language e language são obrigatórios.")
    created = updated = unchanged = 0
    incoming_keys = set()

    for item in data.cards:
        front = item.front.strip()
        back = item.back.strip()
        if not front or not back:
            continue
        description = (item.description or "").strip() or None
        category = (item.category or "saudacoes").strip().lower() or "saudacoes"
        placeholders = _extract_placeholders(front, back, description or "")
        key = (front.casefold(), back.casefold())
        incoming_keys.add(key)

        card = (
            db.query(StarterFlashcard)
            .filter(
                StarterFlashcard.source_language == source_language,
                StarterFlashcard.language == language,
                StarterFlashcard.front == front,
                StarterFlashcard.back == back,
            )
            .first()
        )
        if card is None:
            db.add(StarterFlashcard(
                source_language=source_language,
                language=language,
                front=front,
                back=back,
                description=description,
                placeholders=placeholders,
                category=category,
                active=True,
            ))
            created += 1
            continue

        changed = (
            card.description != description
            or (card.placeholders or []) != placeholders
            or card.category != category
            or not card.active
        )
        if changed:
            card.description = description
            card.placeholders = placeholders
            card.category = category
            card.active = True
            updated += 1
        else:
            unchanged += 1

    # O seed representa o catálogo completo: itens antigos que não estão mais
    # na lista deixam de aparecer para novos alunos, mas não são apagados.
    existing_cards = db.query(StarterFlashcard).filter(
        StarterFlashcard.source_language == source_language,
        StarterFlashcard.language == language,
    ).all()
    for card in existing_cards:
        if (card.front.casefold(), card.back.casefold()) not in incoming_keys:
            card.active = False

    db.commit()
    return {"source_language": source_language, "language": language, "created": created, "updated": updated, "unchanged": unchanged, "total": len(incoming_keys)}


# ============================================================
# ALUNO: receber pacote inicial de flashcards
# ============================================================

@router.post("/starter/claim", status_code=status.HTTP_201_CREATED)
def claim_starter_flashcards(
    data: FlashcardStarterClaim,
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """Cria e atribui ao aluno os cards do pacote inicial.

    A operação é idempotente por conteúdo: se o mesmo card já estiver
    atribuído ao aluno, ele não é duplicado.
    """
    if student.role != UserRole.aluno:
        raise HTTPException(status_code=403, detail="Apenas alunos podem receber flashcards.")

    created = []
    skipped = 0

    for item in data.cards:
        front = _apply_user_placeholders((item.front or "").strip(), student)
        back = _apply_user_placeholders((item.back or "").strip(), student)
        description_raw = (item.description or "").strip()
        description = _apply_user_placeholders(description_raw, student) or None
        if not front or not back:
            continue

        existing = (
            db.query(Flashcard)
            .join(FlashcardAssignment, FlashcardAssignment.flashcard_id == Flashcard.id)
            .filter(
                FlashcardAssignment.student_id == student.id,
                Flashcard.front == front,
                Flashcard.back == back,
            )
            .first()
        )
        if existing:
            skipped += 1
            continue

        card = Flashcard(
            front=front,
            back=back,
            description=description,
            source=FlashcardSource.aluno,
        )
        db.add(card)
        db.flush()
        db.add(FlashcardAssignment(flashcard_id=card.id, student_id=student.id))
        created.append(card.id)

    db.commit()
    return {"received": len(created), "skipped": skipped, "flashcard_ids": created}


# ============================================================
# ALUNO: salvar frase do popup de vocabulário direto como flashcard
# ============================================================

@router.post("/self-add", response_model=FlashcardOut, status_code=status.HTTP_201_CREATED)
def self_add_flashcard(
    data: FlashcardSelfAdd,
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """
    Aluno cria um flashcard próprio, sem depender do professor — seja
    clicando em "Salvar frase nos flashcards" no popup de vocabulário (Read
    and Listen, front+back sempre vêm preenchidos na língua-alvo/nativa),
    seja pelo botão "Adicionar flashcard" da tela Aprender (frente em
    língua nativa ou alvo; o verso é gerado automaticamente e a frente
    gravada fica sempre na língua-alvo).
    Card já sai atribuído a ele mesmo, pra aparecer na fila de revisão
    (SM-2) igual a qualquer outro flashcard.
    """
    if student.role != UserRole.aluno:
        raise HTTPException(status_code=403, detail="Apenas alunos podem salvar flashcards por conta própria.")

    front = data.front.strip()
    if not front:
        raise HTTPException(status_code=422, detail="Digite uma palavra, frase ou expressão.")

    back = (data.back or "").strip()
    if data.source_is_target and not back:
        # O fluxo de Aprender/Vocabulário já sabe que `front` está na
        # língua-alvo. Não use o orientador genérico aqui: ele pode interpretar
        # uma frase de exemplo pelo substantivo/termo que originou a frase e
        # devolver apenas a tradução da palavra (ex.: "money").
        try:
            target_language = student_language(student)
            if target_language in {"ingles", "italiano", "frances", "mandarim"}:
                back = translate_to_portuguese(front, target_language)
            else:
                # Mantém o fluxo genérico para línguas que ainda não estão
                # habilitadas no tradutor direto.
                native_language = student.native_language or "pt"
                front, back = build_target_language_flashcard(
                    front,
                    native_language=native_language,
                    target_language=target_language,
                )
        except (TranslationUnavailable, ValueError):
            raise HTTPException(
                status_code=502,
                detail="Não foi possível gerar a tradução automaticamente agora. Tente de novo em instantes.",
            )
    elif not back:
        try:
            native_language = student.native_language or "pt"
            front, back = build_target_language_flashcard(
                front,
                native_language=native_language,
                target_language=student_language(student),
            )
        except (TranslationUnavailable, ValueError):
            raise HTTPException(
                status_code=502,
                detail="Não foi possível gerar a tradução automaticamente agora. Tente de novo em instantes.",
            )

    card = Flashcard(
        front=front,
        back=back,
        description=(data.description or "").strip() or None,
        source=FlashcardSource.aluno,
    )
    db.add(card)
    db.flush()
    db.add(FlashcardAssignment(flashcard_id=card.id, student_id=student.id))
    db.commit()
    db.refresh(card)
    return card


# ============================================================
# ALUNO: revisão com SM-2
# ============================================================

def _remaining_in_window(student_id: int, db: Session) -> int:
    """Compatibilidade: retorna quantos cards estão devidos agora.

    Não existe mais limite de 15/12h; o nome é mantido para não quebrar
    integrações antigas.
    """
    now = datetime.utcnow()
    assigned = db.query(FlashcardAssignment.flashcard_id).filter(
        FlashcardAssignment.student_id == student_id
    )
    not_due = db.query(CardProgress.flashcard_id).filter(
        CardProgress.student_id == student_id,
        CardProgress.next_review > now,
    )
    return db.query(Flashcard.id).filter(
        Flashcard.id.in_(assigned),
        ~Flashcard.id.in_(not_due),
    ).count()


def _require_student(user: User) -> None:
    if user.role != UserRole.aluno:
        raise HTTPException(status_code=403, detail="Apenas alunos podem revisar flashcards.")


@router.get("/review/next", response_model=ReviewQueueOut)
def get_review_queue(
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """Retorna um ciclo de até 20 cards, distribuído por etapa.

    Ordem do ciclo:
      5 Aprendendo -> 5 Dominando/type -> 5 Dominando/speak -> 5 Concluído.
    Se uma etapa tiver menos de 5 (ou zero), os disponíveis são usados e o
    sistema simplesmente segue para a próxima. Cards além das 20 ficam para
    o próximo ciclo.
    """
    _require_student(student)

    if should_defer_flashcards(db, student):
        return ReviewQueueOut(
            cards=[],
            remaining_in_window=0,
            limit_per_window=REVIEW_CYCLE_SIZE,
            blocked_by="exercises",
            blocked_message=(
                "Complete os exercícios atribuídos pelo professor antes de revisar flashcards."
            ),
        )

    now = datetime.utcnow()
    assigned_subquery = db.query(FlashcardAssignment.flashcard_id).filter(
        FlashcardAssignment.student_id == student.id
    )
    # Todas as etapas (Aprendendo / Dominando-type / Dominando-speak /
    # Concluído) respeitam o `next_review` calculado pelo SM-2. Trocar de
    # forma (type_pt -> type_speak) só muda o `review_mode`; a data em que
    # o card volta a aparecer continua sendo a do agendamento do SM-2.
    not_due_subquery = db.query(CardProgress.flashcard_id).filter(
        CardProgress.student_id == student.id,
        CardProgress.next_review > now,
    )

    source_priority = case((Flashcard.source == FlashcardSource.professor, 0), else_=1)
    due_cards = (
        db.query(Flashcard, CardProgress)
        .outerjoin(
            CardProgress,
            (CardProgress.flashcard_id == Flashcard.id) &
            (CardProgress.student_id == student.id),
        )
        .filter(Flashcard.id.in_(assigned_subquery))
        .filter(~Flashcard.id.in_(not_due_subquery))
        .order_by(source_priority, nullsfirst(CardProgress.next_review), Flashcard.id)
        .all()
    )

    target_lang = student_language(student)
    native_lang = student.native_language or "pt"

    buckets = {
        "aprendendo": [],
        "dominando_type": [],
        "dominando_speak": [],
        "concluido": [],
    }
    repaired = False

    for card, progress in due_cards:
        if _normalize_progress_mode(progress):
            repaired = True

        mode = _card_mode(progress)
        status_value = _card_status(progress)
        if status_value == ReviewCardStatus.concluido:
            stage = "concluido"
        elif status_value == ReviewCardStatus.dominando:
            stage = "dominando_speak" if mode in _SPEAK_MODES else "dominando_type"
        else:
            stage = "aprendendo"

        # Prévia dos intervalos que cada avaliação produziria, sem alterar o estado.
        current_repetitions = progress.repetitions if progress else 0
        current_interval = progress.interval_days if progress else 0
        current_ease = progress.ease_factor if progress else 2.5
        preview_intervals = {
            str(q): calculate_sm2(
                quality=q,
                repetitions=current_repetitions,
                interval_days=current_interval,
                ease_factor=current_ease,
            ).interval_days
            for q in (0, 3, 4, 5)
        }

        buckets[stage].append(ReviewCardOut(
            flashcard_id=card.id,
            front=card.front,
            back=card.back,
            description=card.description,
            status=status_value,
            mode=mode,
            review_intervals=preview_intervals,
        ))

    if repaired:
        db.commit()

    selected = []
    for stage in ("aprendendo", "dominando_type", "dominando_speak", "concluido"):
        selected.extend(buckets[stage][:5])

    # Digitar/falar: língua nativa -> língua-alvo. A IA orienta os lados (inverte
    # se o card estiver salvo trocado e completa um lado vazio); em paralelo e
    # com cache, só para os cards que entram neste ciclo.
    typing_cards = [
        c for c in selected if c.mode == ReviewMode.type_pt or c.mode in _SPEAK_MODES
    ]
    oriented = orient_many(
        [(c.flashcard_id, c.front, c.back) for c in typing_cards], target_lang, native_lang
    )
    for c in typing_cards:
        c.target_text, c.native_text = oriented[c.flashcard_id]

    total_due = sum(len(items) for items in buckets.values())
    has_more = total_due > len(selected)

    return ReviewQueueOut(
        cards=selected,
        remaining_in_window=total_due,
        limit_per_window=REVIEW_CYCLE_SIZE,
        has_more=has_more,
    )


@router.post("/review/{flashcard_id}", response_model=ReviewResultOut)
def submit_review(
    flashcard_id: int,
    payload: ReviewSubmit,
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """
    Submissão de revisão — flip (Esqueci…Fácil) ou digitação (Dominando).
    Cada etapa agenda a próxima via SM-2 (next_review).
    """
    _require_student(student)

    flashcard = db.query(Flashcard).filter(Flashcard.id == flashcard_id).first()
    if not flashcard:
        raise HTTPException(status_code=404, detail="Flashcard não encontrado.")

    progress = (
        db.query(CardProgress)
        .filter(CardProgress.student_id == student.id, CardProgress.flashcard_id == flashcard_id)
        .first()
    )
    if not progress:
        # Card sendo revisado pela primeira vez: começa em "Aprendendo",
        # igual ao fluxo de vocab_words.py. Criar já como "concluido" aqui
        # travava o card nesse estágio para sempre, pois a promoção para
        # Dominando exige review_status == aprendendo.
        progress = CardProgress(
            student_id=student.id,
            flashcard_id=flashcard_id,
            review_status=ReviewCardStatus.aprendendo,
            review_mode=ReviewMode.flip,
        )
        db.add(progress)
        db.flush()

    # Normalize legacy/inconsistent records before deciding which UI mode
    # is allowed. In particular, Dominando + flip must become type_pt.
    _normalize_progress_mode(progress)
    mode = progress.review_mode or ReviewMode.flip

    # ── Digitação na língua-alvo (Dominando — type_pt) ─────────────────────
    if mode == ReviewMode.type_pt:
        if not payload.typed_answer or not payload.typed_answer.strip():
            raise HTTPException(status_code=422, detail="Digite sua resposta.")

        card_target, card_native = _card_sides(flashcard, student)
        expected = _strip_topic_label(card_native if student_language(student) == "mandarim" else card_target)
        judge_result = _check_typed_answer(
            given=payload.typed_answer,
            student=student,
            flashcard=flashcard,
        )
        is_correct = judge_result["correct"]
        quality = 5 if is_correct else 0

        _apply_sm2(progress, quality)

        if is_correct:
            # Só troca o modo de exercício (type_pt -> type_speak); o
            # next_review calculado pelo _apply_sm2 acima é respeitado,
            # igual às demais transições de etapa (Aprendendo -> Dominando).
            progress.review_mode = ReviewMode.type_speak

        db.add(ReviewLog(student_id=student.id, flashcard_id=flashcard_id))
        db.flush()
        maybe_award_flashcard_daily_bonus(db, student.id)
        db.commit()

        return ReviewResultOut(
            correct=is_correct,
            correct_answer=expected,
            review_status=progress.review_status,
            review_mode=progress.review_mode,
            reason=judge_result.get("reason"),
            confidence=judge_result.get("confidence"),
        )

    if mode in _SPEAK_MODES:
        raise HTTPException(
            status_code=422,
            detail="Use o envio de áudio para este exercício de pronúncia.",
        )

    # ── Flip (Aprendendo / Concluído) ─────────────────────────────────────
    if payload.quality is None:
        raise HTTPException(status_code=422, detail="Informe a avaliação (quality).")

    quality = payload.quality
    _apply_sm2(progress, quality)

    if progress.review_status is None:
        progress.review_status = ReviewCardStatus.concluido

    # Aprendendo + Fácil (1x) → Dominando (primeiro: digitar em português).
    if progress.review_status == ReviewCardStatus.aprendendo and quality == 5:
        progress.review_status = ReviewCardStatus.dominando
        progress.review_mode = ReviewMode.type_pt

    db.add(ReviewLog(student_id=student.id, flashcard_id=flashcard_id))
    db.flush()
    maybe_award_flashcard_daily_bonus(db, student.id)
    db.commit()

    return ReviewResultOut(
        correct=quality >= 3,
        review_status=progress.review_status,
        review_mode=progress.review_mode,
    )


@router.post("/review/{flashcard_id}/pronounce", response_model=FlashcardPronunciationResult)
async def pronounce_flashcard(
    flashcard_id: int,
    audio: UploadFile = File(...),
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """
    Prática opcional de pronúncia em flashcards.
    Não altera SM-2, não consome limite de revisão, não bloqueia avanço.
    """
    _require_student(student)
    flashcard = _require_assigned_flashcard(flashcard_id, student.id, db)

    audio_bytes = await audio.read()
    if len(audio_bytes) < 100:
        raise HTTPException(status_code=400, detail="Áudio muito curto ou inválido.")

    from app.pronunciation_limits import enforce_optional_pronunciation_limits, log_pronunciation_attempt

    enforce_optional_pronunciation_limits(db, student.id, audio_bytes)

    lang = student_language(student)
    speech_lang = _WHISPER_LANGUAGE.get(lang, "english")
    expected = flashcard.front

    # Mesma lógica de fallback já usada no exercício obrigatório de fala
    # (submit-speak) e nos Exercícios (submit-audio): a avaliação com
    # pontuação da Azure é um "melhor esforço" -- se ela não estiver
    # configurada/disponível, o teste de pronúncia continua funcionando
    # com transcrição (Whisper) + correção semântica por IA, só sem o
    # placar 0-100. Antes, qualquer falha da Azure aqui derrubava o botão
    # inteiro com erro 503, mesmo com tudo o mais funcionando -- por isso
    # "Testar pronúncia" parecia quebrado enquanto o resto (Exercícios,
    # exercício obrigatório de fala) continuava normal.
    try:
        assessment = assess_pronunciation(audio_bytes, speech_lang, expected)
        score = assessment["score"]
        logger.info(
            "Teste de pronúncia (flashcard %s): via Azure, score=%s, transcrito=%r",
            flashcard_id, score, assessment.get("transcribed_text"),
        )
        log_pronunciation_attempt(db, student.id)
        return FlashcardPronunciationResult(
            correct=score >= 70,
            correct_answer=expected,
            transcribed_text=assessment.get("transcribed_text") or None,
            feedback_title=assessment.get("feedback_title"),
            reason=assessment.get("feedback_detail"),
            score=score,
            azure_pron_score=assessment.get("azure_pron_score"),
            word_scores=assessment.get("word_scores"),
            phoneme_scores=assessment.get("phoneme_scores"),
            phoneme_issues=assessment.get("phoneme_issues"),
            accuracy_score=assessment.get("accuracy_score"),
            fluency_score=assessment.get("fluency_score"),
            completeness_score=assessment.get("completeness_score"),
            prosody_score=assessment.get("prosody_score"),
        )
    except PronunciationAssessmentUnavailable:
        logger.warning("Avaliação de pronúncia (Azure) indisponível, usando fallback de transcrição + IA.")
    except Exception:
        logger.exception("Erro na avaliação de pronúncia de flashcard (Azure); usando fallback.")

    try:
        transcribed_text = transcribe(audio_bytes, speech_lang) or ""
    except Exception as exc:
        logger.exception("Erro na transcrição de fallback do teste de pronúncia")
        raise HTTPException(status_code=500, detail=f"Erro na transcrição: {exc}") from exc

    judge_result = _judge_spoken_answer(
        student=student,
        expected=expected,
        given=transcribed_text,
        context=flashcard.back,
    )
    logger.info(
        "Teste de pronúncia (flashcard %s): via fallback (sem Azure), esperado=%r, transcrito=%r, correct=%s, motivo=%r",
        flashcard_id, expected, transcribed_text, judge_result["correct"], judge_result.get("reason"),
    )
    log_pronunciation_attempt(db, student.id)

    return FlashcardPronunciationResult(
        correct=judge_result["correct"],
        correct_answer=expected,
        transcribed_text=transcribed_text or None,
        feedback_title=None,
        reason=judge_result.get("reason"),
        score=None,
        word_scores=None,
    )


@router.post("/review/{flashcard_id}/submit-speak", response_model=ReviewResultOut)
async def submit_speak_review(
    flashcard_id: int,
    audio: UploadFile = File(...),
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """
    Exercício obrigatório de pronúncia (Dominando — type_speak):
    frase em português, aluno fala na língua-alvo. Atualiza SM-2.
    """
    _require_student(student)

    flashcard = _require_assigned_flashcard(flashcard_id, student.id, db)

    progress = (
        db.query(CardProgress)
        .filter(CardProgress.student_id == student.id, CardProgress.flashcard_id == flashcard_id)
        .first()
    )
    if not progress:
        raise HTTPException(status_code=422, detail="Este card ainda não está em modo de pronúncia.")

    mode = progress.review_mode or ReviewMode.flip
    if mode not in _SPEAK_MODES:
        raise HTTPException(status_code=422, detail="Este card não está no exercício de pronúncia.")

    audio_bytes = await audio.read()
    if len(audio_bytes) < 100:
        raise HTTPException(status_code=400, detail="Áudio muito curto ou inválido.")

    lang = student_language(student)
    whisper_lang = _WHISPER_LANGUAGE.get(lang, "english")

    try:
        transcribed_text = transcribe(audio_bytes, whisper_lang)
    except Exception as exc:
        logger.exception("Erro na transcrição do exercício de pronúncia")
        raise HTTPException(status_code=500, detail=f"Erro na transcrição: {exc}")

    transcribed_text = transcribed_text or ""
    expected, native_text = _card_sides(flashcard, student)
    judge_result = _judge_spoken_answer(
        student=student,
        expected=expected,
        given=transcribed_text,
        context=native_text,
    )
    is_correct = judge_result["correct"]
    quality = 5 if is_correct else 0

    # Analisador visual de pronúncia: melhor
    # esforço — se a Azure não estiver configurada/disponível, seguimos só
    # com a correção semântica de sempre (transcrição + IA), sem quebrar o
    # exercício obrigatório de falar.
    score = None
    word_scores = None
    feedback_title = None
    try:
        assessment = assess_pronunciation(audio_bytes, whisper_lang, expected)
        score = assessment.get("score")
        word_scores = assessment.get("word_scores")
        feedback_title = assessment.get("feedback_title")
    except PronunciationAssessmentUnavailable:
        pass
    except Exception:
        logger.exception("Falha ao gerar análise visual de pronúncia (submit-speak) — ignorando.")

    _apply_sm2(progress, quality)
    if is_correct:
        progress.review_status = ReviewCardStatus.concluido
        progress.review_mode = ReviewMode.flip

    db.add(ReviewLog(student_id=student.id, flashcard_id=flashcard_id))
    db.flush()
    maybe_award_flashcard_daily_bonus(db, student.id)
    db.commit()

    return ReviewResultOut(
        correct=is_correct,
        correct_answer=expected,
        review_status=progress.review_status,
        review_mode=progress.review_mode,
        reason=judge_result.get("reason"),
        confidence=judge_result.get("confidence"),
        transcribed_text=transcribed_text or None,
        score=score,
        word_scores=word_scores,
        phoneme_scores=assessment.get("phoneme_scores") if 'assessment' in locals() and assessment else None,
        phoneme_issues=assessment.get("phoneme_issues") if 'assessment' in locals() and assessment else None,
        azure_pron_score=assessment.get("azure_pron_score") if 'assessment' in locals() and assessment else None,
        accuracy_score=assessment.get("accuracy_score") if 'assessment' in locals() and assessment else None,
        fluency_score=assessment.get("fluency_score") if 'assessment' in locals() and assessment else None,
        completeness_score=assessment.get("completeness_score") if 'assessment' in locals() and assessment else None,
        prosody_score=assessment.get("prosody_score") if 'assessment' in locals() and assessment else None,
        feedback_title=feedback_title,
    )


# ============================================================
# PROFESSOR: vocabulário de um aluno específico (status de revisão)
# ============================================================

@router.get("/vocabulary/{student_id}", response_model=list[VocabularyItemOut])
def get_student_vocabulary(
    student_id: int,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    """Lista os flashcards atribuídos a um aluno, com o status de revisão (SM-2)."""
    student = db.query(User).filter(User.id == student_id, User.role == UserRole.aluno).first()
    if not student:
        raise HTTPException(status_code=404, detail="Aluno não encontrado.")

    now = datetime.utcnow()

    rows = (
        db.query(Flashcard, CardProgress)
        .join(FlashcardAssignment, FlashcardAssignment.flashcard_id == Flashcard.id)
        .outerjoin(
            CardProgress,
            (CardProgress.flashcard_id == Flashcard.id) & (CardProgress.student_id == student_id),
        )
        .filter(FlashcardAssignment.student_id == student_id)
        .order_by(Flashcard.created_at.desc())
        .all()
    )

    items = []
    for card, progress in rows:
        next_review = progress.next_review if progress else None
        is_due = next_review is None or next_review <= now
        items.append(
            VocabularyItemOut(
                flashcard_id=card.id,
                front=card.front,
                back=card.back,
                next_review=next_review,
                is_due=is_due,
                review_status=progress.review_status if progress else None,
                review_mode=progress.review_mode if progress else None,
            )
        )
    return items
