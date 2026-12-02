# Adds Bifrost's quest indicators to the pinned rAthena NPCs without changing their quest logic.
import json
import re
import sys
from pathlib import Path


def closing_brace(text, start):
    depth = 0
    quoted = False
    line_comment = False
    block_comment = False
    escaped = False
    i = start
    while i < len(text):
        c = text[i]
        pair = text[i:i + 2]
        if line_comment:
            if c == '\n':
                line_comment = False
        elif block_comment:
            if pair == '*/':
                block_comment = False
                i += 1
        elif quoted:
            if escaped:
                escaped = False
            elif c == '\\':
                escaped = True
            elif c == '"':
                quoted = False
        elif pair == '//':
            line_comment = True
            i += 1
        elif pair == '/*':
            block_comment = True
            i += 1
        elif c == '"':
            quoted = True
        elif c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
            if depth == 0:
                return i
        i += 1
    raise ValueError('Unclosed NPC script')


def add_markers(text, entry):
    # Hidden suffixes belong to the original NPC; a manifest name without one matches its unique prefix.
    name = re.escape(entry['name'])
    suffix = '' if '#' in entry['name'] else '(?:#[^\\t]+)?'
    header = re.search(r'^\w+,\d+,\d+,\d+\t+script\t+' + name + suffix + r'\t+[^\n]*?\{', text, re.M)
    if not header:
        raise ValueError('Quest NPC not found: ' + entry['name'])
    start = header.end() - 1
    end = closing_brace(text, start)
    body = text[start:end]
    if '// Bifrost quest indicators' in body:
        return text
    calls = '\n\t// Bifrost quest indicators; eligibility stays in the original character quest variables.\n'
    for mark in entry['marks']:
        condition = mark['when'].replace('\\', '\\\\').replace('"', '\\"')
        calls += f'\tquestinfo {mark["effect"]}, {mark["color"]}, "{condition}";\n'
    init = re.search(r'^OnInit:\s*$', body, re.M)
    if init:
        at = start + init.end()
        return text[:at] + calls + text[at:]
    return text[:end] + '\n\tend;\n\nOnInit:' + calls + '\tend;\n' + text[end:]


def main():
    root = Path(sys.argv[1])
    entries = json.loads(Path(sys.argv[2]).read_text())
    for entry in entries:
        file = root / entry['file']
        # NPC sources mix encodings. A byte-preserving decode leaves their original text untouched.
        file.write_bytes(add_markers(file.read_bytes().decode('latin-1'), entry).encode('latin-1'))
    print(f'Added quest indicators to {len(entries)} original NPCs.')


if __name__ == '__main__':
    main()
