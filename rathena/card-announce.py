# Bifrost's card-drop announcement: marks every card in the pinned rAthena's Pre-Renewal item database with
# DropAnnounce, so that the map server tells everyone online when a player gets one. The original Pre-Renewal
# game announced no card drops; this is Bifrost's addition.
#
#   python3 card-announce.py <rathena root> <output yml, relative to the root>
#
# A card is an item whose rAthena Type is Card, and any item numbered 4001 to 4699 (the Pre-Renewal card ids).
# The output is an item_db import that only switches the flag on: rAthena keeps every other field of an item
# that already exists (ItemDatabase::parseBodyNode in src/map/itemdb.cpp reads each field only when present).
# rathena/db/bifrost_item_db.yml loads it from its Footer.
#
# With the flag, rAthena sends ZC_BROADCASTING_SPECIAL_ITEM_OBTAIN (0x07fd) to all players when the item goes
# into a player's bag from a monster: picked up from the floor (pc_takeitem in src/map/pc.cpp), looted
# automatically (mob_item_drop in src/map/mob.cpp) or given as an MVP prize (mob_dead). A card that only lies
# on the floor, or one a player dropped and another picked up, is not announced.
import re
import sys
from pathlib import Path

SOURCES = ("db/pre-re/item_db_usable.yml", "db/pre-re/item_db_equip.yml", "db/pre-re/item_db_etc.yml")
CARD_RANGE = range(4001, 4700)

ENTRY = re.compile(r"^  - Id:\s*(\d+)\s*$")
FIELD = re.compile(r"^    Type:\s*(\S+)\s*$")


def card_ids(text):
    """The ids of the cards in one rAthena item_db file."""
    ids = set()
    current = None
    for line in text.splitlines():
        entry = ENTRY.match(line)
        if entry:
            current = int(entry.group(1))
            if current in CARD_RANGE:
                ids.add(current)
            continue
        field = FIELD.match(line)
        if field and current is not None and field.group(1) == "Card":
            ids.add(current)
    return ids


def render(ids):
    lines = [
        "# Written by rathena/card-announce.py when the game image is built: every card announces who got it.",
        "Header:",
        "  Type: ITEM_DB",
        "  Version: 3",
        "",
        "Body:",
    ]
    for item in sorted(ids):
        lines += [f"  - Id: {item}", "    Flags:", "      DropAnnounce: true"]
    return "\n".join(lines) + "\n"


def main(root, output):
    root = Path(root)
    ids = set()
    for source in SOURCES:
        path = root / source
        if path.exists():
            ids |= card_ids(path.read_text(encoding="utf-8", errors="replace"))
    if not ids:
        sys.exit(f"card-announce: no cards found under {root}")
    target = root / output
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(render(ids), encoding="utf-8", newline="\n")
    print(f"card-announce: {len(ids)} cards announce their drops")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: card-announce.py <rathena root> <output yml>")
    main(sys.argv[1], sys.argv[2])
