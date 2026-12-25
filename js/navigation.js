/**
 * כפתור חזור (אנדרואיד / דפדפן): רמה 0 = לובי, רמה 1 = כל מסך אחר, +1 כשחלונית פתוחה.
 * כל רמה היא רשומה בהיסטוריה, כך ש"חזור" סוגר חלונית, אחר כך חוזר ללובי, ורק משם יוצא.
 */
export function createNavigation({ getLevel, onBack }) {
  let depth = Number(window.history.state?.hmDepth) || 0;
  let waiting = false; // ממתינים ל-popstate שאנחנו יזמנו
  let waitTimer = null;

  function settle() {
    waiting = false;
    clearTimeout(waitTimer);
  }

  function sync() {
    if (waiting) return;
    const want = getLevel();
    while (depth < want) {
      depth += 1;
      window.history.pushState({ hmDepth: depth }, '');
    }
    if (depth > want) {
      waiting = true;
      waitTimer = setTimeout(() => {
        depth = Number(window.history.state?.hmDepth) || 0;
        settle();
        sync();
      }, 700);
      window.history.go(want - depth);
    }
  }

  window.addEventListener('popstate', (e) => {
    depth = Number(e.state?.hmDepth) || 0;
    if (waiting) {
      settle();
      sync();
      return;
    }
    let guard = 4;
    while (getLevel() > depth && guard > 0) {
      onBack();
      guard -= 1;
    }
    sync();
  });

  return { sync };
}
