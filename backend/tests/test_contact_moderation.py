import json
from pathlib import Path

import pytest

from app.chat.moderation import contains_contact

cases = json.loads(Path(__file__).with_name("contact-cases.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", cases, ids=[case["name"] for case in cases])
def test_chat_contact_detection(case):
    assert contains_contact(
        case["text"], case.get("recent", []), profile_name=case.get("profile_name", ""),
    ) is case["blocked"]
