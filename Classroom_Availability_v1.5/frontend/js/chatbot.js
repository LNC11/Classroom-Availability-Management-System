/* Chatbot widget. Add it to a page with:
     <link rel="stylesheet" href="css/chatbot.css">
     <script src="js/chatbot.js"></script>      (after js/auth.js and the page script)
   It draws a round button at the bottom-right; clicking it opens a chat window.
   Messages go to /api/chat on our own server (the Groq key stays on the server). */
(function () {
  // only for signed-in users (auth.js gives us api() and Auth.user)
  if (typeof api !== "function" || typeof Auth === "undefined" || !Auth.user) return;

  var MAX_LEN = 500;
  var STORE_KEY = "campusChat";

  var messages = [];     // [{ who: "user" | "bot", text, kind }]
  var isOpen = false;
  var busy = false;

  // quick questions (FAQ): shown in the chat, and again after every reply
  var isStudent = Auth.user.role === "student";
  var SUGGESTIONS = ["Which rooms are free right now?", "Where are the professors right now?",
                     "Which room can I use for theatre practice?", "What is reserved today?"]
    .concat(isStudent
      ? ["Why can't I reserve a room?"]
      : ["How do I reserve a room?", "How do I cancel a reservation?"]);

  /* ---------- small helpers ---------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function esc(text) {
    var d = document.createElement("div");
    d.textContent = String(text);
    return d.innerHTML;
  }

  // very small and safe formatter: **bold** and "- " bullet lines (text is escaped first)
  function format(text) {
    var lines = esc(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").split("\n");
    var out = [];
    var inList = false;
    lines.forEach(function (line) {
      var m = line.match(/^\s*[-*\u2022]\s+(.*)$/);
      if (m) {
        if (!inList) { out.push("<ul>"); inList = true; }
        out.push("<li>" + m[1] + "</li>");
      } else {
        if (inList) { out.push("</ul>"); inList = false; }
        if (line.trim() !== "") out.push("<p>" + line + "</p>");
      }
    });
    if (inList) out.push("</ul>");
    return out.join("");
  }

  var AVATAR_SRC = "images/chatbot.png";   // the bot's profile picture

  function avatarImg() {
    var img = document.createElement("img");
    img.src = AVATAR_SRC;
    img.alt = "";
    img.draggable = false;
    return img;
  }

  var ICON_CHAT = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.48 2 2 6.04 2 11c0 2.65 1.3 5.03 3.36 6.67V22l3.9-2.14c.88.24 1.8.37 2.74.37 5.52 0 10-4.04 10-9S17.52 2 12 2z"/></svg>';
  var ICON_MIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  var ICON_NEW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>';
  var ICON_SEND = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12 2-12 2z"/></svg>';

  /* ---------- build the widget ---------- */

  var launcher = el("button", "cb-launcher");
  launcher.type = "button";
  launcher.setAttribute("aria-label", "Open chat assistant");
  launcher.appendChild(avatarImg());

  var panel = el("div", "cb-panel");   // a div on purpose: the site styles every <section>
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Campus Assistant chat");

  var head = el("div", "cb-head");
  var avatar = el("div", "cb-avatar");
  avatar.appendChild(avatarImg());
  var title = el("div", "cb-title");
  title.appendChild(el("strong", "", "Jerjer Bot"));
  title.appendChild(el("span", "", "Ask about rooms & reservation"));
  var newBtn = el("button", "cb-icon-btn");
  newBtn.type = "button";
  newBtn.title = "New chat";
  newBtn.setAttribute("aria-label", "Start a new chat");
  newBtn.innerHTML = ICON_NEW;
  var minBtn = el("button", "cb-icon-btn");
  minBtn.type = "button";
  minBtn.title = "Minimize";
  minBtn.setAttribute("aria-label", "Minimize chat");
  minBtn.innerHTML = ICON_MIN;
  head.appendChild(avatar);
  head.appendChild(title);
  head.appendChild(newBtn);
  head.appendChild(minBtn);

  var list = el("div", "cb-list");
  list.setAttribute("role", "log");
  list.setAttribute("aria-live", "polite");

  var form = el("form", "cb-form");
  var input = el("textarea", "cb-input");
  input.rows = 1;
  input.maxLength = MAX_LEN;
  input.placeholder = "Ask about rooms, reservations or professors...";
  input.setAttribute("aria-label", "Type your message");
  var sendBtn = el("button", "cb-send");
  sendBtn.type = "submit";
  sendBtn.setAttribute("aria-label", "Send message");
  sendBtn.innerHTML = ICON_SEND;
  form.appendChild(input);
  form.appendChild(sendBtn);

  var note = el("p", "cb-note", "AI can make mistakes. Always check the room list on the page.");

  panel.appendChild(head);
  panel.appendChild(list);
  panel.appendChild(form);
  panel.appendChild(note);
  document.body.appendChild(launcher);
  document.body.appendChild(panel);

  /* ---------- drawing messages ---------- */

  function scrollDown() {
    list.scrollTop = list.scrollHeight;
  }

  function drawBubble(who, text, kind) {
    var row = el("div", "cb-row cb-" + who);
    if (who === "bot") { var mini = el("div", "cb-mini"); mini.appendChild(avatarImg()); row.appendChild(mini); }
    var bubble = el("div", "cb-bubble" + (kind ? " cb-" + kind : ""));
    if (who === "bot") bubble.innerHTML = format(text);
    else bubble.textContent = text;
    row.appendChild(bubble);
    list.appendChild(row);
    scrollDown();
    return row;
  }

  function removeChips() {
    var chips = list.querySelector(".cb-chips");
    if (chips) chips.remove();
  }

  // the suggested questions: always the last thing in the chat
  function drawChips() {
    removeChips();
    var chips = el("div", "cb-chips");
    SUGGESTIONS.forEach(function (text) {
      var chip = el("button", "cb-chip", text);
      chip.type = "button";
      chip.addEventListener("click", function () { send(text); });
      chips.appendChild(chip);
    });
    list.appendChild(chips);
    scrollDown();
  }

  function drawWelcome() {
    drawBubble("bot",
      "Hi " + Auth.user.name + "! I'm the Campus Assistant. I can tell you which classrooms are " +
      "free, what they are being used for, which room suits an activity, where professors are " +
      "reserved, and help you use this website. Tap a question below or type your own.");
  }

  function redraw() {
    list.innerHTML = "";
    drawWelcome();
    messages.forEach(function (m) { drawBubble(m.who, m.text, m.kind); });
    drawChips();
  }

  var typingRow = null;
  function showTyping() {
    typingRow = el("div", "cb-row cb-bot");
    var typingMini = el("div", "cb-mini");
    typingMini.appendChild(avatarImg());
    typingRow.appendChild(typingMini);
    var bubble = el("div", "cb-bubble");
    bubble.innerHTML = '<span class="cb-typing" aria-label="Assistant is typing"><i></i><i></i><i></i></span>';
    typingRow.appendChild(bubble);
    list.appendChild(typingRow);
    scrollDown();
  }
  function hideTyping() {
    if (typingRow) typingRow.remove();
    typingRow = null;
  }

  /* ---------- saving (so the chat stays when the page reloads) ---------- */

  function token() {
    var s = getSession();
    return s && s.token ? s.token : "";
  }

  function save() {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({
        token: token(),
        open: isOpen,
        messages: messages.filter(function (m) { return m.kind !== "error"; }).slice(-40)
      }));
    } catch (e) { /* storage not available: fine */ }
  }

  function restore() {
    try {
      var saved = JSON.parse(sessionStorage.getItem(STORE_KEY));
      // a different login (different token) must never see the old chat
      if (saved && saved.token && saved.token === token()) {
        messages = saved.messages || [];
        isOpen = !!saved.open;
      }
    } catch (e) { /* ignore */ }
  }

  /* ---------- open / close ---------- */

  function openChat() {
    isOpen = true;
    panel.classList.add("cb-open");
    launcher.classList.add("cb-hidden");
    scrollDown();
    setTimeout(function () { input.focus(); }, 120);
    save();
  }

  function closeChat() {
    isOpen = false;
    panel.classList.remove("cb-open");
    launcher.classList.remove("cb-hidden");
    launcher.focus();
    save();
  }

  /* ---------- sending ---------- */

  function setBusy(value) {
    busy = value;
    sendBtn.disabled = value;
  }

  function send(text) {
    text = String(text).replace(/\s+/g, " ").trim();
    if (text === "" || busy) return;
    if (text.length > MAX_LEN) text = text.slice(0, MAX_LEN);

    removeChips();
    messages.push({ who: "user", text: text });
    drawBubble("user", text);
    input.value = "";
    resizeInput();
    setBusy(true);
    showTyping();

    api("POST", "/api/chat", { message: text }).then(function (res) {
      hideTyping();
      var m;
      if (res.ok) {
        m = { who: "bot", text: res.data.reply, kind: res.data.on_topic === false ? "refusal" : "" };
      } else {
        m = { who: "bot", text: res.data.error || "Something went wrong. Please try again.", kind: "error" };
      }
      messages.push(m);
      drawBubble(m.who, m.text, m.kind);
    }).catch(function () {
      hideTyping();
      var m = { who: "bot", text: "Cannot reach the server. Is server.py running?", kind: "error" };
      messages.push(m);
      drawBubble(m.who, m.text, m.kind);
    }).then(function () {
      setBusy(false);
      drawChips();
      save();
      if (isOpen) input.focus();
    });
  }

  function newChat() {
    if (busy) return;
    messages = [];
    api("DELETE", "/api/chat").catch(function () {});
    redraw();
    save();
    input.focus();
  }

  function resizeInput() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 100) + "px";
  }

  /* ---------- events ---------- */

  launcher.addEventListener("click", openChat);
  minBtn.addEventListener("click", closeChat);
  newBtn.addEventListener("click", newChat);

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    send(input.value);
  });

  input.addEventListener("input", resizeInput);
  input.addEventListener("keydown", function (e) {
    // Enter sends, Shift+Enter makes a new line
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send(input.value);
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && isOpen && panel.contains(document.activeElement)) closeChat();
  });

  /* ---------- start ---------- */
  restore();
  redraw();
  if (isOpen) {
    panel.classList.add("cb-open");
    launcher.classList.add("cb-hidden");
  }
})();
