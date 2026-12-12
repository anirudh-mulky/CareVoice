from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core import ratelimit
from app.main import create_app
from tests.support import make_settings, sign_in_as


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    ratelimit.reset()
    with TestClient(create_app(make_settings(tmp_path))) as c:
        sign_in_as(c, "dr-priya")
        yield c
