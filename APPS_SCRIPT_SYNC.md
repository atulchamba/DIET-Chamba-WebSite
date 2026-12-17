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
   The staff login one (the ID in `LOGIN_URL` in Code.gs) is put live to run as
   the signed-in user; the others run as the owner, as `appsscript.json` says.

5. **Optional:** add another variable `AUTO_DEPLOY` with value `true` if every
   merge should go live without the manual step.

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
