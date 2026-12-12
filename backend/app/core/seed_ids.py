"""Stable ids for seed records: "patient:ramesh" maps to the same UUID after every reset,
so patient links and test ids never change."""

import uuid

SEED_NAMESPACE = uuid.UUID("6f1c2b7e-3d4a-4c1e-9b8a-0c5e7d2f1a90")


def seed_id(key: str) -> uuid.UUID:
    """Stable UUID for a seed key, e.g. seed_id("patient:ramesh")."""
    return uuid.uuid5(SEED_NAMESPACE, key)


def seed_people() -> list[dict[str, object]]:
    """The seeded staff (app/seed/users.json): the demo's "Try as" list, in file order."""
    import json
    from pathlib import Path

    path = Path(__file__).resolve().parents[1] / "seed" / "users.json"
    people: list[dict[str, object]] = json.loads(path.read_text("utf-8"))
    return people
