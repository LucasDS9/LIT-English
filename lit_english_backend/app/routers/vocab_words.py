"""
Rotas de "Aprender" (treino de vocabulário por reconhecimento/múltipla escolha):
- Professor: criar, listar, editar e excluir palavras (com atribuição por aluno)
- Aluno: aprender palavras NOVAS — sempre 4 opções (a certa + 3 distratores).
  Aprender exibe somente palavras ainda não aprendidas. O aluno decide
  separadamente quais palavras quer salvar como flashcards.
"""
import json
import logging
import random
import threading
from datetime import datetime

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.ai_judge import judge_answer
from app.auth import get_current_approved_user, get_current_professor
from app.database import get_db
from app.flashcard_judge import judge_flashcard_answer
from app.services.vocab_generator import LEVELS, VocabGenerationUnavailable, generate_words
from app.vocab_seed import AUTO_VOCAB
from app.models import (
    AccessType,
    User,
    UserRole,
    VocabWord,
    VocabWordAssignment,
    VocabWordProgress,
    VocabWordStatus,
)
from app.schemas import (
    FlashcardPronunciationResult,
    VocabLearnCardOut,
    VocabLearnQueueOut,
    VocabLearnResult,
    VocabLearnSubmit,
    VocabWordCreate,
    VocabWordOut,
    VocabWordProgressOut,
    VocabWordUpdate,
)

router = APIRouter(prefix="/vocab-words", tags=["Aprender"])

# Tamanho de cada lote buscado pela tela Aprender. A atividade continua
# automaticamente com o próximo lote, sem limite de palavras por sessão.
NEW_WORDS_PER_CYCLE = 10

# Categoria padrão da tela "Aprender". A fila aceita uma categoria
# explicitamente para que cada conteúdo liberado apareça separado no frontend.
ACTIVE_LEARN_CATEGORY = "palavras_essenciais"

logger = logging.getLogger(__name__)

# Geração automática (Groq): quando restam menos que AI_TOPUP_THRESHOLD palavras
# novas na fila do aluno, pedimos AI_BATCH_SIZE palavras novas. Só vale para a
# categoria padrão — as demais categorias (saudações, verbos, pronomes) são
# conteúdo fixo e curado.
AI_TOPUP_THRESHOLD = NEW_WORDS_PER_CYCLE
AI_BATCH_SIZE = 10
# O aluno só avança para o próximo nível CEFR depois de aprender essa
# quantidade de palavras do nível atual.
AI_LEVEL_ADVANCE_AFTER = 25
_ai_locks: dict[int, threading.Lock] = {}
_ai_locks_guard = threading.Lock()

# Separador interno dos distratores (a tradução pode conter vírgula, então
# não usamos vírgula aqui).
_DISTRACTOR_SEP = "|"


def _validate_student_ids(student_ids: list[int], db: Session) -> None:
    found = (
        db.query(User.id)
        .filter(User.id.in_(student_ids), User.role == UserRole.aluno)
        .count()
    )
    if found != len(set(student_ids)):
        raise HTTPException(status_code=404, detail="Um ou mais alunos selecionados não foram encontrados.")


def student_language(student: User) -> str:
    """
    A que língua-alvo um aluno pertence, pra fins de conteúdo "nativo":
    - Curso normal (access_type=padrao): sempre "ingles".
    - Acesso Especial (access_type=especial): a língua escolhida no
      cadastro (target_language) — ex.: "italiano".
    """
    if student.target_language:
        return student.target_language.strip().lower()
    return "ingles"


def _all_approved_student_ids_for_language(language: str, db: Session) -> list[int]:
    language = (language or "ingles").strip().lower()
    students = (
        db.query(User)
        .filter(User.role == UserRole.aluno, User.is_approved.is_(True))
        .all()
    )
    return [s.id for s in students if student_language(s) == language]


def _resolve_student_ids(student_ids: list[int] | None, language: str, db: Session) -> list[int]:
    """Sem `student_ids`, a palavra fica nativa: vai pra todos os alunos
    aprovados agora cuja língua bate com `language` (e os aprovados depois
    recebem via approve_student)."""
    if not student_ids:
        return _all_approved_student_ids_for_language(language, db)
    _validate_student_ids(student_ids, db)
    return student_ids


def _validate_example_or_tip(example_sentence: str | None, tip: str | None) -> tuple[str | None, str | None]:
    example_sentence = (example_sentence or "").strip() or None
    tip = (tip or "").strip() or None
    if not example_sentence and not tip:
        raise HTTPException(
            status_code=422,
            detail="Informe uma frase de exemplo (example_sentence) ou uma dica (tip).",
        )
    return example_sentence, tip


def _validate_distractors(distractors: list[str], translation: str) -> list[str]:
    cleaned = [d.strip() for d in distractors if d.strip()]
    if len(cleaned) != 3:
        raise HTTPException(status_code=422, detail="Informe exatamente 3 opções erradas (distratores).")
    if any(d.lower() == translation.strip().lower() for d in cleaned):
        raise HTTPException(
            status_code=422,
            detail="Um dos distratores é igual à tradução correta — as 4 opções precisam ser diferentes.",
        )
    return cleaned


def _pack_distractors(distractors: list[str]) -> str:
    return _DISTRACTOR_SEP.join(distractors)


def _unpack_distractors(raw: str) -> list[str]:
    return [d for d in raw.split(_DISTRACTOR_SEP) if d]


def _to_word_out(word: VocabWord) -> VocabWordOut:
    return VocabWordOut(
        id=word.id,
        word=word.word,
        part_of_speech=word.part_of_speech,
        translation=word.translation,
        example_sentence=word.example_sentence,
        tip=word.tip,
        distractors=_unpack_distractors(word.distractors),
        explanation=word.explanation,
        language=word.language,
        category=word.category,
        level=word.level,
        example_sentences=(json.loads(word.example_sentences) if word.example_sentences else []),
        pinyin=word.pinyin,
        example_pinyin_sentences=(json.loads(word.example_pinyin_sentences) if word.example_pinyin_sentences else []),
        example_translations=(json.loads(word.example_translations) if word.example_translations else []),
        created_at=word.created_at,
        students=[{"id": s.id, "name": s.name} for s in word.students],
    )


def _ensure_auto_vocab_for_student(student: User, db: Session) -> None:
    """Cria/atribui automaticamente o núcleo de vocabulário da língua do aluno.

    Isso roda sob demanda ao abrir Aprender, portanto novos alunos não dependem
    de um seed manual ou de uma lista de IDs de alunos.
    """
    language = student_language(student)
    catalog = AUTO_VOCAB.get(language, [])
    if not catalog:
        return

    for item in catalog:
        word = (
            db.query(VocabWord)
            .filter(VocabWord.language == language, VocabWord.word == item.word)
            .first()
        )
        if not word:
            word = VocabWord(
                word=item.word,
                part_of_speech=item.part_of_speech,
                translation=item.translation,
                example_sentence=item.example_sentence,
                example_sentences=json.dumps(list(item.example_sentences), ensure_ascii=False),
                pinyin=item.pinyin or None,
                example_pinyin_sentences=json.dumps(list(item.example_pinyin_sentences), ensure_ascii=False) if any(item.example_pinyin_sentences) else None,
                example_translations=json.dumps(list(item.example_translations), ensure_ascii=False) if any(item.example_translations) else None,
                tip=None,
                distractors=_pack_distractors(list(item.distractors)),
                explanation=None,
                language=language,
                category=ACTIVE_LEARN_CATEGORY,
                level=item.level,
            )
            db.add(word)
            db.flush()

        assignment = (
            db.query(VocabWordAssignment)
            .filter(
                VocabWordAssignment.word_id == word.id,
                VocabWordAssignment.student_id == student.id,
            )
            .first()
        )
        # Backfill das frases para palavras criadas antes deste campo (ou
        # quando o catálogo passou a ter mais frases: 1 principal + 3 exemplos).
        try:
            stored_sentences = json.loads(word.example_sentences) if word.example_sentences else []
        except (TypeError, ValueError):
            stored_sentences = []
        if len(stored_sentences) < len(item.example_sentences):
            word.example_sentences = json.dumps(list(item.example_sentences), ensure_ascii=False)

        if not assignment:
            db.add(VocabWordAssignment(word_id=word.id, student_id=student.id))

    db.commit()


def _count_new_words(student: User, language: str, category: str, db: Session) -> int:
    assigned = db.query(VocabWordAssignment.word_id).filter(VocabWordAssignment.student_id == student.id)
    attempted = db.query(VocabWordProgress.word_id).filter(VocabWordProgress.student_id == student.id)
    return (
        db.query(VocabWord)
        .filter(VocabWord.id.in_(assigned), VocabWord.language == language, VocabWord.category == category)
        .filter(~VocabWord.id.in_(attempted))
        .count()
    )


def _next_ai_level(student: User, language: str, category: str, db: Session) -> str:
    """Nível CEFR das próximas palavras geradas, conforme o que o aluno já aprendeu."""
    for level in LEVELS[:-1]:
        learned = (
            db.query(VocabWordProgress)
            .join(VocabWord, VocabWord.id == VocabWordProgress.word_id)
            .filter(
                VocabWordProgress.student_id == student.id,
                VocabWordProgress.first_correct_at.isnot(None),
                VocabWord.language == language,
                VocabWord.category == category,
                VocabWord.level == level,
            )
            .count()
        )
        if learned < AI_LEVEL_ADVANCE_AFTER:
            return level
    return LEVELS[-1]


def _top_up_ai_vocab(student: User, category: str, db: Session) -> None:
    """Gera palavras novas via Groq quando a fila do aluno está acabando.

    Nunca derruba a tela Aprender: se a Groq falhar, o aluno segue com as
    palavras que já tem e a geração é tentada de novo na próxima abertura.
    """
    language = student_language(student)
    if category != ACTIVE_LEARN_CATEGORY:
        return
    if _count_new_words(student, language, category, db) >= AI_TOPUP_THRESHOLD:
        return

    with _ai_locks_guard:
        lock = _ai_locks.setdefault(student.id, threading.Lock())
    # Duas abas abrindo ao mesmo tempo não geram dois lotes.
    if not lock.acquire(blocking=False):
        return
    try:
        db.expire_all()
        if _count_new_words(student, language, category, db) >= AI_TOPUP_THRESHOLD:
            return

        known = [
            w for (w,) in db.query(VocabWord.word)
            .join(VocabWordAssignment, VocabWordAssignment.word_id == VocabWord.id)
            .filter(VocabWordAssignment.student_id == student.id, VocabWord.language == language)
            .all()
        ]
        level = _next_ai_level(student, language, category, db)
        try:
            generated = generate_words(language, level, AI_BATCH_SIZE, known)
        except VocabGenerationUnavailable as exc:
            logger.warning("Geração automática de vocabulário indisponível: %s", exc)
            return

        for item in generated:
            word = (
                db.query(VocabWord)
                .filter(VocabWord.language == language, VocabWord.word == item.word)
                .first()
            )
            if not word:
                word = VocabWord(
                    word=item.word,
                    part_of_speech=item.part_of_speech,
                    translation=item.translation,
                    example_sentence=item.example_sentence,
                    example_sentences=json.dumps(list(item.example_sentences), ensure_ascii=False),
                    pinyin=item.pinyin or None,
                    example_pinyin_sentences=json.dumps(list(item.example_pinyin_sentences), ensure_ascii=False) if any(item.example_pinyin_sentences) else None,
                    example_translations=json.dumps(list(item.example_translations), ensure_ascii=False) if any(item.example_translations) else None,
                    tip=None,
                    distractors=_pack_distractors(list(item.distractors)),
                    explanation=None,
                    language=language,
                    category=category,
                    level=item.level,
                )
                db.add(word)
                db.flush()
            exists = (
                db.query(VocabWordAssignment)
                .filter(VocabWordAssignment.word_id == word.id, VocabWordAssignment.student_id == student.id)
                .first()
            )
            if not exists:
                db.add(VocabWordAssignment(word_id=word.id, student_id=student.id))
        db.commit()
        logger.info("Geradas %d palavras (%s, %s) para o aluno %s.", len(generated), language, level, student.id)
    except Exception:
        db.rollback()
        logger.exception("Erro ao gerar vocabulário automaticamente.")
    finally:
        lock.release()


# ============================================================
# PROFESSOR: CRUD de palavras
# ============================================================

@router.post("", response_model=VocabWordOut, status_code=status.HTTP_201_CREATED)
def create_vocab_word(
    data: VocabWordCreate,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    language = (data.language or "ingles").strip().lower()
    category = (data.category or ACTIVE_LEARN_CATEGORY).strip().lower()
    student_ids = _resolve_student_ids(data.student_ids, language, db)
    if not student_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Nenhum aluno aprovado encontrado para atribuir a palavra (língua: {language}).",
        )
    distractors = _validate_distractors(data.distractors, data.translation)
    example_sentence, tip = _validate_example_or_tip(data.example_sentence, data.tip)

    word = VocabWord(
        word=data.word.strip(),
        part_of_speech=data.part_of_speech.strip(),
        translation=data.translation.strip(),
        example_sentence=example_sentence,
        pinyin=(data.pinyin or "").strip() or None,
        example_pinyin_sentences=json.dumps(data.example_pinyin_sentences, ensure_ascii=False) if data.example_pinyin_sentences else None,
        example_translations=json.dumps(data.example_translations, ensure_ascii=False) if data.example_translations else None,
        tip=tip,
        distractors=_pack_distractors(distractors),
        explanation=(data.explanation or "").strip() or None,
        language=language,
        category=category,
        level=(data.level or "A1").strip().upper(),
    )
    db.add(word)
    db.flush()

    for student_id in set(student_ids):
        db.add(VocabWordAssignment(word_id=word.id, student_id=student_id))

    db.commit()
    db.refresh(word)
    return _to_word_out(word)


@router.get("", response_model=list[VocabWordOut])
def list_vocab_words(
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    """Lista todas as palavras cadastradas (visão do professor)."""
    words = db.query(VocabWord).order_by(VocabWord.created_at.desc()).all()
    return [_to_word_out(w) for w in words]


@router.put("/{word_id}", response_model=VocabWordOut)
def update_vocab_word(
    word_id: int,
    data: VocabWordUpdate,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    word = db.query(VocabWord).filter(VocabWord.id == word_id).first()
    if not word:
        raise HTTPException(status_code=404, detail="Palavra não encontrada.")

    if data.word is not None:
        word.word = data.word.strip()
    if data.part_of_speech is not None:
        word.part_of_speech = data.part_of_speech.strip()
    if data.example_sentence is not None:
        word.example_sentence = data.example_sentence.strip() or None
    if data.pinyin is not None:
        word.pinyin = data.pinyin.strip() or None
    if data.example_pinyin_sentences is not None:
        word.example_pinyin_sentences = json.dumps(data.example_pinyin_sentences, ensure_ascii=False) if data.example_pinyin_sentences else None
    if data.example_translations is not None:
        word.example_translations = json.dumps(data.example_translations, ensure_ascii=False) if data.example_translations else None
    if data.tip is not None:
        word.tip = data.tip.strip() or None
    if data.explanation is not None:
        word.explanation = data.explanation.strip() or None
    if not (word.example_sentence or word.tip):
        raise HTTPException(
            status_code=422,
            detail="Informe uma frase de exemplo (example_sentence) ou uma dica (tip).",
        )

    new_translation = data.translation.strip() if data.translation is not None else word.translation
    if data.distractors is not None:
        distractors = _validate_distractors(data.distractors, new_translation)
        word.distractors = _pack_distractors(distractors)
    elif data.translation is not None:
        _validate_distractors(_unpack_distractors(word.distractors), new_translation)
    if data.translation is not None:
        word.translation = new_translation

    if data.language is not None:
        word.language = data.language.strip().lower()

    if data.category is not None:
        word.category = data.category.strip().lower()
    if data.level is not None:
        word.level = data.level.strip().upper()

    if data.student_ids is not None:
        if len(data.student_ids) == 0:
            raise HTTPException(status_code=400, detail="Selecione ao menos um aluno.")
        _validate_student_ids(data.student_ids, db)
        db.query(VocabWordAssignment).filter(VocabWordAssignment.word_id == word.id).delete()
        for student_id in set(data.student_ids):
            db.add(VocabWordAssignment(word_id=word.id, student_id=student_id))

    db.commit()
    db.refresh(word)
    return _to_word_out(word)


@router.delete("/{word_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_vocab_word(
    word_id: int,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    word = db.query(VocabWord).filter(VocabWord.id == word_id).first()
    if not word:
        raise HTTPException(status_code=404, detail="Palavra não encontrada.")

    db.query(VocabWordProgress).filter(VocabWordProgress.word_id == word_id).delete()
    db.delete(word)
    db.commit()
    return None


# ============================================================
# ALUNO: sessão de aprendizado (múltipla escolha, sempre 4 opções)
# ============================================================

def _require_student(user: User) -> None:
    if user.role != UserRole.aluno:
        raise HTTPException(status_code=403, detail="Apenas alunos podem usar o treino de vocabulário.")


def _build_options(word: VocabWord) -> list[str]:
    options = [word.translation] + _unpack_distractors(word.distractors)
    random.shuffle(options)
    return options


@router.get("/learn/categories")
def get_learn_categories(
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """Retorna as categorias de vocabulário realmente atribuídas ao aluno,
    separadas com total e progresso para a tela Aprender."""
    _require_student(student)
    language = student_language(student)
    _ensure_auto_vocab_for_student(student, db)

    rows = (
        db.query(VocabWord.category)
        .join(VocabWordAssignment, VocabWordAssignment.word_id == VocabWord.id)
        .filter(
            VocabWordAssignment.student_id == student.id,
            VocabWord.language == language,
        )
        .distinct()
        .all()
    )

    categories = [row[0] for row in rows if row[0]]
    preferred_order = [
        "saudacoes",
        "verbos_essenciais_pt1",
        "verbos_essenciais_pt2",
        "pronomes",
        "verbos_pt3",
    ]
    categories.sort(key=lambda c: (preferred_order.index(c) if c in preferred_order else len(preferred_order), c))

    result = []
    for cat in categories:
        total_assigned = (
            db.query(VocabWordAssignment)
            .join(VocabWord, VocabWord.id == VocabWordAssignment.word_id)
            .filter(
                VocabWordAssignment.student_id == student.id,
                VocabWord.language == language,
                VocabWord.category == cat,
            )
            .count()
        )
        total_learned = (
            db.query(VocabWordProgress)
            .join(VocabWord, VocabWord.id == VocabWordProgress.word_id)
            .filter(
                VocabWordProgress.student_id == student.id,
                VocabWordProgress.first_correct_at.isnot(None),
                VocabWord.language == language,
                VocabWord.category == cat,
            )
            .count()
        )
        result.append({
            "category": cat,
            "total_assigned": total_assigned,
            "total_learned": min(total_learned, total_assigned),
        })

    return result


@router.get("/learn/next", response_model=VocabLearnQueueOut)
def get_learn_queue(
    category: str = Query(ACTIVE_LEARN_CATEGORY),
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """
    Monta a sessão de Aprender nesta ordem:
      1) até 15 palavras novas (nunca respondidas)
      2) palavras erradas anteriormente (sem primeiro acerto) — aparecem
         depois das novas; o frontend também pode recolocá-las ao fim da
         sessão atual quando o aluno erra de novo.

    Só entram palavras da língua-alvo do próprio aluno (`student_language`)
    e da categoria solicitada pela tela Aprender. Assim cada categoria
    mantém sua própria fila e seu próprio progresso.
    """
    _require_student(student)
    language = student_language(student)
    _ensure_auto_vocab_for_student(student, db)
    category = (category or ACTIVE_LEARN_CATEGORY).strip().lower()
    _top_up_ai_vocab(student, category, db)

    assigned_subquery = db.query(VocabWordAssignment.word_id).filter(
        VocabWordAssignment.student_id == student.id
    )
    attempted_subquery = db.query(VocabWordProgress.word_id).filter(
        VocabWordProgress.student_id == student.id
    )

    new_words = (
        db.query(VocabWord)
        .filter(VocabWord.id.in_(assigned_subquery))
        .filter(VocabWord.language == language)
        .filter(VocabWord.category == category)
        .filter(~VocabWord.id.in_(attempted_subquery))
        .all()
    )
    random.shuffle(new_words)
    new_words = new_words[:NEW_WORDS_PER_CYCLE]

    already_in_cycle_ids = [w.id for w in new_words]
    wrong_words = (
        db.query(VocabWord)
        .join(VocabWordProgress, VocabWordProgress.word_id == VocabWord.id)
        .filter(VocabWordProgress.student_id == student.id)
        .filter(VocabWordProgress.first_correct_at.is_(None))
        .filter(VocabWord.language == language)
        .filter(VocabWord.category == category)
        .filter(~VocabWord.id.in_(already_in_cycle_ids))
        .order_by(VocabWordProgress.last_reviewed.asc())
        .all()
    )

    cycle_words = new_words + wrong_words
    cards = [
        VocabLearnCardOut(
            word_id=w.id,
            word=w.word,
            part_of_speech=w.part_of_speech,
            example_sentence=w.example_sentence,
            example_sentences=(json.loads(w.example_sentences) if w.example_sentences else []),
            pinyin=w.pinyin,
            example_pinyin_sentences=(json.loads(w.example_pinyin_sentences) if w.example_pinyin_sentences else []),
            example_translations=(json.loads(w.example_translations) if w.example_translations else []),
            tip=w.tip,
            translation=w.translation,
            options=_build_options(w),
            level=w.level,
            language=w.language,
        )
        for w in cycle_words
    ]

    total_assigned = (
        db.query(VocabWordAssignment)
        .join(VocabWord, VocabWord.id == VocabWordAssignment.word_id)
        .filter(
            VocabWordAssignment.student_id == student.id,
            VocabWord.language == language,
            VocabWord.category == category,
        )
        .count()
    )
    total_learned = (
        db.query(VocabWordProgress)
        .join(VocabWord, VocabWord.id == VocabWordProgress.word_id)
        .filter(
            VocabWordProgress.student_id == student.id,
            VocabWordProgress.first_correct_at.isnot(None),
            VocabWord.language == language,
            VocabWord.category == category,
        )
        .count()
    )

    return VocabLearnQueueOut(
        cards=cards,
        total_assigned=total_assigned,
        total_learned=total_learned,
        new_words_count=len(new_words),
    )


@router.post("/learn/{word_id}", response_model=VocabLearnResult)
def submit_learn_answer(
    word_id: int,
    payload: VocabLearnSubmit,
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """O aluno escolheu uma das 4 opções. No primeiro acerto, a palavra
    sai de Aprender e entra em Revisar como flashcard."""
    _require_student(student)

    word = db.query(VocabWord).filter(VocabWord.id == word_id).first()
    if not word:
        raise HTTPException(status_code=404, detail="Palavra não encontrada.")

    assigned = (
        db.query(VocabWordAssignment)
        .filter(VocabWordAssignment.word_id == word_id, VocabWordAssignment.student_id == student.id)
        .first()
    )
    if not assigned:
        raise HTTPException(status_code=403, detail="Esta palavra não está disponível para você.")

    progress = (
        db.query(VocabWordProgress)
        .filter(VocabWordProgress.student_id == student.id, VocabWordProgress.word_id == word_id)
        .first()
    )
    if progress and progress.first_correct_at:
        raise HTTPException(
            status_code=409,
            detail="Esta palavra já foi aprendida e não está mais disponível em Aprender.",
        )

    is_correct = payload.selected_option.strip().lower() == word.translation.strip().lower()
    now = datetime.utcnow()

    if not progress:
        progress = VocabWordProgress(
            student_id=student.id,
            word_id=word_id,
            correct_streak=0,
        )
        db.add(progress)

    progress.last_reviewed = now

    if is_correct:
        # Acertar no Learn apenas registra que a palavra foi aprendida.
        # NÃO cria, atribui ou move nenhum flashcard para Revisar.
        progress.first_correct_at = now
        progress.status = VocabWordStatus.aprendida
        progress.correct_streak = (progress.correct_streak or 0) + 1
    else:
        progress.status = VocabWordStatus.nova
        progress.correct_streak = 0

    db.commit()

    return VocabLearnResult(
        correct=is_correct,
        correct_answer=word.translation,
        explanation=word.explanation,
        graduated_to_review=False,
    )


@router.post("/learn/{word_id}/pronounce", response_model=FlashcardPronunciationResult)
async def pronounce_vocab_word(
    word_id: int,
    audio: UploadFile = File(...),
    db: Session = Depends(get_db),
    student: User = Depends(get_current_approved_user),
):
    """
    Prática opcional de pronúncia na tela Aprender.
    Não altera progresso nem acerto do card.
    """
    _require_student(student)

    word = db.query(VocabWord).filter(VocabWord.id == word_id).first()
    if not word:
        raise HTTPException(status_code=404, detail="Palavra não encontrada.")

    assigned = (
        db.query(VocabWordAssignment)
        .filter(VocabWordAssignment.word_id == word_id, VocabWordAssignment.student_id == student.id)
        .first()
    )
    if not assigned:
        raise HTTPException(status_code=403, detail="Esta palavra não está disponível para você.")

    from app.routers.pronunciation import PronunciationAssessmentUnavailable, assess_pronunciation

    audio_bytes = await audio.read()
    if len(audio_bytes) < 100:
        raise HTTPException(status_code=400, detail="Áudio muito curto ou inválido.")

    from app.pronunciation_limits import enforce_optional_pronunciation_limits, log_pronunciation_attempt

    enforce_optional_pronunciation_limits(db, student.id, audio_bytes)

    lang = student_language(student)
    speech_lang_map = {"ingles": "english", "italiano": "italian", "frances": "french"}
    speech_lang = speech_lang_map.get(lang, "english")
    expected = word.word

    try:
        assessment = assess_pronunciation(audio_bytes, speech_lang, expected)
    except PronunciationAssessmentUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erro na avaliação de pronúncia: {exc}") from exc

    score = assessment["score"]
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


# ============================================================
# PROFESSOR: vocabulário (Aprender) de um aluno específico
# ============================================================

def _professor_status_label(progress: VocabWordProgress | None) -> VocabWordStatus:
    if not progress:
        return VocabWordStatus.nova
    if progress.first_correct_at:
        return VocabWordStatus.aprendida
    return VocabWordStatus.nova


@router.get("/vocabulary/{student_id}", response_model=list[VocabWordProgressOut])
def get_student_vocab_progress(
    student_id: int,
    db: Session = Depends(get_db),
    _professor: User = Depends(get_current_professor),
):
    """Lista as palavras atribuídas a um aluno, com o status atual."""
    student = db.query(User).filter(User.id == student_id, User.role == UserRole.aluno).first()
    if not student:
        raise HTTPException(status_code=404, detail="Aluno não encontrado.")

    rows = (
        db.query(VocabWord, VocabWordProgress)
        .join(VocabWordAssignment, VocabWordAssignment.word_id == VocabWord.id)
        .outerjoin(
            VocabWordProgress,
            (VocabWordProgress.word_id == VocabWord.id) & (VocabWordProgress.student_id == student_id),
        )
        .filter(VocabWordAssignment.student_id == student_id)
        .order_by(VocabWord.created_at.desc())
        .all()
    )

    now = datetime.utcnow()
    items = []
    for word, progress in rows:
        items.append(
            VocabWordProgressOut(
                word_id=word.id,
                word=word.word,
                part_of_speech=word.part_of_speech,
                translation=word.translation,
                status=_professor_status_label(progress),
                next_review=progress.next_review if progress else now,
            )
        )
    return items


def migrate_legacy_vocab_progress(db: Session) -> None:
    """Normaliza progresso legado do Learn sem criar flashcards.

    Versões antigas podiam marcar palavras como em_revisao/aprendida.
    Aqui apenas preservamos o fato de que a palavra já foi aprendida;
    a criação do flashcard agora depende exclusivamente da ação explícita
    do aluno.
    """
    legacy_rows = (
        db.query(VocabWordProgress)
        .filter(
            VocabWordProgress.first_correct_at.isnot(None),
            VocabWordProgress.status == VocabWordStatus.em_revisao,
        )
        .all()
    )
    for progress in legacy_rows:
        progress.status = VocabWordStatus.aprendida
        progress.correct_streak = progress.correct_streak or 1

    db.commit()
