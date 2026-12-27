import re
from typing import NamedTuple

from files import HERE

RULE = re.compile(r"(.+?) ([=~#>])([a-z]{2})? (.+?)\s*$")


class Rules(NamedTuple):
    same: list
    translations: list
    different: set
    renamed: dict
    renamed_by_maker: list


def comparable(title):
    return re.sub(r"[\W_]+", " ", title.casefold()).strip() or title


def are_different(different, title, other_title):
    return frozenset((comparable(title), comparable(other_title))) in different


def read_rules():
    rules = Rules([], [], set(), {}, [])
    for line in (HERE / "doubles.txt").read_text("utf8").splitlines():
        rule = RULE.match(line)
        if not rule or line.startswith("//"):
            continue
        title, sign, language, other_title = rule.groups()
        by_maker = re.match(r"(.+) @(.+)", title) if sign == ">" else None
        if by_maker:
            rules.renamed_by_maker.append((comparable(by_maker[1]), by_maker[2].lower(), other_title))
        elif sign == "=":
            rules.same.append((title, other_title))
        elif sign == "~":
            rules.translations.append((title, other_title, language))
        elif sign == "#":
            rules.different.add(frozenset((comparable(title), comparable(other_title))))
        else:
            rules.renamed[comparable(title)] = other_title
    return rules
