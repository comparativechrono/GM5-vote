#!/usr/bin/env python3
"""Makes the file to import into the Google Sheet: a Questions tab and a Read me tab.

    python3 dev/make-sheet.py GM5_practical_questions.csv GM5_vote_questions.xlsx

The CSV is the practicals' list of questions (answer_site/GM5_practical_questions.csv in the
practicals' package), with the headings Practical, Title, Day, Book section, Question ID,
Required or optional, Question (as in the book), Suggested answer box, Expected answer
(demonstrator copy) and Demonstrator tip. Every cell is written as text, so that Google Sheets
keeps it as it is. The file holds the expected answers: keep it out of this public repository.
"""

import csv
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

WIDTHS = {'Practical': 12, 'Title': 28, 'Day': 22, 'Book section': 34, 'Question ID': 11, 'Required or optional': 11,
          'Question (as in the book)': 60, 'Suggested answer box': 16, 'Expected answer (demonstrator copy)': 70,
          'Demonstrator tip': 50}

README = [
    'GM5 practicals: questions and answers',
    '',
    'This sheet holds the questions of the GM5 practicals for the answers site (github.com/comparativechrono/GM5-vote).',
    'The Questions tab: one row per question. Students see the Question, its Practical, Title, Book section and whether it is optional.',
    'Only the presenter’s page, with the presenter key, sees the Expected answer and the Demonstrator tip.',
    'Edit the questions when you like, then choose GM5 answers > Reload the questions.',
    'Keep each Question ID once people have answered it: answers are kept under it.',
    '',
    'Set up (the README of GM5-vote has the details):',
    '1. Extensions > Apps Script: paste in apps-script/Code.gs from GM5-vote, and save.',
    '2. Reload this sheet, then GM5 answers > Set up: choose the presenter key.',
    '3. In Apps Script, Deploy > New deployment > Web app: execute as Me, access Anyone. Copy the web app address.',
    '4. Put the address in js/config.js of GM5-vote (backendUrl).',
    '',
    'Set up adds a tab for each practical’s answers (Answers P1, Answers P2 …): one row per answer sent, with the time,',
    'the question, a random number for the phone or laptop, and the answer. When a student sends an answer again, the latest one counts.',
]


def main(src, dst):
    with open(src, newline='', encoding='utf-8-sig') as f:
        rows = list(csv.reader(f))
    head, body = rows[0], [r for r in rows[1:] if any(c.strip() for c in r)]
    wb = Workbook()
    ws = wb.active
    ws.title = 'Questions'
    bold = Font(name='Arial', bold=True)
    plain = Font(name='Arial')
    ws.append(head)
    for r in body:
        ws.append(r)
    for row in ws.iter_rows():
        for c in row:
            c.font = bold if c.row == 1 else plain
            c.number_format = '@'
            c.alignment = Alignment(wrap_text=True, vertical='top')
            if c.row == 1:
                c.fill = PatternFill('solid', fgColor='E2F1F6')
    for i, name in enumerate(head):
        ws.column_dimensions[ws.cell(1, i + 1).column_letter].width = WIDTHS.get(name, 16)
    ws.freeze_panes = 'A2'
    rd = wb.create_sheet('Read me')
    for line in README:
        rd.append([line])
    rd.column_dimensions['A'].width = 140
    for row in rd.iter_rows():
        for c in row:
            c.font = Font(name='Arial', bold=c.row == 1, size=13 if c.row == 1 else 10)
    wb.save(dst)
    print(f'{dst}: {len(body)} questions')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
