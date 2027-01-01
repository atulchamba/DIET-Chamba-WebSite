# Apps Script sync

The Apps Script backend (Code.gs, Admin.html, Members.html and the rest) now
lives in the `apps-script/` folder of this repository. When a change to that
folder is merged into `main`, GitHub copies it to the Apps Script project
automatically. No more copy and paste.

**One rule from now on:** make changes here, not in the Apps Script editor.
Each sync replaces the whole Apps Script project with the files in
`apps-script/`, so an edit made only in the editor is lost at the next sync.

## How a change flows

1. A change is made in `apps-script/` on a branch and opened as a pull request.
2. You review and merge it on GitHub.
3. The **Sync Apps Script** action copies the code to Apps Script
   (Actions tab, about 1 minute).
4. The code goes live on the web app links in one of two ways:
   - **By hand (default):** Actions tab → Sync Apps Script → Run workflow →
     tick "Also put the new code live" → Run.
   - **Automatically:** set the variable `AUTO_DEPLOY` to `true` (step 5 below),
     and every merge goes live at once.

Putting code live keeps the same `/exec` web addresses. It does the same as
Manage deployments → Edit → New version in the Apps Script editor.

## One-time setup

1. **Turn on the Apps Script API** for your Google account:
   open <https://script.google.com/home/usersettings> and switch
   "Google Apps Script API" on.

2. **Log in once with clasp on your computer.** Install Node.js from
   <https://nodejs.org> if you don't have it, then in a terminal run:

   ```
   npx @google/clasp@3.4.1 login
   ```

   A browser window asks you to allow clasp. Afterwards a file called
   `.clasprc.json` is in your home folder
   (Windows: `C:\Users\<you>\.clasprc.json`, Mac/Linux: `~/.clasprc.json`).

3. **Save that login as a GitHub secret.** In this repository go to
   Settings → Secrets and variables → Actions → New repository secret.
   Name: `CLASPRC_JSON`. Value: the whole content of `.clasprc.json`.
   Treat this file like a password: never commit it or send it to anyone.

4. **Save the deployment IDs.** In the Apps Script editor open
   Deploy → Manage deployments. Copy the Deployment ID of the public web app
   and of the staff login web app (they start with `AKfy`). In GitHub go to
   Settings → Secrets and variables → Actions → Variables → New repository
   variable. Name: `DEPLOYMENT_IDS`. Value: both IDs (or both /exec links), separated by a comma or a new line.
   Both run as the owner, for anyone, as `appsscript.json` says.

5. **Staff sign-in project** (see "Staff sign-in" below): variable
   `SIGNIN_SCRIPT_ID`.

6. **Optional:** add another variable `AUTO_DEPLOY` with value `true` if every
   merge should go live without the manual step.

## Staff sign-in

Staff and members do not run the website's script with their own Google
account any more, so Google no longer asks them for Drive, Sheets, email and
the other permissions the website uses. Instead a tiny second Apps Script
project, in `apps-script-signin/`, runs as the person and asks only for their
email address. It hands the website a Google-signed token; the website checks
it with Google and opens the staff area for 6 hours (`apps-script/StaffSignIn.gs`).

Setting it up (once):

1. Signed in as the website owner, open <https://script.google.com/home> →
   New project. Rename it "DIET Chamba Staff Sign-in".
2. Project Settings (gear icon) → copy the Script ID.
3. In GitHub: Settings → Secrets and variables → Actions → Variables →
   New repository variable. Name: `SIGNIN_SCRIPT_ID`. Value: that Script ID.
4. Actions → Sync Apps Script → Run workflow → tick "Also put the new code
   live" → Run. The run's summary shows the **staff sign-in link**.
5. Open that link once with the owner account, allow it, and press
   "Continue to the staff area". This tells the website which sign-in page to
   trust. Until then staff see "Staff sign-in is being set up".

Owner tools → "Reset the staff sign-in" undoes step 5 (for example after
making a new sign-in project); then repeat step 5.

## Google Forms

Letters written with AI can carry a Google Form that the website makes (`LetterForm.gs`). Google must
be asked for this permission once, by the owner, **after the code is copied and before it is put live**
(the website runs as the owner, and could stop until the permission is given):

1. Open the Apps Script editor with the owner account and open `LetterForm.gs`.
2. Choose `allowGoogleForms` in the list next to Run, press Run, and allow what Google asks.
3. The log must say "All is well". Then put live.

## Staff pages on the website

The Administration page and the Staff area also run on the website itself, as `admin.html`
and `staff-area.html`, so they open full screen in the installed app (no Chrome address bar).
They are made from `apps-script/Admin.html` and `Members.html` (with `Theme.html` and
`LettersUi.html` and `UploadUi.html`), so those stay the only files to edit. After changing any of them, run:

    node tools/build-staff-pages.js

and commit the two pages it writes. The "Staff pages up to date" check fails a pull request
that forgot this. On the website, `staff-api.js` sends the pages' server calls to the Apps
Script as JSON (`websiteApi_` in `StaffSignIn.gs`); the server must be put live for it to work.
Until then, `staff.html` opens the older pages on script.google.com.

## Emails from the office address

`apps-script-mailer/` is a separate small project in the office Gmail account. It is
pasted there by hand (not synced). Steps: [`OFFICE_MAIL.md`](OFFICE_MAIL.md).

## If something goes wrong

- A red cross on the Actions tab means the sync failed; open it to see why.
  "User has not enabled the Apps Script API" means step 1 is missing.
  "invalid_grant" means the login in step 2 expired: redo steps 2 and 3.
- To undo a change: revert the pull request on GitHub, then put live again.
  Apps Script also keeps every deployed version, so Manage deployments can
  point a deployment back at an older version.

## Notes

- `.clasp.json` holds the script ID and tells clasp to use `apps-script/`.
- Script Properties (GEMINI_API_KEY, DATABASE_ID and others) stay in Apps
  Script and are not in this repository. Keep it that way: the repository is
  public.
