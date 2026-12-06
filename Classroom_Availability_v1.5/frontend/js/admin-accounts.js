/* Admin only: create student / professor accounts (saved in the database).
   Loaded after admin-rooms.js. Professors and students never see this panel. */
(function () {
  if (!Auth.user || Auth.user.role !== "admin") return;

  var panel = document.getElementById("accountsPanel");
  var roleInput = document.getElementById("accRole");
  var userInput = document.getElementById("accUsername");
  var nameInput = document.getElementById("accName");
  var passInput = document.getElementById("accPassword");
  var saveBtn = document.getElementById("accSave");
  var msg = document.getElementById("accMessage");
  var list = document.getElementById("accountList");

  panel.classList.remove("hidden");

  function say(text, good) {
    msg.textContent = text;
    msg.className = good ? "good" : "bad";
  }

  function load() {
    return api("GET", "/api/users").then(function (res) {
      if (!res.ok) { say(res.data.error || "Could not load accounts.", false); return; }
      draw(res.data);
    }).catch(function () { say("Cannot reach the server.", false); });
  }

  function draw(users) {
    list.innerHTML = "";
    if (users.length === 0) {
      list.innerHTML = '<li class="empty">No accounts yet.</li>';
      return;
    }
    users.forEach(function (u) {
      var li = document.createElement("li");
      li.innerHTML =
        '<div class="b-body"><p class="room-name">' + escapeHtml(u.full_name) +
        '<span class="role-tag">' + escapeHtml(u.role) + "</span></p>" +
        '<p class="details">Username: ' + escapeHtml(u.username) + "</p></div>" +
        (u.role === "admin" ? "" :
          '<div class="b-actions"><button class="cancel-link" data-user-remove="' + u.id +
          '" data-user-name="' + escapeHtml(u.full_name) + '">Remove</button></div>');
      list.appendChild(li);
    });
  }

  function save() {
    var body = {
      role: roleInput.value,
      username: userInput.value.trim(),
      full_name: nameInput.value.trim(),
      password: passInput.value
    };
    if (!body.username || !body.full_name || !body.password) {
      say("Please fill in the username, full name and password.", false);
      return;
    }
    if (body.password.length < 6) { say("Password must be at least 6 characters.", false); return; }
    saveBtn.disabled = true;
    api("POST", "/api/users", body).then(function (res) {
      saveBtn.disabled = false;
      if (!res.ok) { say(res.data.error || "Could not create the account.", false); return; }
      say("Account created for " + res.data.full_name + ". Give them the username and password.", true);
      userInput.value = nameInput.value = passInput.value = "";
      return load();
    }).catch(function () {
      saveBtn.disabled = false;
      say("Cannot reach the server.", false);
    });
  }

  list.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-user-remove]");
    if (!btn) return;
    var name = btn.getAttribute("data-user-name");
    if (!confirm("Remove the account of " + name + "? They will no longer be able to log in.")) return;
    api("DELETE", "/api/users/" + btn.getAttribute("data-user-remove")).then(function (res) {
      if (!res.ok) { say(res.data.error || "Could not remove.", false); return; }
      say("Account removed.", true);
      return load();
    }).catch(function () { say("Cannot reach the server.", false); });
  });

  saveBtn.addEventListener("click", save);
  load();
})();
