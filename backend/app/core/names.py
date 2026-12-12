"""How the app addresses people."""


def first_name(name: str) -> str:
    """Patient-facing text greets by first name ("Ramesh, here is your care card"), as staff
    do on the ward; the record keeps the full name."""
    return name.strip().split(" ")[0] if name.strip() else name
