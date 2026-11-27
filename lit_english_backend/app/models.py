"""
Modelos do banco de dados.
"""
import enum
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    JSON,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base


class UserRole(str, enum.Enum):
    professor = "professor"
    aluno = "aluno"


class AccessType(str, enum.Enum):
    """
    Como o aluno entrou na plataforma:
      - padrao: cadastro normal (tela "Entrar como aluno"), acesso completo
        (inclui o menu de Exercícios).
      - especial: cadastro pela tela "Acesso Especial", escolhe língua nativa
        e língua-alvo; ainda sem conteúdo de exercícios, então esse menu fica
        oculto pra esse tipo de aluno.
    """
    padrao = "padrao"
    especial = "especial"


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    email = Column(String, unique=True, index=True, nullable=False)
    whatsapp = Column(String, nullable=True)
    hashed_password = Column(String, nullable=False)
    role = Column(Enum(UserRole), nullable=False, default=UserRole.aluno)
    is_approved = Column(Boolean, default=False, nullable=False)
    access_type = Column(Enum(AccessType), nullable=False, default=AccessType.padrao)
    native_language = Column(String, nullable=True)   # só preenchido quando access_type == especial
    target_language = Column(String, nullable=True)   # idem — ver ALLOWED_TARGET_LANGUAGES em schemas.py
    age = Column(Integer, nullable=True)
    nationality = Column(String, nullable=True)
    # Plano escolhido no cadastro de usuário normal: "free", "premium" ou "pro".
    # Nulo para contas antigas e para alunos (que entram com código). Por
    # enquanto é só um rótulo — nada é cobrado nem bloqueado por plano.
    plan = Column(String, nullable=True)
    # Código promocional informado no cadastro (5 caracteres).
    promo_code = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class RegistrationCode(Base):
    """Código de cadastro de aluno, de uso único."""
    __tablename__ = "registration_codes"
    id = Column(Integer, primary_key=True, index=True)
    code_hash = Column(String(64), unique=True, nullable=False, index=True)
    # Valor reversivelmente criptografado para o professor poder revelar o código.
    code_encrypted = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime, nullable=True)
    used_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


class RegistrationAttempt(Base):
    """Tentativas inválidas persistidas para limitar abuso por IP."""
    __tablename__ = "registration_attempts"
    id = Column(Integer, primary_key=True, index=True)
    ip_address = Column(String(64), nullable=False, index=True)
    attempted_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)


class StarterFlashcard(Base):
    """Catálogo de flashcards sugeridos no primeiro acesso ao Aprender."""
    __tablename__ = "starter_flashcards"
    __table_args__ = (UniqueConstraint("source_language", "language", "front", "back", name="uq_starter_source_target_front_back"),)

    id = Column(Integer, primary_key=True, index=True)
    source_language = Column(String, nullable=False, index=True, default="pt", server_default="pt")
    language = Column(String, nullable=False, index=True)
    front = Column(Text, nullable=False)
    back = Column(Text, nullable=False)
    description = Column(Text, nullable=True)
    placeholders = Column(JSON, nullable=True)
    category = Column(String, nullable=False, default="saudacoes", server_default="saudacoes")
    active = Column(Boolean, nullable=False, default=True, server_default="true")
    created_at = Column(DateTime, default=datetime.utcnow)


class FlashcardSource(str, enum.Enum):
    """
    Quem originou o flashcard:
      - professor: criado pelo professor (CRUD manual ou decks em lote) —
        tem prioridade na fila de revisão.
      - aluno: criado pelo próprio aluno (botão "Adicionar flashcard",
        popup de vocabulário do Read and Listen, ou resposta salva em Q&A).
    """
    professor = "professor"
    aluno = "aluno"


class Flashcard(Base):
    __tablename__ = "flashcards"

    id = Column(Integer, primary_key=True, index=True)
    front = Column(Text, nullable=False)
    back = Column(Text, nullable=False)
    description = Column(Text, nullable=True)
    # Origem do card — usada para priorizar os flashcards do professor na
    # fila de revisão (ver get_review_queue em routers/flashcards.py).
    source = Column(Enum(FlashcardSource), nullable=False, default=FlashcardSource.professor, server_default="professor")
    created_at = Column(DateTime, default=datetime.utcnow)

    assignments = relationship(
        "FlashcardAssignment", cascade="all, delete-orphan", passive_deletes=True, backref="flashcard"
    )

    @property
    def students(self):
        return [a.student for a in self.assignments]


class FlashcardAssignment(Base):
    """Define para qual(is) aluno(s) um flashcard é direcionado."""
    __tablename__ = "flashcard_assignments"
    __table_args__ = (UniqueConstraint("flashcard_id", "student_id", name="uq_flashcard_student"),)

    id = Column(Integer, primary_key=True, index=True)
    flashcard_id = Column(Integer, ForeignKey("flashcards.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    assigned_at = Column(DateTime, default=datetime.utcnow)

    student = relationship("User")


# ── Lote (deck) de flashcards ──────────────────────────────────────────────
# Um lote agrupa N flashcards enviados numa mesma ação "Enviar" pelo
# professor. Espelha o mesmo padrão usado no histórico de exercícios
# (ExerciseBatch / ExerciseBatchItem / ExerciseBatchStudent).

class FlashcardBatch(Base):
    """Lote de flashcards enviados de uma vez (aparece no Histórico)."""
    __tablename__ = "flashcard_batches"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)          # editável pelo professor
    sent_at = Column(DateTime, default=datetime.utcnow)

    items = relationship("FlashcardBatchItem", cascade="all, delete-orphan", passive_deletes=True, backref="batch")
    student_links = relationship("FlashcardBatchStudent", cascade="all, delete-orphan", passive_deletes=True, backref="batch")


class FlashcardBatchItem(Base):
    """Flashcard pertencente a um lote."""
    __tablename__ = "flashcard_batch_items"

    id = Column(Integer, primary_key=True, index=True)
    batch_id = Column(Integer, ForeignKey("flashcard_batches.id", ondelete="CASCADE"), nullable=False)
    flashcard_id = Column(Integer, ForeignKey("flashcards.id", ondelete="CASCADE"), nullable=False)

    flashcard = relationship("Flashcard")


class FlashcardBatchStudent(Base):
    """Aluno que recebeu um lote de flashcards."""
    __tablename__ = "flashcard_batch_students"

    id = Column(Integer, primary_key=True, index=True)
    batch_id = Column(Integer, ForeignKey("flashcard_batches.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)

    student = relationship("User")


class ReviewCardStatus(str, enum.Enum):
    """Progressão de domínio na tela Revisar (Aprendendo → Dominando → Concluído)."""
    aprendendo = "aprendendo"
    dominando = "dominando"
    concluido = "concluido"


class ReviewMode(str, enum.Enum):
    """Tipo de interação quando o card está devido (SM-2 agenda cada etapa)."""
    flip = "flip"                   # virar card + Esqueci/Difícil/Ok/Fácil
    type_pt = "type_pt"             # ver língua-alvo, digitar em português
    type_speak = "type_speak"       # ver português, falar na língua-alvo
    type_target = "type_target"     # legado — migrado para type_speak


class CardProgress(Base):
    __tablename__ = "card_progress"
    __table_args__ = (UniqueConstraint("student_id", "flashcard_id", name="uq_student_card"),)

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    flashcard_id = Column(Integer, ForeignKey("flashcards.id", ondelete="CASCADE"), nullable=False)
    repetitions = Column(Integer, default=0, nullable=False)
    interval_days = Column(Integer, default=0, nullable=False)
    ease_factor = Column(Float, default=2.5, nullable=False)
    next_review = Column(DateTime, default=datetime.utcnow, nullable=False)
    last_reviewed = Column(DateTime, nullable=True)
    # Progressão: Aprendendo → Dominando → Concluído.
    review_status = Column(Enum(ReviewCardStatus), nullable=True)
    # Qual exercício mostrar quando o card estiver devido (flip ou digitação).
    review_mode = Column(Enum(ReviewMode), nullable=False, default=ReviewMode.flip, server_default="flip")
    correct_streak = Column(Integer, default=0, nullable=False)
    flashcard = relationship("Flashcard")


class ReviewLog(Base):
    __tablename__ = "review_logs"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    flashcard_id = Column(Integer, ForeignKey("flashcards.id", ondelete="CASCADE"), nullable=False)
    reviewed_at = Column(DateTime, default=datetime.utcnow, nullable=False)




class VocabWordStatus(str, enum.Enum):
    nova = "nova"
    em_revisao = "em_revisao"
    aprendida = "aprendida"


class VocabWord(Base):
    """Palavra/expressão disponível em Aprender para uma língua-alvo."""
    __tablename__ = "vocab_words"

    id = Column(Integer, primary_key=True, index=True)
    word = Column(String, nullable=False)
    part_of_speech = Column(String, nullable=False)
    translation = Column(String, nullable=False)
    example_sentence = Column(Text, nullable=True)
    # Três exemplos contextualizados exibidos em "Ver mais 3 exemplos".
    # Armazenados como JSON para manter compatibilidade com o schema atual.
    example_sentences = Column(Text, nullable=True)
    pinyin = Column(Text, nullable=True)
    example_pinyin_sentences = Column(Text, nullable=True)
    example_translations = Column(Text, nullable=True)
    tip = Column(Text, nullable=True)
    distractors = Column(Text, nullable=False, default="")
    explanation = Column(Text, nullable=True)
    language = Column(String, nullable=False, index=True, default="ingles")
    category = Column(String, nullable=False, index=True, default="palavras_essenciais")
    level = Column(String, nullable=False, default="A1", index=True)
    review_flashcard_id = Column(Integer, ForeignKey("flashcards.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    review_flashcard = relationship("Flashcard", foreign_keys=[review_flashcard_id])
    assignments = relationship(
        "VocabWordAssignment",
        cascade="all, delete-orphan",
        passive_deletes=True,
        backref="word",
    )
    progress = relationship(
        "VocabWordProgress",
        cascade="all, delete-orphan",
        passive_deletes=True,
        backref="word",
    )

    @property
    def students(self):
        return [a.student for a in self.assignments]


class VocabWordAssignment(Base):
    __tablename__ = "vocab_word_assignments"
    __table_args__ = (UniqueConstraint("word_id", "student_id", name="uq_vocab_word_student"),)

    id = Column(Integer, primary_key=True, index=True)
    word_id = Column(Integer, ForeignKey("vocab_words.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    assigned_at = Column(DateTime, default=datetime.utcnow)

    student = relationship("User")


class VocabWordProgress(Base):
    __tablename__ = "vocab_word_progress"
    __table_args__ = (UniqueConstraint("student_id", "word_id", name="uq_vocab_progress_student_word"),)

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    word_id = Column(Integer, ForeignKey("vocab_words.id", ondelete="CASCADE"), nullable=False)
    status = Column(Enum(VocabWordStatus), nullable=False, default=VocabWordStatus.nova)
    last_reviewed = Column(DateTime, nullable=True)
    next_review = Column(DateTime, default=datetime.utcnow, nullable=False)
    first_correct_at = Column(DateTime, nullable=True)
    # Streak do progresso no Learn. Mantido separado do progresso dos flashcards.
    # O banco exige NOT NULL, então novos registros sempre começam em 0.
    correct_streak = Column(Integer, nullable=False, default=0, server_default="0")

    student = relationship("User")


class ReadingLevel(str, enum.Enum):
    A1 = "A1"
    A2 = "A2"
    B1 = "B1"
    B2 = "B2"
    C1 = "C1"
    C2 = "C2"


class ReadingText(Base):
    __tablename__ = "reading_texts"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    level = Column(Enum(ReadingLevel), nullable=False, default=ReadingLevel.A1)
    content = Column(Text, nullable=False)
    translation = Column(Text, nullable=True)
    # Textos padrão (is_default) aparecem para todos os alunos da língua-alvo
    # `language`, sem precisar de atribuição. Textos do professor: is_default False.
    language = Column(String, nullable=True)
    is_default = Column(Boolean, nullable=False, default=False, server_default="false")
    created_at = Column(DateTime, default=datetime.utcnow)

    assignments = relationship(
        "TextAssignment", cascade="all, delete-orphan", passive_deletes=True, backref="text"
    )

    @property
    def students(self):
        return [a.student for a in self.assignments]


class NarrationAudio(Base):
    """Áudio narrado (ElevenLabs) de um trecho de texto padrão, guardado para sempre.

    Cada trecho é gerado UMA vez por (voz, modelo, língua, texto) e reaproveitado
    por todos os alunos, inclusive depois de novos deploys (fica no banco).
    """
    __tablename__ = "narration_audio"

    id = Column(Integer, primary_key=True, index=True)
    cache_key = Column(String, nullable=False, unique=True, index=True)
    language = Column(String, nullable=True)
    audio = Column(LargeBinary, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)


class TextAssignment(Base):
    """Define para qual(is) aluno(s) um texto é direcionado."""
    __tablename__ = "text_assignments"
    __table_args__ = (UniqueConstraint("text_id", "student_id", name="uq_text_student"),)

    id = Column(Integer, primary_key=True, index=True)
    text_id = Column(Integer, ForeignKey("reading_texts.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    assigned_at = Column(DateTime, default=datetime.utcnow)

    student = relationship("User")


class ExerciseType(str, enum.Enum):
    fill_blank = "fill_blank"
    word_choice = "word_choice"
    speaking = "speaking"
    translate = "translate"


class Exercise(Base):
    __tablename__ = "exercises"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False, default="")
    type = Column(Enum(ExerciseType), nullable=False)
    part1 = Column(Text, nullable=True)
    part2 = Column(Text, nullable=True)
    prompt = Column(Text, nullable=False)
    correct_answer = Column(Text, nullable=False)
    translation = Column(Text, nullable=True)
    word_choices = Column(Text, nullable=True)
    tip = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


# ── Lote de envio ─────────────────────────────────────────────────────────────
# Um lote agrupa N exercícios enviados numa mesma ação "Enviar" pelo professor.
# O nome padrão é o título do primeiro exercício do lote.

class ExerciseBatch(Base):
    """Lote de exercícios enviados de uma vez."""
    __tablename__ = "exercise_batches"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)          # editável pelo professor
    sent_at = Column(DateTime, default=datetime.utcnow)

    items = relationship("ExerciseBatchItem", cascade="all, delete-orphan", passive_deletes=True, backref="batch")
    student_links = relationship("ExerciseBatchStudent", cascade="all, delete-orphan", passive_deletes=True, backref="batch")


class ExerciseBatchItem(Base):
    """Exercício pertencente a um lote."""
    __tablename__ = "exercise_batch_items"

    id = Column(Integer, primary_key=True, index=True)
    batch_id = Column(Integer, ForeignKey("exercise_batches.id", ondelete="CASCADE"), nullable=False)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False)

    exercise = relationship("Exercise")


class ExerciseBatchStudent(Base):
    """Aluno que recebeu um lote."""
    __tablename__ = "exercise_batch_students"

    id = Column(Integer, primary_key=True, index=True)
    batch_id = Column(Integer, ForeignKey("exercise_batches.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)

    student = relationship("User")


class ExerciseAssignment(Base):
    """Exercise sent from professor to a specific student."""
    __tablename__ = "exercise_assignments"

    id = Column(Integer, primary_key=True, index=True)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    assigned_at = Column(DateTime, default=datetime.utcnow)
    next_available = Column(DateTime, nullable=True)

    student = relationship("User")
    exercise = relationship("Exercise")


class ExerciseSubmission(Base):
    __tablename__ = "exercise_submissions"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False)
    answer = Column(Text, nullable=False)
    is_correct = Column(Boolean, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    # Quando o professor clica em "OK — Visualizado", o grupo (aluno+dia) inteiro
    # é marcado como dismissed e some definitivamente da lista de Submissões.
    dismissed_by_professor = Column(Boolean, default=False, nullable=False)

    student = relationship("User")
    exercise = relationship("Exercise")


class QAQuestion(Base):
    __tablename__ = "qa_questions"

    id = Column(Integer, primary_key=True, index=True)
    question = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    queue_position = Column(Integer, nullable=False, default=0)


class QAAnswerLog(Base):
    __tablename__ = "qa_answer_logs"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    question_id = Column(Integer, ForeignKey("qa_questions.id", ondelete="SET NULL"), nullable=True)
    question_text = Column(Text, nullable=False)
    student_answer = Column(Text, nullable=False)
    translation = Column(Text, nullable=True)
    flashcard_id = Column(Integer, ForeignKey("flashcards.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    student = relationship("User")
    question = relationship("QAQuestion")
    flashcard = relationship("Flashcard")


class ExerciseProgress(Base):
    __tablename__ = "exercise_progress"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    exercise_id = Column(Integer, ForeignKey("exercises.id", ondelete="CASCADE"), nullable=False)
    correct_streak = Column(Integer, default=0)
    next_review = Column(DateTime, default=datetime.utcnow)
    last_reviewed = Column(DateTime, nullable=True)

    student = relationship("User")
    exercise = relationship("Exercise")


# ── Métricas da tela inicial do aluno (LIT Points / Tempo de Texto) ──────────

class LitPointLog(Base):
    """
    Registra eventos de LIT Points que não podem ser recalculados a partir de
    outras tabelas (bônus por concluir todas as atividades do dia). Os pontos
    "base" de exercícios, flashcards e textos são derivados diretamente das
    tabelas existentes (exercise_submissions, review_logs, reading_time_logs)
    no momento da consulta, para refletir sempre o dado real e persistido.
    """
    __tablename__ = "lit_point_logs"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    points = Column(Integer, nullable=False)
    source = Column(String, nullable=False)  # ex.: "exercise_daily_bonus", "flashcard_daily_bonus"
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    student = relationship("User")


class ReadingTimeLog(Base):
    """Incrementos de tempo ativo de leitura/escuta (Read and Listen), enviados
    periodicamente pelo frontend enquanto o aluno tem um texto aberto."""
    __tablename__ = "reading_time_logs"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    text_id = Column(Integer, ForeignKey("reading_texts.id", ondelete="SET NULL"), nullable=True)
    seconds = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    student = relationship("User")


class PronunciationAttemptLog(Base):
    """Testes opcionais de pronúncia em Revisar.
    Usado para limitar consumo da Azure Speech free tier."""
    __tablename__ = "pronunciation_attempt_logs"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    student = relationship("User")


# ── Teste de Nivelamento (lit_english_teste_ingles) ──────────────────────────
# Resultados do teste de inglês público (fora do login), usado como fonte de
# leads: o professor só se interessa por quem terminou o teste E deixou o
# WhatsApp (é isso que vira um contato comercial em potencial).

class LevelTestResult(Base):
    __tablename__ = "level_test_results"

    id = Column(Integer, primary_key=True, index=True)
    nome = Column(String, nullable=False)
    whatsapp = Column(String, nullable=True, default="")
    acertos = Column(Integer, nullable=False, default=0)
    erros = Column(Integer, nullable=False, default=0)
    total_questoes = Column(Integer, nullable=False, default=0)
    porcentagem = Column(Integer, nullable=False, default=0)
    pontos = Column(Integer, nullable=False, default=0)
    pontuacao_maxima = Column(Integer, nullable=False, default=0)
    desempenho_a1 = Column(Integer, nullable=False, default=0)
    desempenho_a2 = Column(Integer, nullable=False, default=0)
    desempenho_b1 = Column(Integer, nullable=False, default=0)
    desempenho_b2 = Column(Integer, nullable=False, default=0)
    nivel_estimado = Column(String, nullable=False, default="")
    trilha_recomendada = Column(String, nullable=False, default="")
    quer_aula_experimental = Column(Boolean, nullable=False, default=False)
    quer_analise_plano = Column(Boolean, nullable=False, default=False)
    # Detalhe questão a questão (o que o aluno escolheu/digitou, se acertou
    # ou errou, resposta correta, etc.) — usado no painel do professor
    # ("Ver mais" em cada lead). Lista de dicts, serializada como JSON.
    respostas_detalhadas = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


# ── Leads do site institucional (lit_english_frontend/index.html) ───────────
# Captura os dois pontos de contato da landing page pública:
#   - botão "Comece Agora"      -> modal "Agendar Aula Experimental"
#   - seção "Entre em Contato"  -> formulário de contato
# Ambos caem na mesma tabela (campo `source` diferencia a origem) e aparecem
# juntos no painel do professor, em Alunos.

class SiteLeadSource(str, enum.Enum):
    comece_agora = "comece_agora"
    contato = "contato"


class SiteLead(Base):
    __tablename__ = "site_leads"

    id = Column(Integer, primary_key=True, index=True)
    source = Column(Enum(SiteLeadSource), nullable=False)
    nome = Column(String, nullable=False)
    whatsapp = Column(String, nullable=False, default="")
    objetivo = Column(String, nullable=True)
    nivel = Column(String, nullable=True)
    mensagem = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)



class AIUsageLog(Base):
    """Uma linha por turno de IA, usada para observabilidade e custo por aluno."""
    __tablename__ = "ai_usage_logs"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    endpoint = Column(String, nullable=False, default="conversation/turn")
    status = Column(String, nullable=False, default="success")
    error_type = Column(String, nullable=True)
    upload_ms = Column(Float, default=0, nullable=False)
    stt_ms = Column(Float, default=0, nullable=False)
    llm_ms = Column(Float, default=0, nullable=False)
    tts_ms = Column(Float, default=0, nullable=False)
    total_ms = Column(Float, default=0, nullable=False)
    audio_seconds = Column(Float, default=0, nullable=False)
    stt_provider = Column(String, nullable=True)
    stt_fallback = Column(Boolean, default=False, nullable=False)
    llm_provider = Column(String, nullable=True)
    llm_model = Column(String, nullable=True)
    input_tokens = Column(Integer, default=0, nullable=False)
    output_tokens = Column(Integer, default=0, nullable=False)
    total_tokens = Column(Integer, default=0, nullable=False)
    tts_provider = Column(String, nullable=True)
    tts_characters = Column(Integer, default=0, nullable=False)

    student = relationship("User")


class AzureCostSnapshot(Base):
    """Custo real diário retornado pelo Azure Cost Management."""
    __tablename__ = "azure_cost_snapshots"
    __table_args__ = (UniqueConstraint("usage_date", "service_name", "meter", "currency", name="uq_azure_cost_day_service_meter_currency"),)

    id = Column(Integer, primary_key=True, index=True)
    usage_date = Column(Date, nullable=False, index=True)
    service_name = Column(String, nullable=False)
    meter = Column(String, nullable=True, default="")
    cost = Column(Float, nullable=False, default=0)
    currency = Column(String, nullable=False, default="USD")
    fx_usd_brl = Column(Float, nullable=True)
    synced_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
