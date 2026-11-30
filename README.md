# GM5 practicals: answers

A site for the questions of the GM5 practicals. Students answer them on their laptops or phones, and the presenter's page shows the answers as they come in, so that you can go through them together.

- **`index.html`** is the students' page. Every question of every practical is open at all times: students move between the practicals and their questions as they like, and send each answer when they have written it. They can change an answer and send it again. Their answers stay in their browser too, so nothing is lost if the connection drops.
- **`present.html`** is what you show. You choose the practical and the question, and students' pages don't follow it: you go through a batch of questions once students have tried them. For each question it shows the answers sent so far, with the same answers counted together, our answer and the note for demonstrators when you ask for them, and how many have answered each question.

The questions, our answers and the students' answers are kept in a **Google Sheet that you own**, not in this repository, because this repository is public and the practicals' questions and answers are not for a public website. A small **Google Apps Script web app** in the sheet passes the questions to the pages and keeps the answers. Students' pages get the questions only; our answers and the notes go only to the presenter's page, which needs the presenter key. There is no server to run and nothing to pay for.

```
students ──┐                        ┌── Google Apps Script web app (apps-script/Code.gs)
           ├── GitHub Pages ───────►│
you ───────┘   (these pages)        └── the Google Sheet: the Questions tab, and a tab of answers for each practical
```

Until the web app is set up, the pages run in **demo mode**, with a few made-up questions and answers that stay in your browser. That is enough to try them.

This site is based on [comparativechrono/vote](https://github.com/comparativechrono/vote), the GM2 recap.

## Set it up once (about 15 minutes)

You need `GM5_vote_questions.xlsx`, the questions of Practicals 1 to 5 and 7 with our answers and the demonstrators' notes, made from the practicals' list of questions. It isn't in this repository.

### 1. The Google Sheet and its script

1. Signed in to the Google account that will keep the answers, go to [sheets.new](https://sheets.new) and name the new sheet, for example *GM5 practicals answers*.
2. Choose **File ▸ Import ▸ Upload**, and pick `GM5_vote_questions.xlsx`. Choose **Replace spreadsheet**, then **Import data**. The sheet now has a **Questions** tab and a **Read me** tab.
3. Choose **Extensions ▸ Apps Script**. Delete the code in the editor, paste in the whole of [`apps-script/Code.gs`](apps-script/Code.gs), and press **Save** (the disk icon).
4. Go back to the sheet and reload the page. A **GM5 answers** menu appears after a few seconds.
5. Choose **GM5 answers ▸ Set up, or change the presenter key…**. Google asks you to authorise the script the first time: choose your account; if you see *Google hasn’t verified this app*, choose **Advanced**, then **Go to … (unsafe)**, since the app is yours. Google then asks to let the script see, edit, create and delete your spreadsheets. It asks for that because a web app can't be limited to one spreadsheet, so the script opens this one by its ID. It opens no other file.
6. Type a passphrase of at least 6 characters. This **presenter key** lets the presenter's page see the answers, our answers and the notes. Students never see it. Set up then adds a tab for the answers to each practical.

### 2. Make the script a web app

1. In the Apps Script editor, choose **Deploy ▸ New deployment**. Click the gear icon next to *Select type* and choose **Web app**.
2. Set **Execute as: Me** and **Who has access: Anyone**. *Anyone* (not *Anyone with a Google account*) lets students answer without signing in. Some institutional Google accounts don’t offer *Anyone*; a personal Google account does.
3. Click **Deploy**, authorise again if asked, and copy the **Web app URL**. It looks like `https://script.google.com/macros/s/AKfy…/exec`.

### 3. Point the pages at it, and publish them

1. In this repository, edit [`js/config.js`](js/config.js) and paste the URL between the quotes of `backendUrl: ''`. Commit the change to `main`.
2. In the repository’s **Settings ▸ Pages**, under *Build and deployment*, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and **Save**.

After a minute or two the pages are at:

- presenter: **https://comparativechrono.github.io/GM5-vote/present.html**
- students: **https://comparativechrono.github.io/GM5-vote/** (the QR code points here)

### 4. Check it

Open the presenter page, press **S** for Settings, type the presenter key, then **Save** and **Test the connection**. It should say that the sheet has 80 questions in 6 practicals. Open the students' page on your phone, answer a question, and look for it on the presenter's page. Your test answer is the last row of that practical's tab in the sheet: delete the row if you like.

## In the practicals

Open the presenter page on the computer that drives the projector and press **F** for full screen. Press **J** to show the QR code: it opens the practical on screen, and every other practical is a tap away. The address under the code works too.

Students answer at their own pace. The column on the left shows how many have answered each question of the practical, and **M** shows every practical at once. When most have tried a batch of questions, go through them: the answers of the question on screen appear in the middle and update every few seconds. Short answers are listed with how many sent each one; longer ones are shown as notes. Click an answer to show it large. **A** shows our answer, and **N** the note for demonstrators. Both are on screen for the room to see, so leave **N** off when that matters.

| Key | What it does |
|---|---|
| → ↓ Space Page Down | The next question of this practical |
| ← ↑ Page Up | The previous question |
| [ ] | The previous or next practical |
| 4.6, then Enter | Go to question 4.6 (4, then Enter: Practical 4) |
| M | All questions, with how many have answered each |
| A | Our answer |
| N | The note for demonstrators |
| H | Show the answers you have hidden |
| J | The QR code, large |
| S | Settings |
| ? | All the keys |

A link can open a question: **present.html#Q3.6** opens question 3.6, and **present.html#P3** Practical 3. The question badges on the practicals' slides are links of this kind, so clicking one in the slide show brings up that question's answers. The address follows you as you move, so reloading the page keeps your place.

A presentation clicker works: it sends Page Down and Page Up. The × beside an answer hides it from the screen (for good, until you show it again with **H**). Answers that say the same thing are counted together: case, spaces, a full stop at the end and the commas in a number don't count, so *12,345* and *12345.* are one answer.

## The answers in the sheet

Each practical has a tab, *Answers P1*, *Answers P2* and so on, with one row for each answer sent: the time, the question, a random number for the browser that sent it, and the answer. No names are kept. When a student sends an answer again, the presenter's page shows the latest one; the earlier rows stay in the sheet. You can read, sort and copy the tabs at any time; deleting a row takes that answer off the presenter's page. **GM5 answers ▸ How many answers?** counts them.

## Change the questions

Edit the Questions tab, then choose **GM5 answers ▸ Reload the questions**. Pages show the new questions the next time they load. Keep each Question ID once students have answered it, because answers are kept under it. A row needs at least a Practical, a Question ID (letters, digits, dots, - and _) and a Question; the other columns are optional. A new practical gets its own tab of answers when you reload.

To make the file for the sheet again from the practicals' list of questions:

```bash
python3 dev/make-sheet.py GM5_practical_questions.csv GM5_vote_questions.xlsx
```

If you change `apps-script/Code.gs`, paste it into the Apps Script editor again and choose **Deploy ▸ Manage deployments**, the pencil icon, **Version: New version**, **Deploy**. The web app keeps its URL. (The web app runs the last deployed version, not the code in the editor.)

## Next year

Make a copy of the sheet (**File ▸ Make a copy** copies the script too), delete the copy's answer tabs, choose **GM5 answers ▸ Set up**, deploy the copy as a new web app, and put its address in `js/config.js`. Students' pages keep the answers of each sheet apart.

## Rehearse

- **Demo mode**: with `backendUrl` empty, or with `?demo` at the end of the address, the pages use the made-up questions of [`dev/demo-questions.csv`](dev/demo-questions.csv), and answers stay in your browser. Open the presenter page, then the students' page in a few more tabs of the same browser; each tab is a student. In Settings, **Add 20 simulated students** sends answers to the practical on screen.
- **A local server**: `node dev/server.mjs --questions GM5_practical_questions.csv` (Node 22 or later) serves the pages and answers as the web app does, by running `Code.gs` on a spreadsheet in memory, with the real questions. It prints the addresses to open.
- **Load**: `node dev/load-test.mjs --url <web app URL> --key <presenter key>` simulates 60 students working through a practical for three minutes. Against the real web app, run it well before a practical, then choose **GM5 answers ▸ Delete the load test’s answers**.

## How it was tested

`Code.gs` was run in Node, in the local server, on the 80 questions of the practicals (Practicals 1 to 5 and 7). The students' copy of the questions has no expected answers or notes in it, and the presenter's actions refuse a wrong key. Answers are kept as text in the sheet, so an answer such as *12345* stays text and one that starts with = is never run as a formula. A question that isn't in the sheet is refused, and so is a second answer from the same browser within a second.

The pages were tested in Chromium (Playwright), against the local server with the real questions, and in demo mode:

- The students' page at the width of a phone and of a laptop. The answers were sent with the button and with Enter (short answers and commands) or Ctrl and Enter (longer answers). The command and code boxes use the monospace font. With the connection off, the page says at once that an answer is waiting, keeps it through a reload, and sends it when the connection is back. With no web app, it says that the questions can't be loaded.
- The presenter's page with a wrong key and the right one. The test went to a question by typing its number, used [ and ] between practicals, hid an answer and showed it again with H, opened an answer large, and showed our answer, the note, all questions and the QR code. Twenty simulated students answered a practical from the settings.
- Demo mode, with the presenter's page and two students' tabs in one browser.
- Load: the local server, with each answer delayed by 0.3 to 1.5 s as Google's can be, took 60 students working through Practical 2 for three minutes. They sent 341 answers with no errors, and at most 9 requests ran at once, against Google's limit of 30.

The pages have not yet run against a real Apps Script deployment: step 4 of the setup is the first check.

## Limits worth knowing

- Google allows 30 requests at the same time for one account; in the load test, 60 students working at once made at most 9.
- One answer is at most 3,000 characters, and one browser can send one answer a second (the page waits and sends the next by itself).
- The web app's address is public (it is in `js/config.js`), so anyone who finds it could read the questions or send answers. The answers, our answers and the notes need the presenter key, and you can hide an answer on screen or delete it in the sheet.
- Students' pages keep their answers in the browser they used. A student who changes browser sees empty boxes, though their answers are still in the sheet.

## Files

| Path | What it is |
|---|---|
| `present.html`, `index.html` | The presenter’s page and the students’ page |
| `js/present.js`, `js/student.js`, `js/questions.js` | The two pages, and what they share about questions and answers |
| `js/api.js`, `js/gas-shim.js`, `js/config.js` | Talking to the web app, demo mode, settings |
| `apps-script/Code.gs` | The web app, to paste into Apps Script |
| `dev/demo-questions.csv` | The made-up questions of demo mode |
| `dev/make-sheet.py` | Makes the file for the Google Sheet from the practicals' list of questions |
| `dev/server.mjs`, `dev/load-test.mjs` | The local server and the load test |
| `css/`, `fonts/`, `dev/subset-fonts.py` | Styles, fonts, and the script that makes the fonts |

The fonts and the QR code library are open source: see [THIRD_PARTY.md](THIRD_PARTY.md).
