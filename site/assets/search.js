// Progressive enhancement only: search works without JS (a GET form). Press "/" to focus the search box.
document.addEventListener("keydown", (e) => {
  const q = document.getElementById("q");
  const t = e.target;
  if (e.key !== "/" || !q || e.ctrlKey || e.metaKey || e.altKey) return;
  if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  e.preventDefault();
  q.focus();
});
