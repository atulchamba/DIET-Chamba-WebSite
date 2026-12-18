/**
 * DIET Chamba - Staff Sign-in
 *
 * A separate, tiny Apps Script project. It runs as the person signing in and asks Google
 * for one thing only: their email address (scopes "openid" and "userinfo.email" in
 * appsscript.json). It then hands the website a Google-signed ID token, which the main
 * website script checks with Google before it opens the staff area (see StaffSignIn.gs
 * in apps-script/).
 *
 * Do not add other Google services here: each one would add a permission that every
 * staff member is asked for.
 */

// The main website's staff link. The token is only ever sent here.
const STAFF_AREA_URL = 'https://script.google.com/macros/s/AKfycbwB2rDUAMR5ONnpwNdgiE5Jr6ok-08Ypo_eV1PlsrAzHpPRcyENtN0wGoZQpcHjLbJk/exec';

function doGet() {
  const token = ScriptApp.getIdentityToken();
  const t = HtmlService.createTemplateFromFile('SignIn');
  t.token = token || '';
  t.email = token ? emailFromToken_(token) : '';
  t.staffUrl = STAFF_AREA_URL;
  let self = '';
  try { self = ScriptApp.getService().getUrl() || ''; } catch (e) { self = ''; }
  t.selfUrl = /\/exec$/.test(self) ? self : '';
  t.switchUrl = t.selfUrl
    ? 'https://accounts.google.com/AccountChooser?continue=' + encodeURIComponent(t.selfUrl)
    : 'https://accounts.google.com/AccountChooser';
  return t.evaluate()
    .setTitle('DIET Chamba | Staff sign-in')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Reads the email from the token, only to show it on the button. The website checks the token itself. */
function emailFromToken_(token) {
  try {
    let part = String(token).split('.')[1] || '';
    while (part.length % 4) part += '=';
    const payload = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(part)).getDataAsString());
    return String(payload.email || '');
  } catch (e) {
    return '';
  }
}
