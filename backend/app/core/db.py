"""Database engine and sessions. SQLite by default, Postgres via DATABASE_URL."""

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from fastapi import Request
from sqlalchemy import Engine, MetaData, create_engine, event, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

NAMING = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING)


def _enable_sqlite_foreign_keys(dbapi_conn: Any, _: Any) -> None:
    cursor = dbapi_conn.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


def make_engine(url: str) -> Engine:
    parsed = make_url(url)
    if parsed.get_backend_name() != "sqlite":
        return create_engine(url, pool_pre_ping=True)

    if parsed.database and parsed.database != ":memory:":
        Path(parsed.database).parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(url, connect_args={"check_same_thread": False})
    event.listen(engine, "connect", _enable_sqlite_foreign_keys)
    return engine


class Database:
    def __init__(self, url: str) -> None:
        self.url = url
        self.engine = make_engine(url)
        self.session_factory = sessionmaker(self.engine, expire_on_commit=False)

    def create_all(self) -> None:
        from app.core import models  # noqa: F401  (registers every table on Base.metadata)

        Base.metadata.create_all(self.engine)

    def schema_drift(self) -> list[str]:
        """Tables or columns the models expect but the database lacks (no migrations yet)."""
        from app.core import models  # noqa: F401

        insp = inspect(self.engine)
        existing = set(insp.get_table_names())
        if not existing:
            return []  # fresh database
        drift: list[str] = []
        for table in Base.metadata.sorted_tables:
            if table.name not in existing:
                drift.append(table.name)
                continue
            have = {c["name"]: c for c in insp.get_columns(table.name)}
            for column in table.columns:
                found = have.get(column.name)
                if found is None:
                    drift.append(f"{table.name}.{column.name}")
                elif not column.primary_key and bool(found["nullable"]) != bool(column.nullable):
                    drift.append(f"{table.name}.{column.name} (nullable)")
        return drift

    def add_missing_columns(self) -> list[str]:
        """Additive upgrade with no data loss: add every missing nullable column in place.

        New tables come from create_all(). Anything else (a NOT NULL column, a changed type or
        nullability) is left for a real migration and reported by schema_drift().
        """
        from app.core import models  # noqa: F401

        insp = inspect(self.engine)
        existing = set(insp.get_table_names())
        added: list[str] = []
        with self.engine.begin() as conn:
            for table in Base.metadata.sorted_tables:
                if table.name not in existing:
                    continue
                have = {c["name"] for c in insp.get_columns(table.name)}
                for column in table.columns:
                    if column.name in have or not column.nullable or column.primary_key:
                        continue
                    ddl = column.type.compile(dialect=self.engine.dialect)
                    conn.execute(
                        text(f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {ddl}')
                    )
                    added.append(f"{table.name}.{column.name}")
        return added

    def drop_all(self) -> None:
        from app.core import models  # noqa: F401

        Base.metadata.drop_all(self.engine)

    @contextmanager
    def session(self) -> Iterator[Session]:
        """One unit of work: commits on success, rolls back on error."""
        session = self.session_factory()
        try:
            yield session
            session.commit()
        except Exception:
            session.rollback()
            raise
        finally:
            session.close()


def get_session(request: Request) -> Iterator[Session]:
    """FastAPI dependency: a session that commits when the request succeeds."""
    db: Database = request.app.state.db
    with db.session() as session:
        yield session
