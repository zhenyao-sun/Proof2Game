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


def pages_in_pdf(pages, selected):
    if (type(pages) is not int or pages < 1 or not isinstance(selected, list)
            or any(type(page) is not int or not 1 <= page <= pages for page in selected)
            or len(set(selected)) != len(selected)):
        raise ValueError('Physical page numbers must be unique integers within this PDF.')
    return sorted(selected)


def export_pages(pages, cited, plan=None):
    plan = {} if plan is None else plan
    if not isinstance(plan, dict) or plan.keys() - {'context_pages', 'link_only_pages'}:
        raise ValueError('A reference page plan can specify context_pages and link_only_pages.')
    context = pages_in_pdf(pages, plan.get('context_pages', []))
    link_only = pages_in_pdf(pages, plan.get('link_only_pages', []))
    relevant = set(pages_in_pdf(pages, cited)) | set(context)
    if not set(link_only) <= relevant:
        raise ValueError('Link-only pages must be cited pages or selected context pages.')
    return context, link_only, sorted(relevant - set(link_only))


def check_markdown(data, pages, physical_pages=None):
    text = data.decode('utf-8')
    if DRAFT.search(text):
        raise ValueError('Finish the draft pages before binding the transcription.')
    boundaries = list(PAGE.finditer(text))
    if type(pages) is not int or pages < 1:
        raise ValueError('The transcription needs a verified PDF page count.')
    expected = list(range(1, pages + 1)) if physical_pages is None else pages_in_pdf(pages, physical_pages)
    if not expected or [int(m[1]) for m in boundaries] != expected:
        raise ValueError('Markdown must have exactly one marker for each checked physical PDF page, in order.')
    if physical_pages is not None and text[:boundaries[0].start()].strip():
        raise ValueError('Put transcribed material inside its physical page boundaries.')
    content = {}
    for match, end in zip(boundaries, [m.start() for m in boundaries[1:]] + [len(text)]):
        page_text = text[match.end():end].strip()
        if not page_text:
            raise ValueError(f'Missing content for physical page {match[1]}; mark truly blank pages explicitly.')
        content[int(match[1])] = page_text
    return content


def metadata(data, pages, pdf_sha256, physical_pages=None):
    result = dict(schema=1, method=METHOD, model=MODEL, reasoning_effort=EFFORT, pages=pages,
                  pdf_sha256=pdf_sha256, sha256=sha(data))
    if physical_pages is not None:
        result.update(schema=2, physical_pages=physical_pages)
    return result


def checked_transcript(pdf, pages, pdf_sha256, *, excerpts=False):
    markdown = pdf.with_suffix('.excerpts.md' if excerpts else '.md')
    receipt = pdf.with_suffix('.excerpts.ocr.json' if excerpts else '.ocr.json')
    if not markdown.is_file() or not receipt.is_file():
        raise ValueError(f'Missing Terra reference transcription or its binding at {markdown}.')
    data = markdown.read_bytes()
    record = read_json(receipt)
    physical_pages = record.get('physical_pages') if excerpts and isinstance(record, dict) else None
    if (excerpts and not physical_pages) or record != metadata(data, pages, pdf_sha256, physical_pages):
        raise ValueError(f'Reference transcription binding differs from the current PDF or Markdown at {markdown}.')
    return record, data, check_markdown(data, pages, physical_pages)


def page_markdown(content, physical_pages):
    return ''.join(f'<!-- page: {page} -->\n\n{content[page]}\n\n' for page in physical_pages).encode()


def read_transcript(pdf, pages, pdf_sha256, physical_pages=None):
    if physical_pages is None:
        record, data, _ = checked_transcript(pdf, pages, pdf_sha256)
        return record, data
    selected = pages_in_pdf(pages, physical_pages)
    if not selected:
        raise ValueError('A text bundle needs at least one selected physical page.')
    content = {}
    if pdf.with_suffix('.excerpts.md').exists() or pdf.with_suffix('.excerpts.ocr.json').exists():
        _, _, content = checked_transcript(pdf, pages, pdf_sha256, excerpts=True)
    if set(selected) - content.keys() and pdf.with_suffix('.md').exists():
        _, _, full = checked_transcript(pdf, pages, pdf_sha256)
        content = full | content
    if missing := set(selected) - content.keys():
        raise ValueError('Missing checked reference transcription for physical pages: '
                         + ', '.join(map(str, sorted(missing))))
    data = page_markdown(content, selected)
    return metadata(data, pages, pdf_sha256, selected), data


def bind_transcript(source_record, markdown, physical_pages=None):
    """Install a visually checked transcript and record the bytes it was checked against."""
    row = read_json(source_record)
    pdf = source_record.parent / (row.get('pdf_path') or row.get('pdf') or 'original.pdf')
    pages = row.get('pages', row.get('page_count'))
    data = markdown.read_bytes()
    content = check_markdown(data, pages, physical_pages)
    with pdf.open('rb') as original:
        fcntl.flock(original, fcntl.LOCK_EX)
        pdf_bytes = original.read()
        pdf_sha256 = sha(pdf_bytes)
        if not pdf_bytes.startswith(b'%PDF-') or pdf_sha256 != row.get('sha256'):
            raise ValueError('The source record must match the exact original PDF.')
        if physical_pages is None:
            output, receipt = pdf.with_suffix('.md'), pdf.with_suffix('.ocr.json')
            record = metadata(data, pages, pdf_sha256)
        else:
            output, receipt = pdf.with_suffix('.excerpts.md'), pdf.with_suffix('.excerpts.ocr.json')
            if output.exists() or receipt.exists():
                _, _, previous = checked_transcript(pdf, pages, pdf_sha256, excerpts=True)
                content = previous | content
            selected = sorted(content)
            data = page_markdown(content, selected)
            record = metadata(data, pages, pdf_sha256, selected)
        write_atomic(output, data)
        write_json(receipt, record)
    return output, record


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source_record', type=Path, help='The saved source.json for this exact PDF.')
    parser.add_argument('checked_markdown', type=Path, help='The completed Terra OCR transcript.')
    parser.add_argument('--pages', nargs='+', type=int, metavar='N',
                        help='Physical pages in this checked excerpt, in PDF order.')
    args = parser.parse_args()
    try:
        path, record = bind_transcript(args.source_record, args.checked_markdown, args.pages)
    except (OSError, ValueError) as error:
        parser.exit(2, str(error) + '\n')
    print(json.dumps(dict(file=str(path), **record), ensure_ascii=False))


if __name__ == '__main__':
    main()
