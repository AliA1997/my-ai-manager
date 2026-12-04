/* My AI Manager annotation SDK, injected into the artifact page.
 * Classic script (no imports). Everything lives in one IIFE so the only global
 * it adds to the artifact is the public `window.lavish` API.
 * The artifact runs in a sandboxed iframe with an opaque origin, so this file
 * must not touch storage APIs and posts to the parent with targetOrigin "*".
 * Messages carry source "my-lavish". Chrome -> SDK: setMode {annotate},
 * requestSnapshot {id}, restoreScroll {x,y}, ended {} (session over: stop
 * annotating and hide the note UI). SDK -> chrome: ready, mode, scroll,
 * snapshot, queuePrompt.
 * Keyboard: in Annotate mode the page's blocks (headings, paragraphs, list
 * items, rows, images...) take focus. Tab reaches the current one, the arrow
 * keys, Home and End move between them, Enter or Space opens the note card. */
(function () {
  "use strict";

  var SOURCE = "my-lavish";
  var MAX_SNAPSHOT_CHARS = 200000;
  var MAX_ELEMENT_TEXT = 300;
  var SCROLL_THROTTLE_MS = 200;
  var KEY_SELECTION_DELAY_MS = 600; // let shift+arrow presses finish before the Comment button takes focus
  var HOVER_CLASS = "my-lavish-hover";
  var CHANGED_CLASS = "my-lavish-changed";
  var TAB_ATTR = "data-my-lavish-tab"; // a tabindex this SDK added, removed again in Interact mode
  var UI_ATTR = "data-my-lavish-ui";
  var STYLE_ID = "my-lavish-sdk-style";
  var IGNORED_TARGETS = [
    "input", "textarea", "select", "button", "label", "summary", "[contenteditable]",
    "[role=button]", "[role=checkbox]", "[role=radio]", "[role=tab]", "[role=switch]",
    "[role=option]", "[role=menuitem]", "[data-lavish-action]",
  ].join(", ");
  var TYPING_TARGETS = "input, textarea, select, [contenteditable]:not([contenteditable=false])";
  var BLOCKS = [
    "[data-see-plan-target]", "h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "dt", "dd",
    "pre", "blockquote", "tr", "figure", "img", "svg",
  ].join(", ");
  var TAG_NAMES = {
    h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading",
    p: "paragraph", li: "list item", tr: "table row", td: "table cell", th: "table header",
    img: "image", figure: "figure", pre: "code block", blockquote: "quote", svg: "diagram",
    dt: "term", dd: "definition", table: "table", ul: "list", ol: "list", a: "link",
  };

  var framed = window.parent !== window;
  var annotate = document.documentElement.getAttribute("data-lavish-annotate") !== "off";
  var hovered = null; // the element carrying the hover/focus outline
  var card = null; // { el, textarea, draftKey, opener } while the note card is open
  var drafts = {}; // note text kept when a card closes with Escape, by what it was about
  var commentButton = null;
  var pendingSelection = null; // { text, selector, opener } captured when Comment is shown
  var keySelectionTimer = null;
  var scrollTimer = null;
  var ended = false; // the chrome reported the session over: no more notes

  // ---- messaging -----------------------------------------------------------

  function post(message) {
    if (!framed) return;
    message.source = SOURCE;
    try {
      window.parent.postMessage(message, "*");
    } catch (e) {
      // un-cloneable payload: drop the message rather than break the artifact
    }
  }

  window.addEventListener("message", function (event) {
    if (!framed || event.source !== window.parent) return;
    var data = event.data;
    if (!data || typeof data !== "object" || data.source !== SOURCE) return;
    if (data.type === "requestSnapshot") {
      post({ type: "snapshot", id: data.id, html: snapshot() });
    } else if (data.type === "setMode") {
      setAnnotate(Boolean(data.annotate) && !ended);
    } else if (data.type === "ended") {
      ended = true;
      closeCard(false);
      hideComment();
      setAnnotate(false);
    } else if (data.type === "highlightChanges") {
      highlightChanges(data.added);
    } else if (data.type === "restoreScroll") {
      var x = Number(data.x);
      var y = Number(data.y);
      if (isFinite(x) && isFinite(y)) window.scrollTo(x, y);
    }
  });

  // ---- helpers -------------------------------------------------------------

  function isElement(node) {
    return Boolean(node) && node.nodeType === 1;
  }

  function isUi(node) {
    var el = isElement(node) ? node : node && node.parentElement;
    return Boolean(el && el.closest && el.closest("[" + UI_ATTR + "]"));
  }

  function isIgnoredTarget(el) {
    return Boolean(el.closest && el.closest(IGNORED_TARGETS));
  }

  function isTypingTarget(node) {
    return isElement(node) && Boolean(node.closest && node.closest(TYPING_TARGETS));
  }

  function isAnnotatable(node) {
    return isElement(node)
      && node !== document.documentElement
      && node !== document.body
      && !isUi(node)
      && !isIgnoredTarget(node);
  }

  function escapeIdent(value) {
    if (window.CSS && typeof window.CSS.escape === "function") return window.CSS.escape(value);
    return String(value).replace(/[^a-zA-Z0-9_-]/g, function (c) {
      return "\\" + c.charCodeAt(0).toString(16) + " ";
    });
  }

  function hasUniqueId(el) {
    if (!el.id) return false;
    try {
      return document.querySelectorAll("#" + escapeIdent(el.id)).length === 1;
    } catch (e) {
      return false;
    }
  }

  /** `#id` when the id is unique, else a `tag:nth-of-type(n)` path from body. */
  function cssSelector(el) {
    if (!isElement(el)) return "";
    if (hasUniqueId(el)) return "#" + escapeIdent(el.id);
    if (el === document.documentElement) return "html";
    var parts = [];
    var node = el;
    while (isElement(node) && node !== document.body && node !== document.documentElement) {
      var n = 1;
      for (var sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) {
        if (sib.localName === node.localName) n++;
      }
      parts.unshift(node.localName + ":nth-of-type(" + n + ")");
      node = node.parentElement;
    }
    parts.unshift("body");
    return parts.join(" > ");
  }

  function elementText(el) {
    var text = typeof el.innerText === "string" ? el.innerText : el.textContent || "";
    if (!text.trim() && el.getAttribute) text = el.getAttribute("alt") || el.getAttribute("aria-label") || "";
    return text.trim().slice(0, MAX_ELEMENT_TEXT);
  }

  /** "heading: “Rollout plan”", for the card's label: what the note is about, in words. */
  function readableLabel(tag, text) {
    var name = TAG_NAMES[tag] || tag;
    var line = String(text || "").replace(/\s+/g, " ").trim();
    if (line.length > 50) line = line.slice(0, 49) + "…";
    return line ? name + ": “" + line + "”" : name;
  }

  function toPlainData(value) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (e) {
      return undefined;
    }
  }

  // ---- injected UI ---------------------------------------------------------

  // Outlines are a dark amber (7:1 on white) over a white ring, so they keep 3:1 on light and dark pages alike.
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.setAttribute(UI_ATTR, "");
    style.textContent = [
      ".my-lavish-card{position:fixed;z-index:2147483647;width:280px;box-sizing:border-box;",
      "padding:10px;border-radius:8px;background:#fffdf8;color:#2b2620;border:1px solid #7a4d00;",
      "box-shadow:0 6px 24px rgba(0,0,0,.18);font:13px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif;",
      "text-align:left;letter-spacing:normal;text-transform:none}",
      ".my-lavish-card *{box-sizing:border-box;font:inherit;color:inherit}",
      ".my-lavish-card-label{margin:0 0 6px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".my-lavish-card textarea{display:block;width:100%;min-height:64px;margin:0;padding:6px;resize:vertical;",
      "border:1px solid #8a7f6c;border-radius:6px;background:#fff;color:#2b2620}",
      ".my-lavish-card-help{margin:4px 0 0;font-size:12px;color:#5c5346}",
      ".my-lavish-card-actions{display:flex;justify-content:flex-end;gap:6px;margin-top:8px}",
      ".my-lavish-card button,.my-lavish-comment{cursor:pointer;margin:0;padding:4px 10px;min-width:24px;min-height:24px;",
      "border-radius:6px;border:1px solid #7a4d00;background:#fff;color:#2b2620;",
      "font:600 12px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif}",
      ".my-lavish-card button.my-lavish-primary,.my-lavish-comment{background:#7a4d00;color:#fff}",
      ".my-lavish-card button:focus-visible,.my-lavish-card textarea:focus-visible,.my-lavish-comment:focus-visible{",
      "outline:2px solid #1d4ed8;outline-offset:2px}",
      ".my-lavish-comment{position:fixed;z-index:2147483647;box-shadow:0 2px 8px rgba(0,0,0,.2)}",
      "." + HOVER_CLASS + "{outline:2px solid #7a4d00 !important;outline-offset:2px !important;",
      "box-shadow:0 0 0 4px #fff !important}",
      "." + CHANGED_CLASS + "{outline:3px solid #7a4d00 !important;outline-offset:3px;",
      "box-shadow:0 0 0 6px #fff;transition:outline-color 1s}",
    ].join("");
    (document.head || document.documentElement).appendChild(style);
  }

  function removeClass(el, name) {
    el.classList.remove(name);
    if (el.getAttribute("class") === "") el.removeAttribute("class");
  }

  /** Outlines the blocks that changed since the last revision, for 10 s. Selectors come from the chrome page. */
  function highlightChanges(selectors) {
    if (!Array.isArray(selectors)) return;
    ensureStyle();
    var marked = [];
    for (var i = 0; i < selectors.length && i < 20; i++) {
      if (typeof selectors[i] !== "string") continue;
      var el = null;
      try {
        el = document.querySelector(selectors[i]);
      } catch (e) {
        el = null; // a selector this page cannot parse
      }
      if (!el || isUi(el)) continue;
      el.classList.add(CHANGED_CLASS);
      marked.push(el);
    }
    setTimeout(function () {
      for (var j = 0; j < marked.length; j++) removeClass(marked[j], CHANGED_CLASS);
    }, 10000);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(value, max));
  }

  /** Closes the note card. Typed text is kept as a draft unless `keepDraft` is false; focus goes back to the opener. */
  function closeCard(keepDraft, restoreFocus) {
    if (!card) return;
    var open = card;
    card = null;
    var text = open.textarea.value;
    if (keepDraft !== false && text.trim()) drafts[open.draftKey] = text;
    else delete drafts[open.draftKey];
    if (open.el.parentNode) open.el.parentNode.removeChild(open.el);
    if (restoreFocus && open.opener && open.opener.isConnected && typeof open.opener.focus === "function") {
      open.opener.focus({ preventScroll: true });
    }
  }

  function hideComment() {
    if (commentButton && commentButton.parentNode) commentButton.parentNode.removeChild(commentButton);
    commentButton = null;
  }

  function focusables(root) {
    return Array.prototype.filter.call(root.querySelectorAll("textarea, button"), function (el) {
      return !el.disabled;
    });
  }

  /**
   * Opens the note card at (x, y); `build(note)` returns the prompt to queue. A modal dialog: Tab stays inside,
   * Escape closes it (keeping any typed text for next time), and focus returns to `opener`.
   */
  function openCard(x, y, label, build, opener, draftKey) {
    closeCard(true, false);
    hideComment();
    ensureStyle();
    var el = document.createElement("div");
    el.className = "my-lavish-card";
    el.setAttribute(UI_ATTR, "");
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-labelledby", "my-lavish-card-label");
    el.setAttribute("aria-describedby", "my-lavish-card-help");

    var heading = document.createElement("div");
    heading.id = "my-lavish-card-label";
    heading.className = "my-lavish-card-label";
    heading.textContent = label;

    var textarea = document.createElement("textarea");
    textarea.setAttribute("aria-label", "Note for the agent");
    textarea.placeholder = "Note for the agent (Enter to queue)";
    textarea.value = drafts[draftKey] || "";

    var help = document.createElement("p");
    help.id = "my-lavish-card-help";
    help.className = "my-lavish-card-help";
    help.textContent = "Enter queues the note, Shift+Enter adds a line. Esc closes and keeps your draft.";

    var actions = document.createElement("div");
    actions.className = "my-lavish-card-actions";
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Discard";
    var queue = document.createElement("button");
    queue.type = "button";
    queue.className = "my-lavish-primary";
    queue.textContent = "Queue";
    actions.appendChild(cancel);
    actions.appendChild(queue);

    el.appendChild(heading);
    el.appendChild(textarea);
    el.appendChild(help);
    el.appendChild(actions);
    card = { el: el, textarea: textarea, draftKey: draftKey, opener: opener || null };

    function submit() {
      var note = textarea.value.trim();
      if (!note) {
        textarea.focus();
        return;
      }
      post({ type: "queuePrompt", prompt: build(note) });
      closeCard(false, true);
    }

    queue.addEventListener("click", submit);
    cancel.addEventListener("click", function () {
      closeCard(false, true);
    });
    el.addEventListener("keydown", function (event) {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeCard(true, true);
      } else if (event.key === "Enter" && !event.shiftKey && event.target === textarea) {
        event.preventDefault();
        submit();
      } else if (event.key === "Tab") {
        var items = focusables(el);
        if (!items.length) return;
        var first = items[0];
        var last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    document.body.appendChild(el);
    var width = el.offsetWidth || 280;
    var height = el.offsetHeight || 170;
    el.style.left = clamp(x + 8, 8, Math.max(8, window.innerWidth - width - 8)) + "px";
    el.style.top = clamp(y + 8, 8, Math.max(8, window.innerHeight - height - 8)) + "px";
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }

  function openElementCard(el, x, y, opener) {
    // M3: a text line, table row, diagram node or image region says exactly what the note is about.
    var anchor = (el.closest && el.closest("[data-see-plan-target]")) || el;
    var tag = anchor.tagName.toLowerCase();
    var selector = cssSelector(anchor);
    var text = elementText(anchor);
    var target = null;
    try {
      target = JSON.parse(anchor.getAttribute("data-see-plan-target"));
    } catch (e) {
      target = null;
    }
    openCard(x, y, "Note on " + readableLabel(tag, text), function (note) {
      var prompt = { prompt: note, tag: tag, selector: selector, text: text };
      if (target && typeof target === "object") prompt.target = target;
      return prompt;
    }, opener, "el:" + selector);
  }

  function openSelectionCard(selection, x, y) {
    openCard(x, y, "Note on " + readableLabel("selected text", selection.text), function (note) {
      return {
        prompt: note,
        tag: "text",
        selector: selection.selector,
        text: selection.text,
        target: { type: "text-range", text: selection.text, selector: selection.selector },
      };
    }, selection.opener, "text:" + selection.selector + ":" + selection.text);
  }

  /** Shows Comment under a text selection. From the keyboard it also takes focus, so Enter opens the note card. */
  function showComment(fromKeyboard) {
    if (ended) return hideComment();
    var sel = window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return hideComment();
    var text = sel.toString().trim();
    if (!text) return hideComment();
    var range = sel.getRangeAt(0);
    var ancestor = range.commonAncestorContainer;
    if (!isElement(ancestor)) ancestor = ancestor.parentElement;
    if (!ancestor || isUi(ancestor)) return;
    if (isTypingTarget(document.activeElement)) return hideComment();
    // The coloured words of a Markdown code block are not targets of their own: the note is about the code.
    if (ancestor && ancestor.matches && ancestor.matches("span.see-tok")) ancestor = ancestor.parentElement;
    var selector = cssSelector(ancestor);
    if (commentButton && pendingSelection && pendingSelection.text === text && pendingSelection.selector === selector) {
      if (fromKeyboard) commentButton.focus();
      return; // the same selection: keep the button where it is
    }
    hideComment();
    closeCard(true, false); // a double-click leaves the first element card open
    var opener = ancestor.closest("[" + TAB_ATTR + "], [tabindex]") || null;
    pendingSelection = { text: text, selector: selector, opener: opener };
    var rect = range.getBoundingClientRect();
    ensureStyle();
    var button = document.createElement("button");
    button.type = "button";
    button.className = "my-lavish-comment";
    button.setAttribute(UI_ATTR, "");
    button.setAttribute("aria-label", "Comment on the selected text");
    button.textContent = "Comment";
    button.style.left = clamp(rect.right - 40, 8, Math.max(8, window.innerWidth - 90)) + "px";
    button.style.top = clamp(rect.bottom + 6, 8, Math.max(8, window.innerHeight - 36)) + "px";
    button.addEventListener("mousedown", function (event) {
      event.preventDefault(); // keep the selection while clicking
    });
    button.addEventListener("click", function () {
      var selection = pendingSelection;
      var box = button.getBoundingClientRect();
      if (selection) openSelectionCard(selection, box.left, box.bottom);
    });
    button.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.preventDefault();
        hideComment();
        if (opener && typeof opener.focus === "function") opener.focus({ preventScroll: true });
      }
    });
    commentButton = button;
    document.body.appendChild(button);
    if (fromKeyboard) button.focus({ preventScroll: true });
  }

  // ---- hover and focus outline ---------------------------------------------

  function clearHover() {
    if (!hovered) return;
    removeClass(hovered, HOVER_CLASS);
    hovered = null;
  }

  function setHover(el) {
    if (hovered === el) return;
    clearHover();
    ensureStyle();
    hovered = el;
    el.classList.add(HOVER_CLASS);
  }

  document.addEventListener("mouseover", function (event) {
    if (!annotate) return;
    if (isAnnotatable(event.target)) setHover(event.target);
    else clearHover();
  }, true);

  document.addEventListener("mouseout", function (event) {
    if (!event.relatedTarget) clearHover(); // pointer left the page
  }, true);

  // ---- keyboard: blocks take focus in Annotate mode (roving tabindex) --------

  function isVisible(el) {
    return el.getClientRects().length > 0;
  }

  /** The page's blocks in document order; the ones without their own tabindex get one (-1, or 0 for the current). */
  function keyboardBlocks() {
    var list = Array.prototype.filter.call(document.querySelectorAll(BLOCKS), function (el) {
      if (!isAnnotatable(el) || !isVisible(el)) return false;
      // one stop for a whole diagram: nothing nested inside an svg
      return !(el.parentElement && el.parentElement.closest && el.parentElement.closest("svg"));
    });
    var hasCurrent = false;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (!el.hasAttribute("tabindex")) {
        el.setAttribute("tabindex", "-1");
        el.setAttribute(TAB_ATTR, "");
      }
      if (el.hasAttribute(TAB_ATTR) && el.getAttribute("tabindex") === "0") hasCurrent = true;
    }
    if (!hasCurrent) {
      for (var j = 0; j < list.length; j++) {
        if (list[j].hasAttribute(TAB_ATTR)) {
          list[j].setAttribute("tabindex", "0");
          break;
        }
      }
    }
    return list;
  }

  function makeCurrent(el) {
    var marked = document.querySelectorAll("[" + TAB_ATTR + "]");
    for (var i = 0; i < marked.length; i++) {
      if (marked[i] !== el) marked[i].setAttribute("tabindex", "-1");
    }
    if (el.hasAttribute(TAB_ATTR)) el.setAttribute("tabindex", "0");
  }

  function removeKeyboardBlocks() {
    var marked = document.querySelectorAll("[" + TAB_ATTR + "]");
    for (var i = 0; i < marked.length; i++) {
      marked[i].removeAttribute("tabindex");
      marked[i].removeAttribute(TAB_ATTR);
    }
  }

  function isBlock(el) {
    return isElement(el) && !isUi(el) && (el.hasAttribute(TAB_ATTR) || (el.matches && el.matches(BLOCKS) && isAnnotatable(el)));
  }

  document.addEventListener("focusin", function (event) {
    var el = event.target;
    if (!annotate || !isBlock(el)) return;
    makeCurrent(el);
    setHover(el);
  }, true);

  document.addEventListener("focusout", function (event) {
    if (hovered && hovered === event.target) clearHover();
  }, true);

  document.addEventListener("keydown", function (event) {
    if (!annotate || ended || card || event.altKey || event.ctrlKey || event.metaKey) return;
    var el = event.target;
    if (!isBlock(el)) return;
    var key = event.key;
    if (key === "Enter" || key === " " || key === "Spacebar") {
      event.preventDefault();
      var rect = el.getBoundingClientRect();
      openElementCard(el, clamp(rect.left, 0, window.innerWidth), clamp(rect.top + 16, 0, window.innerHeight), el);
      return;
    }
    var list = keyboardBlocks();
    var index = list.indexOf(el);
    var next = null;
    if (key === "ArrowDown" || key === "ArrowRight") next = list[Math.min(index + 1, list.length - 1)];
    else if (key === "ArrowUp" || key === "ArrowLeft") next = list[Math.max(index - 1, 0)];
    else if (key === "Home") next = list[0];
    else if (key === "End") next = list[list.length - 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }, true);

  // ---- annotate clicks, selection, shortcuts -------------------------------

  window.addEventListener("click", function (event) {
    if (event.button !== 0) return;
    // M4: in Interact mode clicks belong to the page; Alt-click still takes a note, on any element.
    var altNote = !annotate && event.altKey && !ended;
    if (!annotate && !altNote) return;
    var target = event.target;
    if (altNote ? !isElement(target) || isUi(target) : !isAnnotatable(target)) return;
    var sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return; // a text selection, not a click
    event.preventDefault();
    event.stopPropagation();
    var opener = target.closest && target.closest("[" + TAB_ATTR + "], [tabindex]");
    openElementCard(target, event.clientX, event.clientY, opener || null);
  }, true);

  window.addEventListener("mousedown", function (event) {
    if (!isUi(event.target)) hideComment();
  }, true);

  window.addEventListener("mouseup", function (event) {
    if (isUi(event.target)) return;
    setTimeout(function () {
      showComment(false);
    }, 0); // let the selection settle first
  }, true);

  // A selection made with the keyboard (Shift+arrows, caret browsing, Ctrl+A) gets the Comment button too.
  window.addEventListener("keyup", function (event) {
    if (isUi(event.target) || isTypingTarget(event.target) || card) return;
    if (event.key === "Tab" || event.key === "Escape") return;
    if (keySelectionTimer) clearTimeout(keySelectionTimer);
    keySelectionTimer = setTimeout(function () {
      keySelectionTimer = null;
      var sel = window.getSelection && window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim()) showComment(true);
    }, KEY_SELECTION_DELAY_MS);
  }, true);

  window.addEventListener("keydown", function (event) {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
        && (event.key === "i" || event.key === "I")) {
      if (isTypingTarget(event.target)) return; // Ctrl+I belongs to the field being typed in
      event.preventDefault();
      event.stopPropagation();
      setAnnotate(!annotate, true);
    } else if (event.key === "Escape" && commentButton && !isUi(event.target)) {
      hideComment();
    }
  }, true);

  function setAnnotate(on, byUser) {
    annotate = Boolean(on);
    if (annotate) keyboardBlocks();
    else {
      clearHover();
      removeKeyboardBlocks();
    }
    post({ type: "mode", annotate: annotate, user: Boolean(byUser) });
  }

  // ---- scroll, snapshot, ready ---------------------------------------------

  window.addEventListener("scroll", function () {
    hideComment();
    if (scrollTimer) return;
    scrollTimer = setTimeout(function () {
      scrollTimer = null;
      post({ type: "scroll", x: window.scrollX, y: window.scrollY });
    }, SCROLL_THROTTLE_MS);
  }, { passive: true });

  /** The page's HTML without the SDK's own script tag, UI, styles, outlines or added tabindexes. */
  function snapshot() {
    // Import into an inert document so nothing in the copy loads or runs.
    var inert = document.implementation.createHTMLDocument("");
    var root = inert.importNode(document.documentElement, true);
    var outlined = root.querySelectorAll("." + HOVER_CLASS + ", ." + CHANGED_CLASS);
    for (var i = 0; i < outlined.length; i++) {
      removeClass(outlined[i], HOVER_CLASS);
      removeClass(outlined[i], CHANGED_CLASS);
    }
    var tabbed = root.querySelectorAll("[" + TAB_ATTR + "]");
    for (var t = 0; t < tabbed.length; t++) {
      tabbed[t].removeAttribute("tabindex");
      tabbed[t].removeAttribute(TAB_ATTR);
    }
    var injected = root.querySelectorAll("[" + UI_ATTR + "], script[src]");
    for (var j = 0; j < injected.length; j++) {
      var node = injected[j];
      if (node.localName === "script" && !/^\/(sdk\.js|output-render\.js|vendor\/mermaid\.min\.js)(\?|$)/.test(node.getAttribute("src") || "")) continue;
      if (node.parentNode) node.parentNode.removeChild(node);
    }
    return root.outerHTML.slice(0, MAX_SNAPSHOT_CHARS);
  }

  function announceReady() {
    if (annotate && !ended) keyboardBlocks();
    post({ type: "ready" });
    post({ type: "mode", annotate: annotate });
  }

  if (document.readyState === "complete") announceReady();
  else window.addEventListener("load", announceReady);

  // ---- public API ----------------------------------------------------------

  window.lavish = {
    /** Queues a prompt for the agent; `options.element` anchors it, `options.data` rides along. */
    queuePrompt: function (text, options) {
      var note = typeof text === "string" ? text.trim() : "";
      if (!note) return false;
      var opts = options || {};
      var prompt = { prompt: note, tag: "chat", selector: "", text: "" };
      if (isElement(opts.element)) {
        prompt.tag = opts.element.tagName.toLowerCase();
        prompt.selector = cssSelector(opts.element);
        prompt.text = elementText(opts.element);
      }
      if (opts.data !== undefined) {
        var data = toPlainData(opts.data);
        if (data !== undefined) prompt.target = { type: "data", data: data };
      }
      post({ type: "queuePrompt", prompt: prompt });
      return framed;
    },
    setAnnotate: function (on) {
      setAnnotate(on);
    },
  };
})();
