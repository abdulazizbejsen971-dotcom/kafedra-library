// Защита от clickjacking: страницы с паролем не работают внутри чужой рамки (iframe).
// GitHub Pages не позволяет задать заголовок frame-ancestors, поэтому проверяем в скрипте.
let framed = true;
try { framed = window.top !== window.self; } catch { framed = true; }
if (framed) {
  document.documentElement.replaceChildren();
  throw new Error('Страница открыта внутри чужой рамки: работа остановлена.');
}
