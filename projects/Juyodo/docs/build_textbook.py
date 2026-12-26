from __future__ import annotations

import re
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "docs" / "textbook_content.md"
OUTPUT = ROOT / "deliverables" / "Ayoub-OS-Developer-Course.docx"

BLUE = "2E74B5"
DARK_BLUE = "1F4D78"
INK = "0B2545"
MUTED = "5E7188"
LIGHT_BLUE = "E8EEF5"
LIGHTER_BLUE = "F4F7FB"
GOLD = "9A6A00"
RED = "9B1C1C"
WHITE = "FFFFFF"
BLACK = "111827"


PRODUCTS = [
    ["Laptop dashboard", "HTML, CSS, browser JavaScript", "Main interface for plans, habits, journal, growth, memory, and AI"],
    ["Local server", "Node.js 24 and SQLite", "Owns validation, business rules, the database, exports, and local API"],
    ["Offline assistant", "Ollama plus controlled retrieval", "Uses current data and approved memories without cloud AI calls"],
    ["Private book library", "PDF.js, Tesseract.js, SQLite", "Indexes chosen books by page for cited explanations, including Arabic scans"],
    ["Discord bridge", "Discord.js slash commands", "Optional low-sensitivity capture and planning from Discord"],
    ["Mobile companion", "Expo and React Native", "Connects over trusted Wi-Fi while data remains on the laptop"],
]

HTTP_ROWS = [
    ["GET", "Read information", "GET /api/tasks"],
    ["POST", "Create information or run an action", "POST /api/tasks"],
    ["PATCH", "Change part of an existing item", "PATCH /api/tasks/7"],
    ["DELETE", "Remove an item or check-in", "DELETE /api/memories/4"],
]

ARCHITECTURE = [
    ["Interface", "dashboard/", "Runs in the laptop browser", "No permanent data"],
    ["Mobile interface", "mobile-app/", "Calls the laptop over trusted Wi-Fi", "URL and access token only"],
    ["Discord interface", "discord-bot/", "Optional slash-command bridge", "No life database; Discord still sees messages"],
    ["HTTP boundary", "server/src/http.js", "Routes requests, authorizes devices, serves files", "No independent storage"],
    ["Business/data layer", "server/src/repository.js", "Validates and changes personal records", "SQLite through prepared statements"],
    ["AI layer", "server/src/ai.js", "Builds approved context and calls Ollama", "Local chat history when enabled"],
    ["Book retrieval", "book-import.js and book-knowledge.js", "Extracts, OCRs, ranks, and cites chosen pages", "Originals and page text under server/data"],
    ["Persistent storage", "server/data/ayoub-os.sqlite", "Stores personal records", "Laptop only"],
]

ROADMAP = [
    ["1", "Setup and variables", "Run Ayoub OS; explain strings, numbers, Booleans, let, and const"],
    ["2", "Decisions and functions", "Write three small programs and test every branch"],
    ["3", "Arrays and objects", "Transform a task list with filter, map, find, and some"],
    ["4", "HTML and CSS", "Change one dashboard section and one design token"],
    ["5", "DOM and forms", "Add a visible field and handle its submission"],
    ["6", "HTTP and JSON", "Inspect requests and call the health API yourself"],
    ["7", "SQLite and repository", "Add a column in a practice branch with a test"],
    ["8", "Local AI and books", "Explain retrieval vs. training; test memory approval and one cited book answer"],
    ["9", "Discord", "Register the private bot and add one safe command"],
    ["10", "React Native", "Run the mobile app and add a simple Goals screen"],
    ["11", "Testing and debugging", "Break three things deliberately and diagnose them"],
    ["12", "Ownership project", "Design and implement one vertical feature across all needed layers"],
]

SYMBOLS = [
    ["()", "Parentheses", "Function calls and conditions", "console.log(name)"],
    ["{}", "Braces", "Code blocks and object literals", "if (ready) { ... }"],
    ["[]", "Brackets", "Arrays and index access", "tasks[0]"],
    ["' or \"", "Straight quotes", "Strings", '"Ayoub"'],
    ["`", "Backtick", "Template strings", "`Hello ${name}`"],
    [";", "Semicolon", "Statement ending", "const age = 21;"],
    ["=", "Assignment", "Put a value in a variable", "age = 22"],
    ["===", "Strict equality", "Compare value and type", "status === \"done\""],
    ["=>", "Arrow", "Arrow function", "task => task.title"],
    ["&&", "Logical AND", "Require both conditions", "owner && token"],
    ["||", "Logical OR", "Accept either condition", "tired || late"],
    ["!", "Logical NOT", "Reverse a Boolean", "!approved"],
    ["/", "Slash", "Division and paths", "minutes / 60"],
    ["\\", "Backslash", "Escapes and Windows paths", "C:\\Users\\PC"],
]

COMMANDS = [
    ["Project root", "npm run seed", "Add labelled example data only when core tables are empty"],
    ["Project root", "npm start", "Start the local dashboard on 127.0.0.1:8787"],
    ["Project root", "npm test", "Run all automated core, bot, and mobile utility tests"],
    ["Project root", "npm run backup", "Create a local timestamped JSON backup"],
    ["Project root", "node --env-file=server/.env server/src/server.js", "Start with explicit local-network or AI settings"],
    ["Discord bot", "npm install", "Install Discord.js"],
    ["Discord bot", "npm run register", "Register slash commands in the configured private server"],
    ["Discord bot", "npm start", "Connect the optional bot"],
    ["Mobile app", "npm install", "Install Expo and React Native dependencies"],
    ["Mobile app", "npm start", "Start Expo and display the QR code"],
    ["Any Git project", "git status", "Show changed, staged, and untracked files"],
    ["Any Git project", "git diff", "Show unstaged code changes"],
]

API_ROWS = [
    ["GET", "/api/health", "Connection test"],
    ["GET", "/api/today", "Tasks, goals, habits, learning total, balance, and latest check-in"],
    ["GET/POST", "/api/tasks", "List or create tasks"],
    ["PATCH/DELETE", "/api/tasks/:id", "Change or delete a task"],
    ["GET/POST", "/api/goals", "List or create goals"],
    ["PATCH", "/api/goals/:id", "Change a goal"],
    ["GET/POST", "/api/habits", "List or create habits"],
    ["POST/DELETE", "/api/habits/:id/check", "Add or remove today's check-in"],
    ["GET/POST", "/api/journal", "List or create journal entries"],
    ["GET/POST", "/api/learning", "List or create learning sessions"],
    ["GET/POST", "/api/finances", "List or create money entries"],
    ["GET/POST", "/api/wellbeing", "List or create wellbeing check-ins"],
    ["GET/POST", "/api/memories", "List or propose AI memories"],
    ["PATCH", "/api/memories/:id/approve", "Approve or hide a memory"],
    ["DELETE", "/api/memories/:id", "Forget a memory"],
    ["GET/POST", "/api/captures", "List or create inbox captures"],
    ["POST", "/api/assistant/chat", "Ask the local assistant"],
    ["GET/DELETE", "/api/assistant/history", "Read or clear local conversation history"],
    ["GET", "/api/books", "List locally stored books and indexing progress"],
    ["POST", "/api/books/upload", "Store an original PDF, TXT, or Markdown file locally"],
    ["GET/POST", "/api/books/:id/pages", "Read or index searchable book pages"],
    ["GET", "/api/books/:id/file", "Open the locally stored original"],
    ["PATCH/DELETE", "/api/books/:id", "Update metadata or delete the book and page text"],
    ["GET", "/api/export", "Download a JSON export"],
]

DATABASE_ROWS = [
    ["tasks", "Actions with status, priority, due date, and completion time"],
    ["goals", "Outcomes with reason, next step, status, and deadline"],
    ["habits", "Habit definitions and weekly targets"],
    ["habit_logs", "One dated completion per habit"],
    ["journal_entries", "Private text, optional mood/energy, and tags"],
    ["learning_sessions", "Topic, minutes, notes, and date"],
    ["finance_entries", "Income or expense records in user-entered currency"],
    ["wellbeing_entries", "Sleep, mood, energy, stress, and note"],
    ["memories", "Draft or approved facts available to the local assistant"],
    ["captures", "Unprocessed ideas and notes; task captures become tasks directly"],
    ["chat_messages", "Local user and assistant conversation history"],
    ["books", "Local book metadata and the private stored filename"],
    ["book_pages", "Searchable text, PDF page number, and extraction source"],
]

GLOSSARY = [
    ("API", "A defined way for programs to request information or actions from another program."),
    ("Argument", "A concrete value supplied when calling a function."),
    ("Array", "An ordered JavaScript collection whose indexes begin at zero."),
    ("Asynchronous", "Work that may finish later, such as a network request, without blocking all other work."),
    ("Authentication", "Proving an identity, often with a token or credential."),
    ("Authorization", "Deciding whether an authenticated or identified caller may perform an action."),
    ("Boolean", "A value that is either true or false."),
    ("Branch", "One possible path through conditional code."),
    ("Client", "A program that sends requests to a server; the dashboard and mobile app are clients."),
    ("Component", "A reusable piece of a React interface."),
    ("Condition", "An expression whose truth controls a decision."),
    ("Configuration", "Settings that change how a program runs without changing its main source logic."),
    ("CRUD", "Create, Read, Update, and Delete: four common data operations."),
    ("Database", "An organized system for storing and retrieving persistent information."),
    ("Dependency", "Software that a project uses but does not implement itself."),
    ("Dependency injection", "Supplying a dependency as input so code can be reused and tested with alternatives."),
    ("DOM", "The browser's object tree representing an HTML document."),
    ("Environment variable", "A named value supplied by the operating environment, often used for settings and secrets."),
    ("Error", "An object representing a failed assumption or operation."),
    ("Event", "A notification that something happened, such as a click or form submission."),
    ("Factory function", "A function that creates and returns an object or configured set of functions."),
    ("Fine-tuning", "Additional model training that adjusts behavior using selected examples; not used by Ayoub OS."),
    ("Foreign key", "A database column that refers to a row in another table."),
    ("Function", "A named or anonymous reusable procedure that can accept inputs and return a result."),
    ("Git", "A version-control system that stores project history."),
    ("HTTP", "The request-response protocol used by web clients and servers."),
    ("Idempotent", "An operation whose repeated execution leaves the same logical result."),
    ("Input validation", "Checking that received data has the required type, shape, range, and meaning."),
    ("JSON", "A text format for structured arrays and objects exchanged between programs."),
    ("Local-first", "A design in which the user's device is the primary home of data and core operation."),
    ("Loop", "Code that repeats for a sequence or while a condition remains true."),
    ("Module", "A source file that exports or imports named values."),
    ("Node.js", "A JavaScript runtime used outside the browser."),
    ("Object", "A JavaScript value containing named properties."),
    ("Ollama", "Software that downloads and serves supported language models locally."),
    ("OCR", "Optical Character Recognition: estimating text characters from a page image."),
    ("Parameter", "A named input in a function definition."),
    ("Prepared statement", "A database query template that keeps SQL instructions separate from supplied values."),
    ("Promise", "A JavaScript object representing asynchronous work that will fulfill or reject."),
    ("Prompt", "Instructions and context supplied to a language model."),
    ("RAG", "Retrieval-Augmented Generation: retrieving external information and placing it in a model prompt."),
    ("Repository", "In this project, the layer that owns data queries and business rules."),
    ("Request", "A client's message asking a server to read information or perform an action."),
    ("Response", "The server's result, including a status, headers, and optional body."),
    ("Route", "A method-and-path combination handled by a server."),
    ("Runtime", "Software that executes source code, such as Node.js or the browser's JavaScript engine."),
    ("Schema", "The structure and constraints of database tables."),
    ("Scope", "The region of code in which a variable is available."),
    ("Server", "A program that waits for and answers requests."),
    ("Side effect", "An observable action beyond returning a value, such as writing data or sending a request."),
    ("SQL", "A language for defining and manipulating relational database data."),
    ("State", "Information an interface or program currently holds and uses to decide what to render or do."),
    ("String", "A sequence of text characters."),
    ("Token", "A secret value used here to authorize a mobile device or Discord bot; the word has other AI meanings too."),
    ("Unit test", "A focused automated check of one function or behavior."),
    ("Variable", "A named reference to a value."),
]

TABLES = {
    "PRODUCTS": (["Part", "Technology", "Purpose"], PRODUCTS, [1650, 2600, 5110]),
    "HTTP": (["Method", "Meaning", "Example"], HTTP_ROWS, [1200, 4050, 4110]),
    "ARCHITECTURE": (["Layer", "Location", "Responsibility", "Persistent data"], ARCHITECTURE, [1450, 2100, 3400, 2410]),
    "ROADMAP": (["Week", "Focus", "Evidence of learning"], ROADMAP, [800, 2600, 5960]),
    "SYMBOLS": (["Symbol", "Name", "Typical job", "Example"], SYMBOLS, [1000, 1800, 2900, 3660]),
    "COMMANDS": (["Run from", "Command", "Purpose"], COMMANDS, [1450, 3550, 4360]),
    "API": (["Method", "Path", "Purpose"], API_ROWS, [1300, 3300, 4760]),
    "DATABASE": (["Table", "What it stores"], DATABASE_ROWS, [2500, 6860]),
}

SOURCE_FILES = [
    ".gitignore",
    "package.json",
    "server/.env.example",
    "server/src/config.js",
    "server/src/validation.js",
    "server/src/database.js",
    "server/src/repository.js",
    "server/src/safety.js",
    "server/src/assistant-tools.js",
    "server/src/knowledge.js",
    "server/src/book-knowledge.js",
    "server/src/ai.js",
    "server/src/http.js",
    "server/src/server.js",
    "server/src/seed.js",
    "server/src/backup.js",
    "server/tests/validation.test.js",
    "server/tests/repository.test.js",
    "server/tests/ai.test.js",
    "server/tests/knowledge.test.js",
    "server/tests/book-knowledge.test.js",
    "server/tests/book-import.test.js",
    "server/tests/http.test.js",
    "dashboard/index.html",
    "dashboard/styles.css",
    "dashboard/app.js",
    "dashboard/book-import.js",
    "discord-bot/package.json",
    "discord-bot/.env.example",
    "discord-bot/src/api-client.js",
    "discord-bot/src/commands.js",
    "discord-bot/src/register.js",
    "discord-bot/src/index.js",
    "discord-bot/tests/commands.test.js",
    "mobile-app/package.json",
    "mobile-app/app.json",
    "mobile-app/src/utils/connection.js",
    "mobile-app/src/api.js",
    "mobile-app/App.js",
    "mobile-app/tests/connection.test.js",
]


def set_run_font(run, name="Calibri", size=None, color=None, bold=None, italic=None):
    run.font.name = name
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), name)
    if size is not None:
        run.font.size = Pt(size)
    if color:
        run.font.color.rgb = RGBColor.from_string(color)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def set_cell_margins(cell, top=80, start=120, bottom=80, end=120):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for margin, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{margin}"))
        if node is None:
            node = OxmlElement(f"w:{margin}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_table_borders(table, color="C8D3E1", size="4"):
    tbl_pr = table._tbl.tblPr
    borders = tbl_pr.find(qn("w:tblBorders"))
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        tbl_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        node = borders.find(qn(f"w:{edge}"))
        if node is None:
            node = OxmlElement(f"w:{edge}")
            borders.append(node)
        node.set(qn("w:val"), "single")
        node.set(qn("w:sz"), size)
        node.set(qn("w:color"), color)


def set_table_geometry(table, widths):
    table.autofit = False
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    tbl_pr = table._tbl.tblPr
    layout = tbl_pr.find(qn("w:tblLayout"))
    if layout is None:
        layout = OxmlElement("w:tblLayout")
        tbl_pr.append(layout)
    layout.set(qn("w:type"), "fixed")
    tbl_w = tbl_pr.find(qn("w:tblW"))
    tbl_w.set(qn("w:w"), str(sum(widths)))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_ind = tbl_pr.find(qn("w:tblInd"))
    if tbl_ind is None:
        tbl_ind = OxmlElement("w:tblInd")
        tbl_pr.append(tbl_ind)
    tbl_ind.set(qn("w:w"), "120")
    tbl_ind.set(qn("w:type"), "dxa")
    grid = table._tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for width in widths:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(width))
        grid.append(col)
    for row in table.rows:
        for index, cell in enumerate(row.cells):
            tc_w = cell._tc.get_or_add_tcPr().find(qn("w:tcW"))
            tc_w.set(qn("w:w"), str(widths[index]))
            tc_w.set(qn("w:type"), "dxa")
            cell.width = Inches(widths[index] / 1440)
            set_cell_margins(cell)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER


def add_table(doc, headers, rows, widths):
    table = doc.add_table(rows=1, cols=len(headers))
    for index, value in enumerate(headers):
        cell = table.rows[0].cells[index]
        cell.text = value
        set_cell_shading(cell, LIGHT_BLUE)
        for run in cell.paragraphs[0].runs:
            set_run_font(run, size=9, color=INK, bold=True)
        cell.paragraphs[0].paragraph_format.space_after = Pt(0)
    header_pr = table.rows[0]._tr.get_or_add_trPr()
    repeat = OxmlElement("w:tblHeader")
    repeat.set(qn("w:val"), "true")
    header_pr.append(repeat)
    for row_index, values in enumerate(rows):
        cells = table.add_row().cells
        for column, value in enumerate(values):
            cells[column].text = str(value)
            if row_index % 2:
                set_cell_shading(cells[column], LIGHTER_BLUE)
            paragraph = cells[column].paragraphs[0]
            paragraph.paragraph_format.space_after = Pt(0)
            paragraph.paragraph_format.line_spacing = 1.08
            for run in paragraph.runs:
                set_run_font(run, size=8.7, color=BLACK)
    set_table_geometry(table, widths)
    set_table_borders(table)
    after = doc.add_paragraph()
    after.paragraph_format.space_after = Pt(4)
    return table


def add_numbering(doc):
    numbering = doc.part.numbering_part.element
    existing_abs = [int(node.get(qn("w:abstractNumId"))) for node in numbering.findall(qn("w:abstractNum"))]
    existing_num = [int(node.get(qn("w:numId"))) for node in numbering.findall(qn("w:num"))]
    next_abs = max(existing_abs or [0]) + 1
    next_num = max(existing_num or [0]) + 1
    ids = {}
    for kind, fmt, text in (("bullet", "bullet", "•"), ("decimal", "decimal", "%1.")):
        abstract = OxmlElement("w:abstractNum")
        abstract.set(qn("w:abstractNumId"), str(next_abs))
        multi = OxmlElement("w:multiLevelType")
        multi.set(qn("w:val"), "singleLevel")
        abstract.append(multi)
        level = OxmlElement("w:lvl")
        level.set(qn("w:ilvl"), "0")
        start = OxmlElement("w:start")
        start.set(qn("w:val"), "1")
        num_fmt = OxmlElement("w:numFmt")
        num_fmt.set(qn("w:val"), fmt)
        lvl_text = OxmlElement("w:lvlText")
        lvl_text.set(qn("w:val"), text)
        suffix = OxmlElement("w:suff")
        suffix.set(qn("w:val"), "tab")
        p_pr = OxmlElement("w:pPr")
        tabs = OxmlElement("w:tabs")
        tab = OxmlElement("w:tab")
        tab.set(qn("w:val"), "num")
        tab.set(qn("w:pos"), "540")
        tabs.append(tab)
        indent = OxmlElement("w:ind")
        indent.set(qn("w:left"), "540")
        indent.set(qn("w:hanging"), "270")
        spacing = OxmlElement("w:spacing")
        spacing.set(qn("w:after"), "80")
        spacing.set(qn("w:line"), "300")
        spacing.set(qn("w:lineRule"), "auto")
        p_pr.extend([tabs, indent, spacing])
        level.extend([start, num_fmt, lvl_text, suffix, p_pr])
        abstract.append(level)
        numbering.append(abstract)
        num = OxmlElement("w:num")
        num.set(qn("w:numId"), str(next_num))
        abstract_id = OxmlElement("w:abstractNumId")
        abstract_id.set(qn("w:val"), str(next_abs))
        num.append(abstract_id)
        numbering.append(num)
        ids[kind] = next_num
        next_abs += 1
        next_num += 1
    return ids


def restart_numbering(doc, template_num_id):
    """Create a fresh list instance that starts at one."""
    numbering = doc.part.numbering_part.element
    template = next(
        node
        for node in numbering.findall(qn("w:num"))
        if int(node.get(qn("w:numId"))) == template_num_id
    )
    abstract_id = template.find(qn("w:abstractNumId")).get(qn("w:val"))
    existing_ids = [int(node.get(qn("w:numId"))) for node in numbering.findall(qn("w:num"))]
    new_id = max(existing_ids or [0]) + 1

    number = OxmlElement("w:num")
    number.set(qn("w:numId"), str(new_id))
    abstract = OxmlElement("w:abstractNumId")
    abstract.set(qn("w:val"), abstract_id)
    number.append(abstract)

    override = OxmlElement("w:lvlOverride")
    override.set(qn("w:ilvl"), "0")
    start = OxmlElement("w:startOverride")
    start.set(qn("w:val"), "1")
    override.append(start)
    number.append(override)
    numbering.append(number)
    return new_id


def apply_list_number(paragraph, num_id):
    p_pr = paragraph._p.get_or_add_pPr()
    num_pr = p_pr.find(qn("w:numPr"))
    if num_pr is None:
        num_pr = OxmlElement("w:numPr")
        p_pr.append(num_pr)
    level = OxmlElement("w:ilvl")
    level.set(qn("w:val"), "0")
    number = OxmlElement("w:numId")
    number.set(qn("w:val"), str(num_id))
    num_pr.extend([level, number])


def add_inline(paragraph, text, size=11, color=BLACK):
    pieces = re.split(r"(`[^`]+`|\*\*[^*]+\*\*)", text)
    for piece in pieces:
        if not piece:
            continue
        if piece.startswith("`") and piece.endswith("`"):
            run = paragraph.add_run(piece[1:-1])
            set_run_font(run, "Consolas", size=9.2, color=DARK_BLUE)
        elif piece.startswith("**") and piece.endswith("**"):
            run = paragraph.add_run(piece[2:-2])
            set_run_font(run, size=size, color=color, bold=True)
        else:
            run = paragraph.add_run(piece)
            set_run_font(run, size=size, color=color)


def add_body(doc, text, italic=False):
    paragraph = doc.add_paragraph(style="Normal")
    add_inline(paragraph, text)
    if italic:
        for run in paragraph.runs:
            run.italic = True
    return paragraph


def add_list_item(doc, text, num_id):
    paragraph = doc.add_paragraph(style="Normal")
    apply_list_number(paragraph, num_id)
    add_inline(paragraph, text)
    return paragraph


def add_callout(doc, text):
    paragraph = doc.add_paragraph()
    paragraph.paragraph_format.space_before = Pt(4)
    paragraph.paragraph_format.space_after = Pt(6)
    paragraph.paragraph_format.left_indent = Inches(0.08)
    paragraph.paragraph_format.right_indent = Inches(0.08)
    p_pr = paragraph._p.get_or_add_pPr()
    shading = OxmlElement("w:shd")
    shading.set(qn("w:fill"), LIGHT_BLUE)
    p_pr.append(shading)
    borders = OxmlElement("w:pBdr")
    left = OxmlElement("w:left")
    left.set(qn("w:val"), "single")
    left.set(qn("w:sz"), "12")
    left.set(qn("w:color"), BLUE)
    left.set(qn("w:space"), "8")
    borders.append(left)
    p_pr.append(borders)
    label, _, body = text.partition(":")
    label_run = paragraph.add_run((label or "NOTE").strip().upper() + ": ")
    set_run_font(label_run, size=9.5, color=DARK_BLUE, bold=True)
    add_inline(paragraph, body.strip() if body else text, size=9.5, color=INK)


def add_code(doc, code, language=""):
    lines = code.rstrip().splitlines() or [""]
    for start in range(0, len(lines), 48):
        chunk = lines[start : start + 48]
        paragraph = doc.add_paragraph()
        paragraph.paragraph_format.space_before = Pt(2 if start else 4)
        paragraph.paragraph_format.space_after = Pt(5)
        paragraph.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
        paragraph.paragraph_format.keep_together = False
        p_pr = paragraph._p.get_or_add_pPr()
        shading = OxmlElement("w:shd")
        shading.set(qn("w:fill"), "F3F6FA")
        p_pr.append(shading)
        borders = OxmlElement("w:pBdr")
        left = OxmlElement("w:left")
        left.set(qn("w:val"), "single")
        left.set(qn("w:sz"), "12")
        left.set(qn("w:color"), BLUE)
        left.set(qn("w:space"), "8")
        borders.append(left)
        p_pr.append(borders)
        run = paragraph.add_run("\n".join(chunk))
        set_run_font(run, "Consolas", size=7.3, color="1F2937")


def add_heading(doc, text, level):
    paragraph = doc.add_paragraph(style=f"Heading {level}")
    run = paragraph.add_run(text)
    return paragraph


def add_page_number(paragraph):
    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = paragraph.add_run("Page ")
    set_run_font(run, size=8.5, color=MUTED)
    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), "PAGE")
    paragraph._p.append(field)


def configure_document(doc):
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1)
    section.right_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)
    section.different_first_page_header_footer = True

    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
    normal.font.size = Pt(11)
    normal.font.color.rgb = RGBColor.from_string(BLACK)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.25

    heading_tokens = {
        1: (16, BLUE, 18, 10),
        2: (13, BLUE, 14, 7),
        3: (12, DARK_BLUE, 10, 5),
    }
    for level, (size, color, before, after) in heading_tokens.items():
        style = doc.styles[f"Heading {level}"]
        style.font.name = "Calibri"
        style._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
        style._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = RGBColor.from_string(color)
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True
        style.paragraph_format.keep_together = True

    header = section.header
    header.is_linked_to_previous = False
    p = header.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_after = Pt(0)
    run = p.add_run("AYOUB OS  |  PERSONAL DEVELOPER COURSE")
    set_run_font(run, size=8.2, color=MUTED, bold=True)

    footer = section.footer
    footer.is_linked_to_previous = False
    add_page_number(footer.paragraphs[0])

    first_header = section.first_page_header
    first_header.paragraphs[0].text = ""
    first_footer = section.first_page_footer
    first_footer.paragraphs[0].text = ""


def add_cover(doc):
    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(118)

    kicker = doc.add_paragraph()
    kicker.alignment = WD_ALIGN_PARAGRAPH.CENTER
    kicker.paragraph_format.space_after = Pt(18)
    run = kicker.add_run("A BUILD-TO-LEARN FIELD GUIDE")
    set_run_font(run, size=10.5, color=GOLD, bold=True)

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title.paragraph_format.space_after = Pt(8)
    run = title.add_run("Ayoub OS")
    set_run_font(run, size=31, color=INK, bold=True)

    subtitle = doc.add_paragraph()
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    subtitle.paragraph_format.space_after = Pt(4)
    run = subtitle.add_run("Learn Programming by Building")
    set_run_font(run, size=16, color=DARK_BLUE)
    second = doc.add_paragraph()
    second.alignment = WD_ALIGN_PARAGRAPH.CENTER
    second.paragraph_format.space_after = Pt(24)
    run = second.add_run("Your Private Life Assistant")
    set_run_font(run, size=16, color=DARK_BLUE)

    strap = doc.add_paragraph()
    strap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    strap.paragraph_format.space_after = Pt(74)
    run = strap.add_run("Website  •  Local AI  •  Arabic Books  •  Discord Bot  •  Mobile App")
    set_run_font(run, size=10.5, color=GOLD)

    edition = doc.add_paragraph()
    edition.alignment = WD_ALIGN_PARAGRAPH.CENTER
    edition.paragraph_format.space_after = Pt(4)
    run = edition.add_run("First complete edition  |  September 2026")
    set_run_font(run, size=11, color=INK, bold=True)
    audience = doc.add_paragraph()
    audience.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = audience.add_run("Written for Ayoub - beginning at zero, ending with ownership")
    set_run_font(run, size=9.5, color=MUTED, italic=True)
    doc.add_page_break()


def add_contents(doc, markdown, list_ids):
    add_heading(doc, "Contents", 1)
    intro = add_body(doc, "Use Word's Navigation pane or the PDF bookmarks to jump through heading levels. This compact contents list excludes individual files in the complete source appendix.")
    intro.paragraph_format.space_after = Pt(10)
    in_source = False
    for line in markdown.splitlines():
        if line.strip() == "# Appendix G - Complete source code":
            in_source = True
        if in_source and line.startswith("## "):
            continue
        if line.startswith("# "):
            text = line[2:].strip()
            paragraph = add_list_item(doc, text, list_ids["bullet"])
            for run in paragraph.runs:
                run.bold = True
                run.font.color.rgb = RGBColor.from_string(INK)
        elif line.startswith("## ") and ("Chapter" in line or line.startswith("## What") or line.startswith("## Fundamentals") or line.startswith("## Dashboard") or line.startswith("## Server") or line.startswith("## AI") or line.startswith("## Discord")):
            paragraph = doc.add_paragraph(style="Normal")
            paragraph.paragraph_format.left_indent = Inches(0.38)
            paragraph.paragraph_format.space_after = Pt(2)
            add_inline(paragraph, line[3:].strip(), size=9.4, color=MUTED)
    doc.add_page_break()


def add_source_appendix(doc):
    for relative in SOURCE_FILES:
        path = ROOT / relative
        if not path.exists():
            continue
        heading = add_heading(doc, relative, 2)
        heading.paragraph_format.page_break_before = True
        add_body(doc, f"Editable file: {relative}")
        language = path.suffix.lstrip(".") or "text"
        add_code(doc, path.read_text(encoding="utf-8"), language)


def add_glossary(doc):
    for term, definition in GLOSSARY:
        paragraph = doc.add_paragraph(style="Normal")
        paragraph.paragraph_format.space_after = Pt(4)
        term_run = paragraph.add_run(f"{term}. ")
        set_run_font(term_run, size=10.5, color=DARK_BLUE, bold=True)
        add_inline(paragraph, definition, size=10.5)


def render_markdown(doc, markdown, list_ids):
    code_mode = False
    code_language = ""
    code_lines = []
    active_decimal_id = None
    for raw_line in markdown.splitlines():
        line = raw_line.rstrip()
        if line.startswith("```"):
            if code_mode:
                add_code(doc, "\n".join(code_lines), code_language)
                code_mode = False
                code_language = ""
                code_lines = []
            else:
                code_mode = True
                code_language = line[3:].strip()
            continue
        if code_mode:
            code_lines.append(raw_line)
            continue
        if not line.strip():
            continue
        is_decimal_item = bool(re.match(r"^\d+\. ", line))
        if not is_decimal_item:
            active_decimal_id = None
        if line == "---PAGE---":
            doc.add_page_break()
        elif line.startswith("# "):
            add_heading(doc, line[2:].strip(), 1)
        elif line.startswith("## "):
            add_heading(doc, line[3:].strip(), 2)
        elif line.startswith("### "):
            add_heading(doc, line[4:].strip(), 3)
        elif line.startswith("> "):
            add_callout(doc, line[2:].strip())
        elif is_decimal_item:
            if active_decimal_id is None:
                active_decimal_id = restart_numbering(doc, list_ids["decimal"])
            add_list_item(doc, re.sub(r"^\d+\. ", "", line), active_decimal_id)
        elif line.startswith("- "):
            add_list_item(doc, line[2:], list_ids["bullet"])
        elif match := re.fullmatch(r"\[\[TABLE:([A-Z]+)\]\]", line):
            headers, rows, widths = TABLES[match.group(1)]
            add_table(doc, headers, rows, widths)
        elif line == "[[GLOSSARY]]":
            add_glossary(doc)
        elif line == "[[SOURCE_APPENDIX]]":
            add_source_appendix(doc)
        else:
            add_body(doc, line)


def audit(doc):
    section = doc.sections[0]
    assert round(section.page_width.inches, 2) == 8.5
    assert round(section.page_height.inches, 2) == 11.0
    assert all(round(value.inches, 2) == 1.0 for value in (section.top_margin, section.right_margin, section.bottom_margin, section.left_margin))
    for table in doc.tables:
        tbl_pr = table._tbl.tblPr
        tbl_w = tbl_pr.find(qn("w:tblW"))
        assert tbl_w is not None and tbl_w.get(qn("w:type")) == "dxa"
        assert int(tbl_w.get(qn("w:w"))) == 9360
        assert tbl_pr.find(qn("w:tblInd")) is not None
    heading_count = sum(1 for paragraph in doc.paragraphs if paragraph.style.name.startswith("Heading"))
    assert heading_count >= 50, f"Expected a rich heading structure, found {heading_count}"


def main():
    markdown = CONTENT.read_text(encoding="utf-8")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    doc = Document()
    doc.core_properties.title = "Ayoub OS - Learn Programming by Building Your Private Life Assistant"
    doc.core_properties.subject = "Beginner-to-builder programming textbook and complete source reference"
    doc.core_properties.author = "OpenAI for Ayoub"
    doc.core_properties.keywords = "JavaScript, Node.js, SQLite, Ollama, PDF.js, Tesseract.js, Arabic OCR, Discord.js, Expo, React Native, local-first"
    configure_document(doc)
    list_ids = add_numbering(doc)
    add_cover(doc)
    add_contents(doc, markdown, list_ids)
    render_markdown(doc, markdown, list_ids)
    audit(doc)
    doc.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    main()
