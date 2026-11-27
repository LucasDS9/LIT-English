"""
Schemas Pydantic.
"""
from datetime import datetime
from typing import Any, List, Optional

from pydantic import BaseModel, EmailStr, Field

from app.models import (
    AccessType,
    ExerciseType,
    ReadingLevel,
    ReviewCardStatus,
    ReviewMode,
    UserRole,
    VocabWordStatus,
)

# Línguas-alvo aceitas hoje no cadastro de Acesso Especial. Só existe estrutura
# (campo salvo no usuário, TTS e conteúdo de Home) — ainda sem o vocabulário/
# flashcards (frases) montado para "frances" e "ingles" nesse contexto.
# Pra liberar uma nova língua no futuro, basta adicionar aqui.
ALLOWED_TARGET_LANGUAGES = {"ingles", "italiano", "frances", "mandarim"}

# Planos disponíveis no cadastro de usuário normal. Por enquanto só existem as
# opções — ainda não há cobrança nem limitação de recursos por plano.
ALLOWED_PLANS = {"free", "premium", "pro"}


# ---------- Auth ----------

class UserCreate(BaseModel):
    name: str
    email: EmailStr
    whatsapp: Optional[str] = None
    password: str
    role: UserRole = UserRole.aluno
    access_type: AccessType = AccessType.padrao
    native_language: Optional[str] = None
    target_language: Optional[str] = None
    age: Optional[int] = Field(default=None, ge=1, le=120)
    nationality: Optional[str] = None
    plan: Optional[str] = None
    promo_code: Optional[str] = None


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: int
    name: str
    email: EmailStr
    whatsapp: Optional[str] = None
    role: UserRole
    is_approved: bool
    access_type: AccessType
    native_language: Optional[str] = None
    target_language: Optional[str] = None
    age: Optional[int] = None
    nationality: Optional[str] = None
    plan: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


# ---------- Flashcards ----------

class FlashcardCreate(BaseModel):
    front: str
    back: str
    description: Optional[str] = None
    student_ids: List[int] = Field(min_length=1)


class FlashcardUpdate(BaseModel):
    front: Optional[str] = None
    back: Optional[str] = None
    description: Optional[str] = None
    student_ids: Optional[List[int]] = None


class FlashcardFrontUpdate(BaseModel):
    front: str = Field(min_length=1, max_length=500)


class FlashcardStudentOut(BaseModel):
    id: int
    name: str

    class Config:
        from_attributes = True


class FlashcardOut(BaseModel):
    id: int
    front: str
    back: str
    description: Optional[str] = None
    created_at: datetime
    students: List[FlashcardStudentOut] = []

    class Config:
        from_attributes = True


class StarterCatalogCardIn(BaseModel):
    front: str
    back: str
    description: Optional[str] = None
    category: str = "saudacoes"


class StarterCatalogUpsert(BaseModel):
    source_language: str = "pt"
    language: str
    cards: List[StarterCatalogCardIn] = Field(min_length=1)


class StarterCatalogCardOut(BaseModel):
    id: int
    source_language: str
    language: str
    front: str
    back: str
    description: Optional[str] = None
    placeholders: List[str] = []
    category: str

    class Config:
        from_attributes = True


class FlashcardStarterCard(BaseModel):
    """Card enviado ao aluno ao escolher o pacote inicial de exemplos."""
    front: str
    back: str
    description: Optional[str] = None


class FlashcardStarterClaim(BaseModel):
    """Lista de cards iniciais que o aluno escolheu receber."""
    cards: List[FlashcardStarterCard]


class FlashcardSelfAdd(BaseModel):
    """Aluno salvando um flashcard próprio."""
    front: str
    back: Optional[str] = None
    description: Optional[str] = None
    # Quando verdadeiro, `front` já é uma frase na língua-alvo (ex.:
    # uma frase de exemplo de Aprender/Vocabulário). Nesse fluxo não
    # precisamos pedir à IA para decidir qual lado é qual: traduzimos
    # diretamente a frase inteira para a língua nativa.
    source_is_target: bool = False


# ---------- Revisão ----------

class ReviewCardOut(BaseModel):
    flashcard_id: int
    front: str
    back: str
    description: Optional[str] = None
    status: Optional[ReviewCardStatus] = None
    mode: ReviewMode = ReviewMode.flip
    # Lados já orientados (ver app/card_sides.py): texto na língua-alvo e na
    # língua nativa, mesmo se o card estiver salvo com frente/verso trocados.
    target_text: Optional[str] = None
    native_text: Optional[str] = None
    # Próxima revisão estimada por avaliação SM-2 (em dias).
    review_intervals: dict[str, int] = Field(default_factory=dict)


class ReviewQueueOut(BaseModel):
    cards: list[ReviewCardOut]
    remaining_in_window: int
    limit_per_window: int
    blocked_by: Optional[str] = None
    blocked_message: Optional[str] = None
    # True só na consulta em que a prévia do Dominando acabou de ser
    # selecionada — o frontend usa isso pra mostrar um aviso único.
    showcase_started: bool = False


class ReviewSubmit(BaseModel):
    quality: Optional[int] = Field(default=None, ge=0, le=5)
    typed_answer: Optional[str] = None


class WordPronunciationScore(BaseModel):
    """Pontuação por palavra — Azure Pronunciation Assessment."""
    word: str
    score: int = Field(ge=0, le=100)
    error_type: Optional[str] = None


class PhonemePronunciationScore(BaseModel):
    """Pontuação dos fonemas esperados dentro de uma palavra."""
    phoneme: Optional[str] = None
    score: int = Field(ge=0, le=100)
    spoken_phoneme: Optional[str] = None


class WordPhonemePronunciationScore(BaseModel):
    """Fonemas avaliados de uma palavra."""
    word: str
    phonemes: List[PhonemePronunciationScore]


class ReviewResultOut(BaseModel):
    """Resposta após revisão (flip ou digitação)."""
    correct: bool
    correct_answer: Optional[str] = None
    review_status: Optional[ReviewCardStatus] = None
    review_mode: ReviewMode = ReviewMode.flip
    reason: Optional[str] = None
    confidence: Optional[float] = None
    transcribed_text: Optional[str] = None
    # Preenchidos best-effort no exercício de falar (type_speak) quando o
    # Azure Pronunciation Assessment está disponível.
    score: Optional[int] = Field(default=None, ge=0, le=100)
    azure_pron_score: Optional[int] = Field(default=None, ge=0, le=100)
    word_scores: Optional[List["WordPronunciationScore"]] = None
    phoneme_scores: Optional[List["WordPhonemePronunciationScore"]] = None
    phoneme_issues: Optional[List["dict"]] = None
    accuracy_score: Optional[int] = Field(default=None, ge=0, le=100)
    fluency_score: Optional[int] = Field(default=None, ge=0, le=100)
    completeness_score: Optional[int] = Field(default=None, ge=0, le=100)
    prosody_score: Optional[int] = Field(default=None, ge=0, le=100)
    feedback_title: Optional[str] = None


class FlashcardPronunciationResult(BaseModel):
    """Feedback de pronúncia opcional em flashcards (não afeta SM-2)."""
    correct: bool
    correct_answer: str
    transcribed_text: Optional[str] = None
    reason: Optional[str] = None
    feedback_title: Optional[str] = None
    score: Optional[int] = Field(default=None, ge=0, le=100)
    azure_pron_score: Optional[int] = Field(default=None, ge=0, le=100)
    word_scores: Optional[List[WordPronunciationScore]] = None
    phoneme_scores: Optional[List[WordPhonemePronunciationScore]] = None
    phoneme_issues: Optional[List[dict]] = None
    accuracy_score: Optional[int] = Field(default=None, ge=0, le=100)
    fluency_score: Optional[int] = Field(default=None, ge=0, le=100)
    completeness_score: Optional[int] = Field(default=None, ge=0, le=100)
    prosody_score: Optional[int] = Field(default=None, ge=0, le=100)


class CardProgressOut(BaseModel):
    flashcard_id: int
    repetitions: int
    interval_days: int
    ease_factor: float
    next_review: datetime
    review_status: Optional[ReviewCardStatus] = None
    review_mode: ReviewMode = ReviewMode.flip
    correct_streak: int = 0

    class Config:
        from_attributes = True


class VocabularyItemOut(BaseModel):
    """Vocabulário de um aluno específico: flashcard + status de revisão."""
    flashcard_id: int
    front: str
    back: str
    next_review: Optional[datetime] = None
    is_due: bool
    review_status: Optional[ReviewCardStatus] = None
    review_mode: Optional[ReviewMode] = None


class FlashcardResendPayload(BaseModel):
    """Reenvia (atribui) um ou mais flashcards já existentes a outro(s) aluno(s)."""
    flashcard_ids: List[int] = Field(min_length=1)
    student_ids: List[int] = Field(min_length=1)


# ---------- Histórico de lotes de flashcards ----------

class FlashcardBatchCardIn(BaseModel):
    front: str
    back: str


class FlashcardBatchCreatePayload(BaseModel):
    """Cria vários flashcards de uma vez, agrupados num lote (deck) nomeado,
    e já envia para os alunos selecionados."""
    name: str
    cards: List[FlashcardBatchCardIn] = Field(min_length=1)
    student_ids: List[int] = Field(min_length=1)


class FlashcardBatchStudentOut(BaseModel):
    id: int
    name: str

    class Config:
        from_attributes = True


class FlashcardBatchCardOut(BaseModel):
    id: int
    front: str
    back: str

    class Config:
        from_attributes = True


class FlashcardBatchOut(BaseModel):
    batch_id: int
    batch_name: str
    sent_at: datetime
    students: List[FlashcardBatchStudentOut]
    cards: List[FlashcardBatchCardOut]

    class Config:
        from_attributes = True


class FlashcardBatchRenamePayload(BaseModel):
    name: str


class FlashcardBatchResendPayload(BaseModel):
    student_ids: List[int] = Field(min_length=1)


# ---------- Aprender / Vocabulário ----------

class VocabWordCreate(BaseModel):
    word: str
    part_of_speech: str
    translation: str
    example_sentence: Optional[str] = None
    pinyin: Optional[str] = None
    example_pinyin_sentences: List[str] = []
    example_translations: List[str] = []
    tip: Optional[str] = None
    distractors: List[str] = Field(min_length=3, max_length=3)
    explanation: Optional[str] = None
    language: str = "ingles"
    category: str = "palavras_essenciais"
    level: str = "A1"
    student_ids: Optional[List[int]] = None


class VocabWordUpdate(BaseModel):
    word: Optional[str] = None
    part_of_speech: Optional[str] = None
    translation: Optional[str] = None
    example_sentence: Optional[str] = None
    pinyin: Optional[str] = None
    example_pinyin_sentences: Optional[List[str]] = None
    example_translations: Optional[List[str]] = None
    tip: Optional[str] = None
    distractors: Optional[List[str]] = None
    explanation: Optional[str] = None
    language: Optional[str] = None
    category: Optional[str] = None
    level: Optional[str] = None
    student_ids: Optional[List[int]] = None


class VocabWordOut(BaseModel):
    id: int
    word: str
    part_of_speech: str
    translation: str
    example_sentence: Optional[str]
    example_sentences: List[str] = []
    pinyin: Optional[str] = None
    example_pinyin_sentences: List[str] = []
    example_translations: List[str] = []
    tip: Optional[str]
    distractors: List[str]
    explanation: Optional[str]
    language: str
    category: str
    level: str
    created_at: datetime
    students: List[FlashcardStudentOut] = []

    class Config:
        from_attributes = True


class VocabLearnCardOut(BaseModel):
    word_id: int
    word: str
    part_of_speech: str
    translation: Optional[str] = None
    example_sentence: Optional[str] = None
    example_sentences: List[str] = []
    pinyin: Optional[str] = None
    example_pinyin_sentences: List[str] = []
    example_translations: List[str] = []
    tip: Optional[str] = None
    options: List[str]
    level: str = "A1"
    language: str


class VocabLearnQueueOut(BaseModel):
    cards: List[VocabLearnCardOut]
    total_assigned: int
    total_learned: int
    new_words_count: int


class VocabLearnSubmit(BaseModel):
    selected_option: str


class VocabLearnResult(BaseModel):
    correct: bool
    correct_answer: str
    explanation: Optional[str] = None
    graduated_to_review: bool = False


class VocabWordProgressOut(BaseModel):
    word_id: int
    word: str
    part_of_speech: str
    translation: str
    status: VocabWordStatus
    next_review: datetime

# ---------- Read and Listen ----------

class ReadingTextCreate(BaseModel):
    title: str
    level: ReadingLevel
    content: str
    translation: Optional[str] = None
    student_ids: List[int] = []


class ReadingTextUpdate(BaseModel):
    title: Optional[str] = None
    level: Optional[ReadingLevel] = None
    content: Optional[str] = None
    translation: Optional[str] = None
    student_ids: Optional[List[int]] = None


class ReadingTextOut(BaseModel):
    id: int
    title: str
    level: ReadingLevel
    content: str
    translation: Optional[str]
    language: Optional[str] = None
    is_default: bool = False
    created_at: datetime
    students: List[FlashcardStudentOut] = []

    class Config:
        from_attributes = True


class WordLookupRequest(BaseModel):
    """Payload enviado quando o aluno clica numa palavra dentro de um texto."""
    word: str
    sentence: str
    text_id: Optional[int] = None
    context_before: Optional[str] = None  # ~3 palavras antes da palavra clicada
    context_after: Optional[str] = None   # ~3 palavras depois da palavra clicada


class WordLookupOut(BaseModel):
    """Conteúdo do popup de vocabulário: tradução contextual + frase de exemplo."""
    word: str
    translation: str
    example_en: str
    example_pt: str


# ---------- Exercícios ----------

class ExerciseCreate(BaseModel):
    title: str
    type: ExerciseType
    part1: Optional[str] = None
    part2: Optional[str] = None
    prompt: str
    correct_answer: str
    translation: Optional[str] = None
    word_choices: Optional[str] = None  # comma-separated
    tip: Optional[str] = None


class ExerciseUpdate(BaseModel):
    title: Optional[str] = None
    type: Optional[ExerciseType] = None
    part1: Optional[str] = None
    part2: Optional[str] = None
    prompt: Optional[str] = None
    correct_answer: Optional[str] = None
    translation: Optional[str] = None
    word_choices: Optional[str] = None
    tip: Optional[str] = None


class ExerciseOut(BaseModel):
    id: int
    title: str
    type: ExerciseType
    part1: Optional[str]
    part2: Optional[str]
    prompt: str
    correct_answer: str
    translation: Optional[str]
    word_choices: Optional[str]
    tip: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ExercisePracticeOut(BaseModel):
    """Student view — no correct_answer."""
    id: int
    title: str
    type: ExerciseType
    part1: Optional[str]
    part2: Optional[str]
    prompt: str
    translation: Optional[str]
    word_choices: Optional[str]
    tip: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ExerciseAnswerSubmit(BaseModel):
    answer: str


class ExerciseAnswerResult(BaseModel):
    correct: bool
    correct_answer: str
    transcribed_text: Optional[str] = None
    reason: Optional[str] = None


class ExerciseSubmissionOut(BaseModel):
    id: int
    student_id: int
    student_name: str
    exercise_id: int
    exercise_title: str
    exercise_prompt: str
    answer: str
    is_correct: bool
    created_at: datetime

    class Config:
        from_attributes = True


class ExerciseSubmissionItemOut(BaseModel):
    exercise_title: str
    exercise_type: str
    exercise_prompt: str
    answer: str
    is_correct: bool
    created_at: datetime


class ExerciseProgressItemOut(BaseModel):
    """Status de revisão espaçada de um exercício para um aluno específico."""
    exercise_id: int
    title: str
    exercise_type: str
    prompt: str
    correct_streak: int
    last_answer: Optional[str] = None
    last_reviewed: Optional[datetime] = None
    next_review: Optional[datetime] = None
    is_due: bool

    class Config:
        from_attributes = True


class ExerciseSubmissionDayOut(BaseModel):
    student_id: int
    student_name: str
    date: str
    submissions: list[ExerciseSubmissionItemOut]
    total: int
    correct_count: int


class ExerciseSubmissionDismissPayload(BaseModel):
    student_id: int
    date: str  # chave no formato YYYY-MM-DD (fuso Brasil), igual ao campo "date" retornado em ExerciseSubmissionDayOut


# ---------- Assignments ----------

class ExerciseAssignPayload(BaseModel):
    exercise_ids: List[int]
    student_id: Optional[int] = None       # mantido por compatibilidade (single)
    student_ids: Optional[List[int]] = None  # novo: múltiplos alunos


class ExerciseAssignmentOut(BaseModel):
    id: int
    exercise_id: int
    student_id: int
    assigned_at: datetime
    exercise: ExercisePracticeOut

    class Config:
        from_attributes = True


# ---------- Histórico de lotes de exercícios ----------

class ExerciseBatchStudentOut(BaseModel):
    id: int
    name: str

    class Config:
        from_attributes = True


class ExerciseBatchExerciseOut(BaseModel):
    id: int
    title: str
    type: str
    part1: Optional[str] = None
    part2: Optional[str] = None
    prompt: str
    correct_answer: str
    translation: Optional[str] = None
    word_choices: Optional[str] = None

    class Config:
        from_attributes = True


class ExerciseBatchOut(BaseModel):
    batch_id: int
    batch_name: str
    sent_at: datetime
    students: List[ExerciseBatchStudentOut]
    exercises: List[ExerciseBatchExerciseOut]

    class Config:
        from_attributes = True


class ExerciseBatchRenamePayload(BaseModel):
    name: str


class ExerciseBatchResendPayload(BaseModel):
    student_ids: List[int]


class ExerciseBatchAddPayload(BaseModel):
    exercise_ids: List[int] = Field(min_length=1)


# ---------- QA ----------

class QAQuestionBulkCreate(BaseModel):
    questions_text: str = Field(description="Uma pergunta por linha")


class QAQuestionOut(BaseModel):
    id: int
    question: str
    created_at: datetime

    class Config:
        from_attributes = True


class QARandomQuestionOut(BaseModel):
    question_id: int
    question: str


class QAAnswerSave(BaseModel):
    student_id: Optional[int] = None
    question_id: Optional[int] = None
    question_text: str
    student_answer: str
    translation: Optional[str] = None


class QAAnswerLogOut(BaseModel):
    id: int
    student_id: int
    question_text: str
    student_answer: str
    translation: Optional[str]
    flashcard_id: Optional[int]
    created_at: datetime

    class Config:
        from_attributes = True


# ---------- Dashboard (tela inicial do aluno) ----------

class DashboardMetricsOut(BaseModel):
    """Métricas consolidadas da tela inicial do aluno."""
    accuracy_rate: int             # Taxa de acerto (%), 0-100
    performance_points: int        # Pontos obtidos (eficiência)
    performance_max: int           # Pontos máximos possíveis (eficiência)
    lit_points: int                # Total de LIT Points
    exercises_today: int           # Exercícios respondidos hoje
    exercises_today_target: int    # Exercícios disponíveis hoje (feitos + pendentes)
    exercises_total: int           # Total de exercícios respondidos desde sempre
    reading_minutes: int           # Minutos totais de Read and Listen
    flashcards_reviewed: int       # Total de flashcards revisados
    streak: int                    # Dias seguidos com atividade (Brasília)


class StudentDetailsOut(BaseModel):
    """Detalhes de um aluno para o professor (Configurações > Ver detalhes)."""
    student: UserOut
    metrics: DashboardMetricsOut


class ReadingHeartbeatIn(BaseModel):
    """Enviado periodicamente pelo frontend enquanto o aluno tem um texto
    aberto, para contabilizar tempo ativo de estudo (Read and Listen)."""
    seconds: int = Field(ge=1, le=120)


class ReadingHeartbeatOut(BaseModel):
    total_seconds: int
    points_awarded: int


class NextActivityOut(BaseModel):
    """Próxima atividade recomendada para o aluno (fila global)."""
    activity: str  # "exercises" | "flashcards" | "none"
    url: Optional[str] = None
    message: Optional[str] = None

# ---------- Teste de Nivelamento (leads) ----------

class LevelTestQuestionDetail(BaseModel):
    """Detalhe de UMA questão do teste de nivelamento: o que o aluno
    escolheu/digitou, a resposta correta e se acertou. Usado no painel do
    professor (botão "Ver mais" em cada lead)."""
    id: int
    number: Optional[int] = None
    type: Optional[str] = None
    level: Optional[str] = None
    subject: Optional[str] = None
    question_en: Optional[str] = None
    question_pt: Optional[str] = None
    is_correct: bool = False
    student_answer: Optional[Any] = None
    chosen_text: Optional[str] = None
    correct_text: Optional[str] = None
    reference_answer: Optional[str] = None


class LevelTestResultIn(BaseModel):
    """Enviado pelo app do teste (lit_english_teste_ingles) ao final da correção."""
    nome: str
    whatsapp: Optional[str] = ""
    acertos: int = 0
    erros: int = 0
    total_questoes: int = 0
    porcentagem: int = 0
    pontos: int = 0
    pontuacao_maxima: int = 0
    desempenho_a1: int = 0
    desempenho_a2: int = 0
    desempenho_b1: int = 0
    desempenho_b2: int = 0
    nivel_estimado: str = ""
    trilha_recomendada: str = ""
    quer_aula_experimental: bool = False
    quer_analise_plano: bool = False
    respostas_detalhadas: Optional[List[LevelTestQuestionDetail]] = None


class LevelTestWhatsappIn(BaseModel):
    """Enviado quando o aluno deixa o WhatsApp na tela de resultado (depois
    do teste já corrigido)."""
    whatsapp: str
    quer_aula_experimental: bool = False
    quer_analise_plano: bool = False


class LevelTestResultOut(BaseModel):
    id: int
    nome: str
    whatsapp: Optional[str] = ""
    acertos: int
    erros: int
    total_questoes: int
    porcentagem: int
    pontos: int
    pontuacao_maxima: int
    desempenho_a1: int
    desempenho_a2: int
    desempenho_b1: int
    desempenho_b2: int = 0
    nivel_estimado: str
    trilha_recomendada: str
    quer_aula_experimental: bool
    quer_analise_plano: bool
    respostas_detalhadas: Optional[List[LevelTestQuestionDetail]] = None
    created_at: datetime

    class Config:
        from_attributes = True


# ---------- Leads do site institucional (Comece Agora / Entre em Contato) ----------

class SiteLeadIn(BaseModel):
    """Enviado pela landing page pública (index.html) — tanto pelo modal
    "Agendar Aula Experimental" (source="comece_agora") quanto pelo
    formulário "Entre em Contato" (source="contato")."""
    source: str
    nome: str
    whatsapp: str
    objetivo: Optional[str] = None
    nivel: Optional[str] = None
    mensagem: Optional[str] = None


class SiteLeadOut(BaseModel):
    id: int
    source: str
    nome: str
    whatsapp: str
    objetivo: Optional[str] = None
    nivel: Optional[str] = None
    mensagem: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True
