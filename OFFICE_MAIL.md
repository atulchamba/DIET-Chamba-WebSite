# Emails from the office address

The website runs from its owner's Google account. With this set up, its emails go
from the **office Gmail address** instead, and issued letters get an
**Email this letter** button. Until it is set up, emails go as before.

A small script, `apps-script-mailer/Mailer.gs`, lives in the office account. It can
only send email; it cannot read the mailbox or files. It obeys only this website:
every request is signed with a secret key. **Never put the key or the helper's link
in this repository (it is public).**

## Set it up (once)

Use a private/incognito window for steps 1 to 6, signed in **only** to the office
Gmail account, so that Google does not mix up the accounts.

1. Open <https://script.google.com/home> and press **New project**. Name it
   "DIET mail helper".
2. Delete what is in the editor. Paste everything from
   [`apps-script-mailer/Mailer.gs`](apps-script-mailer/Mailer.gs) and press **Save**.
3. Choose **setup** next to the Run button and press **Run**. Google asks for
   permission to send email and to see the account's email address. If it says
   "Google hasn't verified this app", press **Advanced**, then
   **Go to DIET mail helper**, then **Allow**. (It is your own script.)
4. The log below the code shows the sending address and the **key**. Check that the
   address is the office address. Copy the key.
5. Press **Deploy**, **New deployment**, the gear, **Web app**. Set
   *Execute as*: **Me**, and *Who has access*: **Anyone**. Press **Deploy**.
   ("Anyone" is needed for the website to reach it; requests without the key are refused.)
6. Copy the **Web app** link (it ends with `/exec`).
7. In your normal window, sign in to the website as its owner. Open
   **Menu, Owner tools, Office email address**, paste the link and the key, and press
   **Connect**.
8. Press **Send me a test email** and check who it came from.

To stop using it: **Disconnect** in the same place. If someone saw the key: run
**makeNewKey** in the helper, then Disconnect and Connect with the new key.

## Try it with real Gmail before the website uses it

This does not touch the website. Do steps 1 to 4 above, then in the helper:

1. At the top, type your own address between the quotes of `TEST_PERSON`. Press **Save**.
2. Choose **testEmail**, press **Run**. Check the email, its sender and the PDF.
3. To see how a Google Group is counted, type a small test group (3 or more members)
   in `TEST_GROUP`, save, and run **testGroup**. The log shows the result.

The same helper is used later: continue with step 5 when the website part is live.

## Email this letter

1. Record the issue of the letter as now. The button appears once the **final signed
   letter** is uploaded; that file is sent as a PDF.
2. The window lists the offices in "To" and "Copy to". "All BPOs" becomes one line
   per block. Type any missing address once; it is kept in the sheet "Office Emails".
   A BPO or BEEO with a group and block in the Staff sheet is filled in from there.
   When all BPOs (or all BEEOs) are chosen, the first line, "All BPOs", takes one Google
   Group address. Once it is saved, such letters go to the group; letters to only some
   blocks still go to those offices' own addresses. The office address must be allowed to
   post in the group.
3. Check the list and press **Send**. The despatch register and the letter's history
   keep the time and the addresses.

## Limits (Google, free account)

- 100 recipients a day and 50 in one email, counted per person. The website's own
  notices use the same 100. When the office address has none left, notices go from the
  owner's account, but letters are not sent.
- Answers and "address not found" messages arrive in the office mailbox.

## Letters to very many schools

Use Google Groups (for example one per block) and type the group addresses in the
window as an office, such as "Heads of all schools", separated by commas. Send a test
to one group first and see how much the "recipients left today" number drops.
Never put schools' email addresses in this repository.
