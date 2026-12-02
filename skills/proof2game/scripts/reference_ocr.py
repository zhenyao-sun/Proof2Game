"""Bind a checked reference transcription to the exact local PDF."""
import argparse
import fcntl
import hashlib
import json
from pathlib import Path
import re

from intake import read_json, write_atomic, write_json


MODEL = 'gpt-6.1-terra'
EFFORT = 'high'
METHOD = 'visual-page-images'
PAGE = re.compile(r'^<!-- page: ([1-9]\d*) -->[ \t]*\r?$', re.MULTILINE)
DRAFT = re.compile(r'^<!-- draft page -->[ \t]*\r?$', re.MULTILINE)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def check_markdown(data, pages):
    text = data.decode('utf-8')
    if DRAFT.search(text):
        raise ValueError('Finish the draft pages before binding the transcription.')
    boundaries = list(PAGE.finditer(text))
    if type(pages) is not int or pages < 1 or len(boundaries) != pages or any(
            int(m[1]) != number for number, m in enumerate(boundaries, 1)):
        raise ValueError('Markdown must have exactly one marker for every physical PDF page, in order.')
    for match, end in zip(boundaries, [m.start() for m in boundaries[1:]] + [len(text)]):
        if not text[match.end():end].strip():
            raise ValueError(f'Missing content for physical page {match[1]}; mark truly blank pages explicitly.')


def metadata(data, pages, pdf_sha256):
    return dict(schema=1, method=METHOD, model=MODEL, reasoning_effort=EFFORT, pages=pages,
                pdf_sha256=pdf_sha256, sha256=sha(data))


def read_transcript(pdf, pages, pdf_sha256):
    markdown = pdf.with_suffix('.md')
    receipt = pdf.with_suffix('.ocr.json')
    if not markdown.is_file() or not receipt.is_file():
        raise ValueError(f'Missing Terra reference transcription or its binding at {markdown}.')
    data = markdown.read_bytes()
    expected = metadata(data, pages, pdf_sha256)
    if read_json(receipt) != expected:
        raise ValueError(f'Reference transcription binding differs from the current PDF or Markdown at {markdown}.')
    check_markdown(data, pages)
    return expected, data


def bind_transcript(source_record, markdown):
    """Install a visually checked transcript and record the bytes it was checked against."""
    row = read_json(source_record)
    pdf = source_record.parent / (row.get('pdf_path') or row.get('pdf') or 'original.pdf')
    pages = row.get('pages', row.get('page_count'))
    data = markdown.read_bytes()
    check_markdown(data, pages)
    with pdf.open('rb') as original:
        fcntl.flock(original, fcntl.LOCK_EX)
        pdf_bytes = original.read()
        pdf_sha256 = sha(pdf_bytes)
        if not pdf_bytes.startswith(b'%PDF-') or pdf_sha256 != row.get('sha256'):
            raise ValueError('The source record must match the exact original PDF.')
        record = metadata(data, pages, pdf_sha256)
        write_atomic(pdf.with_suffix('.md'), data)
        write_json(pdf.with_suffix('.ocr.json'), record)
    return pdf.with_suffix('.md'), record


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source_record', type=Path, help='The saved source.json for this exact PDF.')
    parser.add_argument('checked_markdown', type=Path, help='The completed Terra OCR transcript.')
    args = parser.parse_args()
    try:
        path, record = bind_transcript(args.source_record, args.checked_markdown)
    except (OSError, ValueError) as error:
        parser.exit(2, str(error) + '\n')
    print(json.dumps(dict(file=str(path), **record), ensure_ascii=False))


if __name__ == '__main__':
    main()
