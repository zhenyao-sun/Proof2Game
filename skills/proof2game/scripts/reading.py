"""Bind sentence cards to the exact English script and Chinese translation."""

import re


DISPLAY = (
    r"\\begin\{(?P<env>align(?:at)?\*?|flalign\*?|equation\*?|gather\*?|multline\*?)\}"
    r"[\s\S]*?\\end\{(?P=env)\}|\\\[[\s\S]*?\\\]|(?<!\\)\$\$[\s\S]*?(?<!\\)\$\$"
)
INLINE = r"\\\([\s\S]*?\\\)|(?<!\\)\$(?!\$)(?:\\.|[^$])*?(?<!\\)\$"
TEX_ARGUMENT = r"\\(?:label|ref|eqref|autoref|cite)\{[^{}]*\}(?:\*\{[^{}]*\})?"
OPEN_ENV = r"\\begin\{[A-Za-z*]+\}(?:\[[^\]]*\])?"
ABBREVIATION = r"(?i:\b(?:e\.g\.|i\.e\.|et\s+al\.|cf\.|fig\.|eq\.|dr\.|pp?\.)(?=\s))"
TOKENS = re.compile(
    rf"(?P<display>{DISPLAY})|(?P<inline>{INLINE})|"
    rf"{TEX_ARGUMENT}|{OPEN_ENV}|{ABBREVIATION}|"
    r"(?P<punctuation>[。！？]|[.!?](?=(?:[”’\"')\]]*)?(?:\s|$|\\end\{)))"
)
END_ENV = re.compile(r"(?:(?:\s*)\\end\{[A-Za-z*]+\})*")
MATH = re.compile(f"{DISPLAY}|{INLINE}")
ANCHOR = re.compile(TEX_ARGUMENT)

def display_ends_sentence(raw):
    if raw.startswith(r"\begin"):
        body = raw[:raw.rindex(r"\end{")]
    else:
        body = raw[:-2]
    body = re.sub(r"(?:\\(?:label|tag)\{[^{}]*\}\s*)+", "", body)
    return body.rstrip().endswith((".", "。", "?", "？", "!"))


def sentence_spans(text):
    start = 0
    spans = []
    for token in TOKENS.finditer(text):
        if token.start() < start:
            continue
        is_stop = token["punctuation"] or (
            token["display"] and display_ends_sentence(token["display"])
        )
        if not is_stop:
            continue
        end = token.end()
        while end < len(text) and text[end] in "”’\"')]":
            end += 1
        if text.startswith((".", "。"), end) and token["display"]:
            end += 1
        end = END_ENV.match(text, end).end()
        if text[start:end].strip():
            spans.append((start, end))
        start = end
    if text[start:].strip():
        spans.append((start, len(text)))
    elif spans:
        spans[-1] = (spans[-1][0], len(text))
    return spans


def signature(text):
    math = list(MATH.finditer(text))
    events = [(m.start(), re.sub(r"\s+", "", m[0])) for m in math]
    events.extend((m.start(), re.sub(r"\s+", "", m[0])) for m in ANCHOR.finditer(text)
                  if not any(x.start() <= m.start() < x.end() for x in math))
    return [value for _, value in sorted(events)]


INDEX = 'reading-sentences.json'


def translated_spans(text, ends):
    if ends is None:
        return sentence_spans(text)
    if (not isinstance(ends, list) or not ends or ends[-1] != len(text)
            or any(type(end) is not int for end in ends)):
        raise ValueError('Chinese sentence ends must cover the full component.')
    spans = list(zip([0, *ends[:-1]], ends))
    protected = list(MATH.finditer(text)) + list(ANCHOR.finditer(text))
    if any(start >= end or not text[start:end].strip() for start, end in spans):
        raise ValueError('Chinese sentence ends must be increasing and nonempty.')
    if any(match.start() < end < match.end() for end in ends for match in protected):
        raise ValueError('A Chinese sentence boundary splits a formula or reference.')
    return spans


def browser_spans(text, spans):
    # Python indexes code points, while browser slices index UTF-16 code units.
    start = 0
    for left, right in spans:
        end = start + len(text[left:right].encode('utf-16-le')) // 2
        yield [start, end]
        start = end


def make_index(game, alignment=None):
    if alignment is None:
        alignment = {}
    if not isinstance(alignment, dict) or alignment.keys() - {row['id'] for row in game['levels']}:
        raise ValueError('Reading alignment must refer to exported level IDs.')
    levels = {}
    for level in game['levels']:
        identifier = level['id']
        english = level['component_tex']
        chinese = game['chinese']['levels'][identifier]['text']
        en = sentence_spans(english)
        zh = translated_spans(chinese, alignment.get(identifier))
        if not en or len(en) != len(zh):
            raise ValueError(f'{identifier}: found {len(en)} English and {len(zh)} Chinese sentences. '
                             'Align the translation or supply reviewed Chinese sentence boundaries.')
        for number, ((left, right), (start, end)) in enumerate(zip(en, zh), 1):
            if signature(english[left:right]) != signature(chinese[start:end]):
                raise ValueError(f'{identifier}, sentence {number}: the formula or reference differs '
                                 'between languages. Check the translation and sentence boundary.')
        levels[identifier] = [dict(en=a, zh=b) for a, b in
                              zip(browser_spans(english, en), browser_spans(chinese, zh))]
    return dict(schema=1, snapshot_digest=game['snapshot_digest'], levels=levels)
