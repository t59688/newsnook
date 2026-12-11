(function (nx, ny, href) {
  // No persistent listener, no DOM mutation other than the requested visible selection.
  if (!(nx >= 0 && nx < 1 && ny >= 0 && ny < 1)) return null;
  var v = window.visualViewport;
  var x = nx * (v ? v.width : innerWidth), y = ny * (v ? v.height : innerHeight);
  var el = document.elementFromPoint(x, y);
  // Shadow DOM retargets hits to its host; never search the page for a matching URL.
  while (el && el.shadowRoot && el.shadowRoot.elementFromPoint) {
    var inner = el.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === el) break;
    el = inner;
  }
  var a = el && el.closest('a[href]');
  if (!a || a.href !== href || a.isContentEditable) return null;
  var text = a.innerText;
  if (typeof text !== 'string' || text.length > 16384 || !text.trim()) return null;
  var selection = window.getSelection();
  if (selection && getComputedStyle(a).userSelect !== 'none') {
    var range = document.createRange();
    range.selectNodeContents(a);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  return text.trim();
})