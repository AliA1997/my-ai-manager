/* Sets the chosen theme before the page is painted, so it never flashes. A classic script in <head>: same origin,
 * so the page's Content-Security-Policy allows it. Only these names count; they match THEMES in src/lib/theme.ts. */
(function () {
  "use strict";
  var THEMES = ["white", "dark", "monochrome", "black-blue"];
  try {
    var theme = window.localStorage.getItem("my-lavish:theme");
    if (THEMES.indexOf(theme) >= 0) document.documentElement.setAttribute("data-theme", theme);
  } catch (e) {
    // storage is blocked: the page follows the system
  }
})();
