"""The case upload tables arrive on an existing database with no data lost (no migrations:
create_all adds the new tables, add_missing_columns the one new nullable column)."""

import re
import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import inspect

from app.main import create_app
from tests.support import make_settings

NEW_TABLES = ("case_records", "case_pages", "case_uploads")


def _old_database(path: Path) -> int:
    """Turn a fresh database into one from before this change: no case tables, and discharges
    without case_record_id. Returns how many discharges it holds."""
    con = sqlite3.connect(path)
    con.execute("PRAGMA foreign_keys=OFF")
    for table in NEW_TABLES:
        con.execute(f'DROP TABLE "{table}"')
    (sql,) = con.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='discharges'"
    ).fetchone()
    sql = re.sub(r",\s*case_record_id [^,]+", "", sql)
    sql = re.sub(r",\s*CONSTRAINT \w+ FOREIGN KEY\(case_record_id\)[^)]*\)", "", sql)
    assert "case_record_id" not in sql
    cols = [r[1] for r in con.execute("PRAGMA table_info(discharges)") if r[1] != "case_record_id"]
    names = ", ".join(f'"{c}"' for c in cols)
    con.execute(sql.replace("CREATE TABLE discharges", "CREATE TABLE discharges_old", 1))
    con.execute(f"INSERT INTO discharges_old ({names}) SELECT {names} FROM discharges")
    con.execute("DROP TABLE discharges")
    con.execute("ALTER TABLE discharges_old RENAME TO discharges")
    con.commit()
    (count,) = con.execute("SELECT COUNT(*) FROM discharges").fetchone()
    con.close()
    return int(count)


def test_an_existing_database_gains_the_case_tables_with_no_data_loss(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    with TestClient(create_app(settings)):
        pass  # first start: seeds the demo data
    before = _old_database(tmp_path / "test.db")
    assert before > 0

    app = create_app(settings)
    with TestClient(app):
        engine = app.state.db.engine
        insp = inspect(engine)
        assert set(NEW_TABLES) <= set(insp.get_table_names())
        assert "case_record_id" in {c["name"] for c in insp.get_columns("discharges")}
    con = sqlite3.connect(tmp_path / "test.db")
    (after,) = con.execute("SELECT COUNT(*) FROM discharges").fetchone()
    con.close()
    assert after == before
