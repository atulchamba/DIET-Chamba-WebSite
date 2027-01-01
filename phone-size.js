'use strict';
// Chrome on a phone can be set to open every website as on a computer ("Desktop site"). The page is
// then laid out about 980 wide and shrunk to fit, which makes the login page tiny. Chrome ignores
// the viewport tag in that case, so this tells styles.css how many times larger to draw the login
// box (--big, used by .signin-back and .signin-box). On any other screen it does nothing.
(function() {
  function times() {
    const wide = window.innerWidth;
    if (!navigator.maxTouchPoints || !wide) return 1;
    const across = window.innerHeight > wide ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
    // The screen still gives its true size: a phone is under 600 on its short side.
    if (Math.min(screen.width, screen.height) < 600) return wide / across;
    // It gives the computer size too: only a phone is this wide and yet this tall.
    return wide >= 800 && window.innerHeight / wide > 1.7 ? wide / 400 : 1;
  }
  function fit() {
    const n = times();
    if (n > 1.2) document.documentElement.style.setProperty('--big', n.toFixed(2));
    else document.documentElement.style.removeProperty('--big');
  }
  fit();
  window.addEventListener('resize', fit);
})();
