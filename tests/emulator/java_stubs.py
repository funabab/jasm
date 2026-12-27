import re
from dataclasses import dataclass, field

PRIMITIVES = {
    "B": "byte",
    "C": "char",
    "D": "double",
    "F": "float",
    "I": "int",
    "J": "long",
    "S": "short",
    "Z": "boolean",
    "V": "void",
}
METHOD = re.compile(r"\s*((?:\w+ )*)([\w<>$]+)\((.*?)\)(\S+)")


@dataclass(frozen=True)
class JavaType:
    name: str
    dimensions: int = 0

    @property
    def is_primitive(self):
        return self.name in PRIMITIVES.values()

    def __str__(self):
        return self.name.replace("/", ".") + "[]" * self.dimensions


@dataclass
class Method:
    name: str
    is_static: bool
    parameters: list
    returns: JavaType


@dataclass
class JavaClass:
    kind: str
    parent: str | None
    interfaces: list
    members: list = field(default_factory=list)


def parse_types(descriptor):
    types, at = [], 0
    while at < len(descriptor):
        dimensions = 0
        while descriptor[at] == "[":
            dimensions += 1
            at += 1
        if descriptor[at] == "L":
            end = descriptor.index(";", at)
            name = descriptor[at + 1 : end]
            at = end + 1
        else:
            name = PRIMITIVES[descriptor[at]]
            at += 1
        types.append(JavaType(name, dimensions))
    return types


def parse_class(words):
    kind, name, *more = words
    if kind == "interface":
        parent, interfaces = None, more[0] if more else "-"
    else:
        parent, interfaces = more[0] if more else None, more[1] if len(more) > 1 else "-"
    return name, JavaClass(kind, parent, [] if interfaces == "-" else interfaces.split(","))


def constant_declaration(words):
    name, descriptor, *more = [word for word in words[1:] if word != "static"]
    if "=" in words and re.fullmatch(r"-?\d+", words[-1]) and descriptor in PRIMITIVES:
        type_name = PRIMITIVES[descriptor]
        suffix = "L" if descriptor == "J" else ""
        return f"public static final {type_name} {name} = ({type_name}) {words[-1]}{suffix};"
    if more and descriptor == "Ljava/lang/String;" and words[-1].startswith('"'):
        return f"public static final String {name} = {words[-1]};"
    return None


def parse_method(line):
    match = METHOD.match(line)
    if not match or match[2] == "<clinit>":
        return None
    flags, name, parameters, returns = match.groups()
    return Method(name, "static" in flags, parse_types(parameters), parse_types(returns)[0])


def read_declarations(folder):
    classes, current = {}, None
    for file in sorted(folder.iterdir()):
        for line in file.read_text().splitlines():
            words = line.split()
            if not words or words[0].startswith("#") or words[0] in ("needs", "names"):
                continue
            if not line.startswith(" "):
                name, current = parse_class(words)
                classes[name] = current
                continue
            member = constant_declaration(words) if words[0] == "f" else parse_method(line)
            if member:
                current.members.append(member)
    return classes


def value_returned(returns):
    if returns == JavaType("void"):
        return ""
    if returns == JavaType("boolean"):
        return "return false;"
    return "return 0;" if returns.is_primitive and not returns.dimensions else "return null;"


class StubWriter:
    def __init__(self, folder):
        self.classes = read_declarations(folder)

    def write(self, folder):
        files = []
        for name, declared in self.classes.items():
            if name.startswith(("java/", "jasm/")) or "$" in name:
                continue
            file = folder / f"{name}.java"
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(self.source(name, declared))
            files.append(file)
        return files

    def is_known(self, java_type):
        name = java_type.name
        if java_type.is_primitive or name.startswith("java/"):
            return True
        return name in self.classes and "$" not in name and not name.startswith("jasm/")

    def method_source(self, class_name, is_interface, method):
        parameters = ", ".join(f"{java_type} a{i}" for i, java_type in enumerate(method.parameters))
        if method.name == "<init>":
            return f"public {class_name}({parameters}) {{ }}"
        body = f"{method.returns} {method.name}({parameters}) {{ {value_returned(method.returns)} }}"
        if is_interface:
            return f"{'static' if method.is_static else 'default'} {body}"
        return f"public {'static ' if method.is_static else ''}{body}"

    def header(self, short_name, declared):
        interfaces = ", ".join(name.replace("/", ".") for name in declared.interfaces if self.is_known(JavaType(name)))
        if declared.kind == "interface":
            return f"public interface {short_name}" + (f" extends {interfaces}" if interfaces else "")
        usual_parent = "java/lang/Exception" if declared.kind == "throwable" else "java/lang/Object"
        parent = (declared.parent or usual_parent).replace("/", ".")
        return f"public class {short_name} extends {parent}" + (f" implements {interfaces}" if interfaces else "")

    def source(self, name, declared):
        package, short_name = name.rsplit("/", 1)
        is_interface = declared.kind == "interface"
        lines = []
        for member in declared.members:
            if isinstance(member, str):
                lines.append(member)
            elif all(map(self.is_known, [*member.parameters, member.returns])):
                lines.append(self.method_source(short_name, is_interface, member))
        if not is_interface and not any(line.startswith(f"public {short_name}()") for line in lines):
            lines.append(f"public {short_name}() {{ }}")
        body = "\n".join(dict.fromkeys(lines))
        return f"package {package.replace('/', '.')};\n{self.header(short_name, declared)} {{\n{body}\n}}\n"
