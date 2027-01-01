# The automatic check of the buttons

Before a change goes live, a test copy of the website signs in as each kind of user, presses the
buttons and does the main jobs. The office, the people and the letters are made up. Google (Sheets,
Drive, mail, sign-in) is played by `google.js`, so nothing real is read or changed and no email is sent.

| File | What it checks |
| --- | --- |
| `access.js` | Each kind of user can open exactly the documents in their own lists. |
| `jobs.js` | The main jobs: upload, new letter, report, review, issue, assign, reply, share, view, edit ... |
| `buttons.js` | Every button does something: no error, no refusal, no page that moves sideways. |

It runs on every pull request (`.github/workflows/check-buttons.yml`). "Put live" goes ahead only when
the pull request passed with exactly these files, or else runs the check first. The log of the failed part names the button or the job.

On a computer with Node:

    cd tests
    npm install && npx playwright install chromium
    node access.js
    node jobs.js            # or: node jobs.js share
    node buttons.js coord   # owner publisher uploader dpo principal head coord deo diary despatch teacher staff letteronly

**A new feature needs its job here**: add a `job(...)` to `jobs.js`. A Google function that `google.js`
does not know yet must be added there.

`NEW_SHEETS=1 node jobs.js` (or `buttons.js`, `access.js`) does the same after the made-up data was moved into the new sheets
(`apps-script/MoveSheets.gs`). The jobs "New pages ..." always do that.

It cannot check a real phone, Google's own screens, or how fast Google is.
