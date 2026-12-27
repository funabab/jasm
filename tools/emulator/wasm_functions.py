import argparse
import collections
from pathlib import Path

HEADER_SIZE = 8
CUSTOM_SECTION = 0
CODE_SECTION = 10
FUNCTION_NAMES = 1
LARGEST_NAMESPACES = 45


class Reader:
    def __init__(self, data, position=0):
        self.data = data
        self.position = position

    def number(self):
        value = shift = 0
        while True:
            byte = self.data[self.position]
            self.position += 1
            value |= (byte & 0x7F) << shift
            shift += 7
            if byte < 0x80:
                return value

    def bytes(self, count):
        self.position += count
        return self.data[self.position - count : self.position]

    def blocks(self):
        while self.position < len(self.data):
            kind = self.bytes(1)[0]
            yield kind, Reader(self.bytes(self.number()))


def read_code_sizes(section):
    sizes = []
    for _ in range(section.number()):
        size = section.number()
        section.bytes(size)
        sizes.append(size)
    return sizes


def read_function_names(section):
    names = {}
    for kind, block in section.blocks():
        if kind == FUNCTION_NAMES:
            for _ in range(block.number()):
                index = block.number()
                names[index] = block.bytes(block.number()).decode(errors="replace")
    return names


def main():
    parser = argparse.ArgumentParser(
        description="Tells the size of the code in each namespace and the largest functions. "
        "Names are only in a module built with --symbols."
    )
    parser.add_argument("module", type=Path)
    parser.add_argument("functions", type=int, nargs="?", default=50, help="how many functions are listed")
    arguments = parser.parse_args()
    sizes, names = [], {}
    for kind, section in Reader(arguments.module.read_bytes(), HEADER_SIZE).blocks():
        if kind == CODE_SECTION:
            sizes = read_code_sizes(section)
        elif kind == CUSTOM_SECTION and section.bytes(section.number()) == b"name":
            names = read_function_names(section)
    functions = sorted(((size, names.get(index, "?")) for index, size in enumerate(sizes)), reverse=True)
    namespaces = collections.Counter()
    for size, name in functions:
        namespaces[".".join(name.split(".")[:2])] += size
    for namespace, size in namespaces.most_common(LARGEST_NAMESPACES):
        print(f"{size:9} {namespace}")
    print()
    for size, name in functions[: arguments.functions]:
        print(f"{size:7} {name[:110]}")


if __name__ == "__main__":
    main()
