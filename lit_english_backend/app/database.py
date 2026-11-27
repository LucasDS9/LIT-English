"""
Configuração da conexão com o banco de dados (PostgreSQL).
"""
import logging
import os

from dotenv import load_dotenv
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker

# Carrega variáveis de um arquivo .env local, se existir (uso em desenvolvimento).
# Em produção (Railway) isso não faz nada — lá a DATABASE_URL já vem das
# Variables do painel, e load_dotenv() simplesmente não encontra nenhum
# arquivo .env pra carregar.
load_dotenv()

logger = logging.getLogger(__name__)

# URL do PostgreSQL. Em produção (Railway/Render) defina a variável de
# ambiente DATABASE_URL — a maioria dos provedores já injeta isso
# automaticamente quando você anexa um banco Postgres ao serviço.
# O valor abaixo é só um fallback pra rodar localmente.
DATABASE_URL = os.environ.get(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/lit_english",
)

# Railway/Heroku às vezes entregam a URL com o esquema antigo "postgres://",
# que o SQLAlchemy 2.x não aceita mais — precisa ser "postgresql://".
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

SQLALCHEMY_DATABASE_URL = DATABASE_URL

engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    pool_pre_ping=True,  # evita erro de conexão "morta" após período de inatividade
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    """Dependency do FastAPI: abre uma sessão e garante que ela é fechada depois."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _table_exists(conn, table_name: str) -> bool:
    return inspect(conn).has_table(table_name)


def _col_exists(conn, table_name: str, col_name: str) -> bool:
    cols = [c["name"] for c in inspect(conn).get_columns(table_name)]
    return col_name in cols


# ── Correção de FKs sem ON DELETE (migração de SQLite -> Postgres) ──────────
# No SQLite (usado até a v17) as foreign keys não eram validadas por padrão,
# então excluir um aluno/flashcard/exercício "funcionava" mesmo deixando
# linhas órfãs em outras tabelas. No Postgres essas constraints SÃO
# validadas, então qualquer exclusão que deixaria uma linha órfã agora dá
# erro "violates foreign key constraint" (foi o que aconteceu ao tentar
# excluir um aluno: text_assignments ainda referenciava o id dele).
#
# A correção definitiva é fazer as próprias constraints do banco saberem o
# que fazer quando a linha "pai" é excluída (CASCADE = excluir também,
# SET NULL = manter o histórico mas desvincular). Isso já está declarado em
# models.py (ondelete=...) para bancos novos; a lista abaixo conserta as
# constraints que já existem em bancos de produção antigos, sem apagar
# nenhum dado.
_FK_ONDELETE_FIXES = [
    # (tabela, coluna, tabela_referenciada, coluna_referenciada, ação)
    ("flashcard_assignments", "flashcard_id", "flashcards", "id", "CASCADE"),
    ("flashcard_assignments", "student_id", "users", "id", "CASCADE"),
    ("card_progress", "student_id", "users", "id", "CASCADE"),
    ("card_progress", "flashcard_id", "flashcards", "id", "CASCADE"),
    ("review_logs", "student_id", "users", "id", "CASCADE"),
    ("review_logs", "flashcard_id", "flashcards", "id", "CASCADE"),
    ("text_assignments", "text_id", "reading_texts", "id", "CASCADE"),
    ("text_assignments", "student_id", "users", "id", "CASCADE"),
    ("exercise_batch_items", "batch_id", "exercise_batches", "id", "CASCADE"),
    ("exercise_batch_items", "exercise_id", "exercises", "id", "CASCADE"),
    ("exercise_batch_students", "batch_id", "exercise_batches", "id", "CASCADE"),
    ("exercise_batch_students", "student_id", "users", "id", "CASCADE"),
    ("exercise_assignments", "exercise_id", "exercises", "id", "CASCADE"),
    ("exercise_assignments", "student_id", "users", "id", "CASCADE"),
    ("exercise_submissions", "student_id", "users", "id", "CASCADE"),
    ("exercise_submissions", "exercise_id", "exercises", "id", "CASCADE"),
    ("qa_answer_logs", "student_id", "users", "id", "CASCADE"),
    ("qa_answer_logs", "question_id", "qa_questions", "id", "SET NULL"),
    ("qa_answer_logs", "flashcard_id", "flashcards", "id", "SET NULL"),
    ("exercise_progress", "student_id", "users", "id", "CASCADE"),
    ("exercise_progress", "exercise_id", "exercises", "id", "CASCADE"),
    ("lit_point_logs", "student_id", "users", "id", "CASCADE"),
    ("reading_time_logs", "student_id", "users", "id", "CASCADE"),
    ("reading_time_logs", "text_id", "reading_texts", "id", "SET NULL"),
]



def _fix_fk_ondelete(conn, table, column, ref_table, ref_column, action):
    """Garante que a FK (table.column -> ref_table.ref_column) tenha o ON DELETE
    desejado. Idempotente: se já estiver correta, não faz nada."""
    row = conn.execute(
        text(
            """
            SELECT tc.constraint_name, rc.delete_rule
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
              ON tc.constraint_name = kcu.constraint_name
             AND tc.table_schema = kcu.table_schema
            JOIN information_schema.referential_constraints rc
              ON tc.constraint_name = rc.constraint_name
             AND tc.constraint_schema = rc.constraint_schema
            WHERE tc.constraint_type = 'FOREIGN KEY'
              AND tc.table_name = :table
              AND kcu.column_name = :column
              AND tc.table_schema = 'public'
            """
        ),
        {"table": table, "column": column},
    ).first()

    if row is None:
        # Constraint ainda não existe (tabela nova, criada já com create_all
        # a partir de models.py atualizado) — nada a corrigir.
        return

    constraint_name, current_rule = row
    desired_rule = "SET NULL" if action == "SET NULL" else "CASCADE"
    if (current_rule or "").upper() == desired_rule:
        return  # já está certo

    conn.execute(text(f'ALTER TABLE {table} DROP CONSTRAINT "{constraint_name}"'))
    conn.execute(
        text(
            f'ALTER TABLE {table} ADD CONSTRAINT "{constraint_name}" '
            f"FOREIGN KEY ({column}) REFERENCES {ref_table}({ref_column}) "
            f"ON DELETE {action}"
        )
    )
    logger.info(
        "Constraint %s (%s.%s) atualizada para ON DELETE %s.", constraint_name, table, column, action
    )


def _enum_value_exists(conn, enum_name: str, value: str) -> bool:
    row = conn.execute(
        text(
            """
            SELECT 1
            FROM pg_type t
            JOIN pg_enum e ON e.enumtypid = t.oid
            WHERE t.typname = :enum_name AND e.enumlabel = :value
            """
        ),
        {"enum_name": enum_name, "value": value},
    ).first()
    return row is not None


def _add_enum_value(conn, enum_name: str, value: str):
    """Adiciona um valor a um enum do Postgres, se ainda não existir.

    Necessário porque Base.metadata.create_all() só cria tipos enum que ainda
    não existem — se o enum já existe no banco (criado numa versão anterior
    do models.py), novos valores adicionados ao Enum do Python (ex.: quando
    ExerciseType ganhou "translate") nunca chegam ao banco sozinhos, causando
    erro "invalid input value for enum ..." ao tentar inserir esse valor.
    """
    if _enum_value_exists(conn, enum_name, value):
        return
    # ALTER TYPE ... ADD VALUE não pode rodar dentro do mesmo bloco de
    # transação em que o valor novo é usado, mas sozinho funciona
    # normalmente a partir do Postgres 12.
    conn.execute(text(f"ALTER TYPE {enum_name} ADD VALUE IF NOT EXISTS '{value}'"))
    logger.info("Valor '%s' adicionado ao enum %s.", value, enum_name)


# Enums que ganharam valores novos depois de já existirem em produção.
# Formato: (nome_do_tipo_enum_no_postgres, valor_novo)
_ENUM_VALUE_FIXES = [
    ("exercisetype", "translate"),
]


def run_migrations():
    """
    Migrações incrementais e seguras (não apagam dados), portáveis entre bancos.

    Histórico: até a v17 este projeto usava SQLite e essa função tinha uma
    pilha de migrações manuais (PRAGMA table_info, sqlite_master, etc.) para
    ir adicionando colunas/tabelas em bancos antigos sem perder dados.

    A partir da v18 o banco é PostgreSQL e começamos do zero — todas as
    colunas que antes eram adicionadas aqui já estão direto em models.py,
    então o Base.metadata.create_all() (chamado antes desta função, no
    main.py) já cria o schema completo. Esta função fica como ela estava
    nesse projeto: o lugar certo para futuras migrações incrementais
    (ex.: "adicionar coluna X que não existia antes"), usando os helpers
    _table_exists / _col_exists acima, que agora funcionam em qualquer
    banco suportado pelo SQLAlchemy (não só SQLite).

    Exemplo de como adicionar uma migração nova no futuro:

        with engine.connect() as conn:
            if _table_exists(conn, "minha_tabela"):
                if not _col_exists(conn, "minha_tabela", "minha_coluna"):
                    conn.execute(text("ALTER TABLE minha_tabela ADD COLUMN minha_coluna INTEGER DEFAULT 0"))
                    conn.commit()
    """
    # Código de cadastro: coluna criptografada adicionada sem perder códigos existentes.
    with engine.connect() as conn:
        if _table_exists(conn, "registration_codes") and not _col_exists(conn, "registration_codes", "code_encrypted"):
            conn.execute(text("ALTER TABLE registration_codes ADD COLUMN code_encrypted TEXT"))
            conn.commit()

    # Textos padrão do Read and Listen: colunas novas em reading_texts.
    with engine.connect() as conn:
        if _table_exists(conn, "reading_texts"):
            if not _col_exists(conn, "reading_texts", "language"):
                conn.execute(text("ALTER TABLE reading_texts ADD COLUMN language VARCHAR"))
                conn.commit()
            if not _col_exists(conn, "reading_texts", "is_default"):
                conn.execute(text("ALTER TABLE reading_texts ADD COLUMN is_default BOOLEAN NOT NULL DEFAULT FALSE"))
                conn.commit()

    if engine.dialect.name == "postgresql":
        with engine.connect() as conn:
            # Teste de Nivelamento: colunas novas (desempenho_b2 e o
            # detalhe questão a questão) em bancos que já tinham a tabela
            # level_test_results criada antes dessas colunas existirem.
            if _table_exists(conn, "level_test_results"):
                try:
                    if not _col_exists(conn, "level_test_results", "desempenho_b2"):
                        conn.execute(text(
                            "ALTER TABLE level_test_results "
                            "ADD COLUMN desempenho_b2 INTEGER NOT NULL DEFAULT 0"
                        ))
                        conn.commit()
                    if not _col_exists(conn, "level_test_results", "respostas_detalhadas"):
                        conn.execute(text(
                            "ALTER TABLE level_test_results "
                            "ADD COLUMN respostas_detalhadas JSON"
                        ))
                        conn.commit()
                except Exception:
                    logger.exception(
                        "Falha ao adicionar colunas novas em level_test_results (ignorando)."
                    )
                    conn.rollback()

            # Dica opcional exibida no exercício Translate, quando fornecida pelo professor.
            if _table_exists(conn, "exercises"):
                try:
                    if not _col_exists(conn, "exercises", "tip"):
                        conn.execute(text("ALTER TABLE exercises ADD COLUMN tip TEXT"))
                        conn.commit()
                except Exception:
                    logger.exception("Falha ao adicionar coluna tip em exercises, ignorando.")
                    conn.rollback()

            # "Aprender": coluna `tip` (dica), nova, e `example_sentence`
            # passou a ser opcional (saudações usam `tip` no lugar da frase).
            if _table_exists(conn, "vocab_words"):
                try:
                    if not _col_exists(conn, "vocab_words", "tip"):
                        conn.execute(text("ALTER TABLE vocab_words ADD COLUMN tip TEXT"))
                        conn.commit()
                    conn.execute(text("ALTER TABLE vocab_words ALTER COLUMN example_sentence DROP NOT NULL"))
                    conn.commit()
                    # Coluna `example_sentences` (nova): três exemplos contextualizados
                    # usados pelo botão "Ver mais 3 exemplos" no Aprender.
                    # É TEXT com JSON para manter a migração simples e compatível.
                    if not _col_exists(conn, "vocab_words", "example_sentences"):
                        conn.execute(text("ALTER TABLE vocab_words ADD COLUMN example_sentences TEXT"))
                        conn.commit()
                    if not _col_exists(conn, "vocab_words", "pinyin"):
                        conn.execute(text("ALTER TABLE vocab_words ADD COLUMN pinyin TEXT"))
                        conn.commit()
                    if not _col_exists(conn, "vocab_words", "example_pinyin_sentences"):
                        conn.execute(text("ALTER TABLE vocab_words ADD COLUMN example_pinyin_sentences TEXT"))
                        conn.commit()
                    if not _col_exists(conn, "vocab_words", "example_translations"):
                        conn.execute(text("ALTER TABLE vocab_words ADD COLUMN example_translations TEXT"))
                        conn.commit()
                    # Coluna `language` (Acesso Especial): palavras antigas,
                    # todas em inglês, viram "ingles" — só entra conteúdo de
                    # outra língua quando explicitamente marcado como tal.
                    if not _col_exists(conn, "vocab_words", "language"):
                        conn.execute(text(
                            "ALTER TABLE vocab_words ADD COLUMN language VARCHAR "
                            "NOT NULL DEFAULT 'ingles'"
                        ))
                        conn.commit()
                    # Coluna `explanation` (nova): explicação mostrada no
                    # verso do card, junto com a resposta certa, só depois
                    # que o aluno responde — ver VocabLearnResult.
                    if not _col_exists(conn, "vocab_words", "explanation"):
                        conn.execute(text("ALTER TABLE vocab_words ADD COLUMN explanation TEXT"))
                        conn.commit()
                    # Coluna `category` (nova): categoria da tela "Aprender"
                    # (ex.: "saudacoes", "verbos"). Palavras antigas, todas
                    # cadastradas antes de existir categoria, viram
                    # "saudacoes" por padrão — o script de seed reclassifica
                    # a Parte 2 ("verbos") ao rodar de novo (upsert).
                    if not _col_exists(conn, "vocab_words", "level"):
                        conn.execute(text(
                            "ALTER TABLE vocab_words ADD COLUMN level VARCHAR NOT NULL DEFAULT 'A1'"
                        ))
                        conn.commit()
                    if not _col_exists(conn, "vocab_words", "category"):
                        conn.execute(text(
                            "ALTER TABLE vocab_words ADD COLUMN category VARCHAR "
                            "NOT NULL DEFAULT 'saudacoes'"
                        ))
                        conn.commit()
                    if not _col_exists(conn, "vocab_words", "review_flashcard_id"):
                        conn.execute(text(
                            "ALTER TABLE vocab_words ADD COLUMN review_flashcard_id INTEGER "
                            "REFERENCES flashcards(id) ON DELETE SET NULL"
                        ))
                        conn.commit()
                except Exception:
                    logger.exception(
                        "Falha ao migrar vocab_words (coluna tip / example_sentence opcional / language), ignorando."
                    )
                    conn.rollback()

            # Aprender → Revisar: first_correct_at em vocab_word_progress
            if _table_exists(conn, "vocab_word_progress"):
                try:
                    if not _col_exists(conn, "vocab_word_progress", "first_correct_at"):
                        conn.execute(text(
                            "ALTER TABLE vocab_word_progress ADD COLUMN first_correct_at TIMESTAMP"
                        ))
                        conn.commit()
                except Exception:
                    logger.exception(
                        "Falha ao migrar vocab_word_progress (first_correct_at), ignorando."
                    )
                    conn.rollback()

            # Revisar: status de progressão (Revisando / Aprofundando / Concluído)
            if _table_exists(conn, "card_progress"):
                try:
                    conn.execute(text(
                        "DO $$ BEGIN "
                        "CREATE TYPE reviewcardstatus AS ENUM "
                        "('revisando', 'aprofundando', 'concluido'); "
                        "EXCEPTION WHEN duplicate_object THEN NULL; END $$;"
                    ))
                    conn.commit()
                    if not _col_exists(conn, "card_progress", "review_status"):
                        conn.execute(text(
                            "ALTER TABLE card_progress ADD COLUMN review_status reviewcardstatus"
                        ))
                        conn.commit()
                    if not _col_exists(conn, "card_progress", "correct_streak"):
                        conn.execute(text(
                            "ALTER TABLE card_progress ADD COLUMN correct_streak INTEGER NOT NULL DEFAULT 0"
                        ))
                        conn.commit()
                    # Novos valores do enum + renomeação lógica revisando→aprendendo
                    for val in ("aprendendo", "dominando"):
                        try:
                            conn.execute(text(
                                f"ALTER TYPE reviewcardstatus ADD VALUE IF NOT EXISTS '{val}'"
                            ))
                            conn.commit()
                        except Exception:
                            conn.rollback()
                    try:
                        conn.execute(text(
                            "UPDATE card_progress SET review_status = 'aprendendo' "
                            "WHERE review_status::text = 'revisando'"
                        ))
                        conn.execute(text(
                            "UPDATE card_progress SET review_status = 'dominando' "
                            "WHERE review_status::text = 'aprofundando'"
                        ))
                        conn.commit()
                    except Exception:
                        conn.rollback()
                    # Modo de interação (flip / type_pt / type_speak)
                    conn.execute(text(
                        "DO $$ BEGIN "
                        "CREATE TYPE reviewmode AS ENUM ('flip', 'type_pt', 'type_target'); "
                        "EXCEPTION WHEN duplicate_object THEN NULL; END $$;"
                    ))
                    conn.commit()
                    for val in ("type_speak",):
                        try:
                            conn.execute(text(
                                f"ALTER TYPE reviewmode ADD VALUE IF NOT EXISTS '{val}'"
                            ))
                            conn.commit()
                        except Exception:
                            conn.rollback()
                    try:
                        conn.execute(text(
                            "UPDATE card_progress SET review_mode = 'type_speak' "
                            "WHERE review_mode::text = 'type_target'"
                        ))
                        conn.commit()
                    except Exception:
                        conn.rollback()
                    if not _col_exists(conn, "card_progress", "review_mode"):
                        conn.execute(text(
                            "ALTER TABLE card_progress ADD COLUMN review_mode reviewmode "
                            "NOT NULL DEFAULT 'flip'"
                        ))
                        conn.commit()
                except Exception:
                    logger.exception(
                        "Falha ao migrar card_progress (review_status / review_mode), ignorando."
                    )
                    conn.rollback()

            # Revisar: origem do flashcard (professor x aluno), usada para
            # priorizar os cards do professor na fila de revisão.
            if _table_exists(conn, "flashcards"):
                try:
                    conn.execute(text(
                        "DO $$ BEGIN "
                        "CREATE TYPE flashcardsource AS ENUM ('professor', 'aluno'); "
                        "EXCEPTION WHEN duplicate_object THEN NULL; END $$;"
                    ))
                    conn.commit()
                    if not _col_exists(conn, "flashcards", "source"):
                        conn.execute(text(
                            "ALTER TABLE flashcards ADD COLUMN source flashcardsource "
                            "NOT NULL DEFAULT 'professor'"
                        ))
                        conn.commit()
                        # Cards criados pelo botão "Adicionar flashcard" do aluno ou pelo
                        # popup de vocabulário/Q&A não tinham essa distinção antes — como
                        # não dá pra saber a origem retroativamente, tratamos os já
                        # existentes como 'professor' (mesmo comportamento de fila que
                        # tinham até aqui, sem perder prioridade nem criar regressão).
                except Exception:
                    logger.exception(
                        "Falha ao migrar flashcards (coluna source), ignorando."
                    )
                    conn.rollback()

            # Aprender: descrição opcional nos flashcards criados pelo aluno/professor.
            if _table_exists(conn, "flashcards"):
                try:
                    if not _col_exists(conn, "flashcards", "description"):
                        conn.execute(text("ALTER TABLE flashcards ADD COLUMN description TEXT"))
                        conn.commit()
                except Exception:
                    logger.exception("Falha ao migrar flashcards (description), ignorando.")
                    conn.rollback()

            # Acesso Especial: colunas novas em `users` (access_type,
            # native_language, target_language) — cadastro pela tela
            # "Acesso Especial" (Nome, e-mail @litstudent, senha, língua
            # nativa, língua-alvo). Bancos antigos não têm essas colunas nem
            # o tipo enum `accesstype` ainda.
            if _table_exists(conn, "users"):
                try:
                    conn.execute(text(
                        "DO $$ BEGIN "
                        "CREATE TYPE accesstype AS ENUM ('padrao', 'especial'); "
                        "EXCEPTION WHEN duplicate_object THEN NULL; END $$;"
                    ))
                    conn.commit()
                    if not _col_exists(conn, "users", "access_type"):
                        conn.execute(text(
                            "ALTER TABLE users ADD COLUMN access_type accesstype "
                            "NOT NULL DEFAULT 'padrao'"
                        ))
                        conn.commit()
                    if not _col_exists(conn, "users", "native_language"):
                        conn.execute(text("ALTER TABLE users ADD COLUMN native_language VARCHAR"))
                        conn.commit()
                    if not _col_exists(conn, "users", "target_language"):
                        conn.execute(text("ALTER TABLE users ADD COLUMN target_language VARCHAR"))
                        conn.commit()
                    if not _col_exists(conn, "users", "age"):
                        conn.execute(text("ALTER TABLE users ADD COLUMN age INTEGER"))
                        conn.commit()
                    if not _col_exists(conn, "users", "nationality"):
                        conn.execute(text("ALTER TABLE users ADD COLUMN nationality VARCHAR"))
                        conn.commit()
                    # Plano (free/premium/pro) e código promocional do novo
                    # cadastro. Sem DEFAULT: contas já existentes ficam NULL.
                    if not _col_exists(conn, "users", "plan"):
                        conn.execute(text("ALTER TABLE users ADD COLUMN plan VARCHAR"))
                        conn.commit()
                    if not _col_exists(conn, "users", "promo_code"):
                        conn.execute(text("ALTER TABLE users ADD COLUMN promo_code VARCHAR"))
                        conn.commit()
                except Exception:
                    logger.exception(
                        "Falha ao migrar users (access_type/native_language/target_language), ignorando."
                    )
                    conn.rollback()

            # "Prévia do Dominando": card_progress.is_showcase e
            # users.dominando_showcase_done — ver get_review_queue em
            # routers/flashcards.py.
            if _table_exists(conn, "card_progress"):
                try:
                    if not _col_exists(conn, "card_progress", "is_showcase"):
                        conn.execute(text(
                            "ALTER TABLE card_progress ADD COLUMN is_showcase "
                            "BOOLEAN NOT NULL DEFAULT FALSE"
                        ))
                        conn.commit()
                except Exception:
                    logger.exception(
                        "Falha ao migrar card_progress (coluna is_showcase), ignorando."
                    )
                    conn.rollback()

            if _table_exists(conn, "users"):
                try:
                    if not _col_exists(conn, "users", "dominando_showcase_done"):
                        conn.execute(text(
                            "ALTER TABLE users ADD COLUMN dominando_showcase_done "
                            "BOOLEAN NOT NULL DEFAULT FALSE"
                        ))
                        conn.commit()
                except Exception:
                    logger.exception(
                        "Falha ao migrar users (coluna dominando_showcase_done), ignorando."
                    )
                    conn.rollback()

            # Starter flashcards: suporte a pares língua-origem -> língua-alvo.
            # Cards antigos ficam com origem "pt" para preservar compatibilidade.
            if _table_exists(conn, "starter_flashcards"):
                try:
                    if not _col_exists(conn, "starter_flashcards", "source_language"):
                        conn.execute(text(
                            "ALTER TABLE starter_flashcards ADD COLUMN source_language VARCHAR "
                            "NOT NULL DEFAULT 'pt'"
                        ))
                        conn.commit()

                    # A constraint antiga só diferenciava pela língua-alvo.
                    # Ela impediria, por exemplo, PT->inglês e FR->inglês de coexistirem.
                    old_constraint = conn.execute(text("""
                        SELECT tc.constraint_name
                        FROM information_schema.table_constraints tc
                        WHERE tc.table_schema = 'public'
                          AND tc.table_name = 'starter_flashcards'
                          AND tc.constraint_type = 'UNIQUE'
                          AND tc.constraint_name = 'uq_starter_language_front_back'
                    """)).first()
                    if old_constraint:
                        conn.execute(text(
                            'ALTER TABLE starter_flashcards DROP CONSTRAINT "uq_starter_language_front_back"'
                        ))
                        conn.commit()

                    new_constraint = conn.execute(text("""
                        SELECT 1
                        FROM information_schema.table_constraints
                        WHERE table_schema = 'public'
                          AND table_name = 'starter_flashcards'
                          AND constraint_name = 'uq_starter_source_target_front_back'
                    """)).first()
                    if not new_constraint:
                        conn.execute(text(
                            'ALTER TABLE starter_flashcards ADD CONSTRAINT "uq_starter_source_target_front_back" '
                            'UNIQUE (source_language, language, front, back)'
                        ))
                        conn.commit()
                except Exception:
                    logger.exception(
                        "Falha ao migrar starter_flashcards para pares origem->alvo, ignorando."
                    )
                    conn.rollback()

            for enum_name, value in _ENUM_VALUE_FIXES:
                try:
                    _add_enum_value(conn, enum_name, value)
                    conn.commit()
                except Exception:
                    logger.exception(
                        "Falha ao adicionar valor '%s' ao enum %s (ignorando).",
                        value, enum_name,
                    )
                    conn.rollback()
                    continue

            for table, column, ref_table, ref_column, action in _FK_ONDELETE_FIXES:
                try:
                    if _table_exists(conn, table):
                        _fix_fk_ondelete(conn, table, column, ref_table, ref_column, action)
                except Exception:
                    logger.exception(
                        "Falha ao corrigir ON DELETE de %s.%s -> %s.%s (ignorando, sem impacto nos dados).",
                        table, column, ref_table, ref_column,
                    )
                    conn.rollback()
                    continue
            conn.commit()

    logger.info("run_migrations() concluído com sucesso (nenhuma migração pendente).")
