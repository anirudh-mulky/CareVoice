import pytest

from app.rules.language import detect_script


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("ಕಣ್ಣು ತುಂಬಾ ಕೆಂಪಾಗಿದೆ", "kn"),
        ("आँख बहुत लाल है", "hi"),
        ("கண் ரொம்ப சிவப்பா இருக்கு", "ta"),
        ("आँख में dard है", "hi"),  # mixed, mostly Devanagari
        ("కన్ను చాలా ఎర్రగా ఉంది", "te"),
        ("കണ്ണ് വളരെ ചുവന്നു", "ml"),
        ("આંખ બહુ લાલ છે", "gu"),
        ("ਅੱਖ ਬਹੁਤ ਲਾਲ ਹੈ", "pa"),
        ("ଆଖି ବହୁତ ନାଲି", "or"),
        ("চোখ খুব লাল", "bn"),
        ("চকু বৰ ৰঙা হৈছে", "as"),  # ৰ is only in the Assamese alphabet
        ("آنکھ بہت لال ہے", "ur"),
        ("ᱢᱮᱫ ᱟᱹᱰᱤ ᱨᱟᱹᱜ", "sat"),
        ("ꯃꯤꯠ ꯑꯁꯤ ꯑꯉꯥꯡꯕ", "mni"),
        ("Kannu tumba kempagide", None),  # romanised: could be anything
        ("my eye is red", None),
        ("", None),
        ("123 !!", None),
    ],
)
def test_detect_script(text: str, expected: str | None) -> None:
    assert detect_script(text) == expected


@pytest.mark.parametrize(
    ("text", "current", "expected"),
    [
        # Devanagari from a Marathi, Nepali or Konkani patient is their own language.
        ("डोळा खूप लाल आहे", "mr", "mr"),
        ("आँखा धेरै रातो छ", "ne", "ne"),
        ("दोळो खूब तांबडो", "kok", "kok"),
        # A Kannada patient writing Devanagari: suggest Hindi, the script's usual language.
        ("आँख बहुत लाल है", "kn", "hi"),
        # Bengali script from an Assamese or Manipuri patient stays theirs.
        ("চোখ খুব লাল", "as", "as"),
        ("মিৎ অসি অঙাংবা", "mni", "mni"),
        # The Arabic script is shared by Urdu, Kashmiri and Sindhi.
        ("اک تمام ڳاڙهي آهي", "sd", "sd"),
        ("آنکھ بہت لال ہے", "ks", "ks"),
        ("آنکھ بہت لال ہے", "hi", "ur"),
        # A script only one language uses always names it.
        ("ಕಣ್ಣು ಕೆಂಪಾಗಿದೆ", "hi", "kn"),
        ("ಕಣ್ಣು ಕೆಂಪಾಗಿದೆ", "kn-IN", "kn"),
    ],
)
def test_a_shared_script_keeps_the_patients_own_language(
    text: str, current: str, expected: str
) -> None:
    assert detect_script(text, current) == expected
