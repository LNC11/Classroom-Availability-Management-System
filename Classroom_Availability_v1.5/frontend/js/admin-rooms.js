/* Admin only: add, rename, resize and remove rooms in the database.
   Loaded after common.js and admin.js. Professors never see this panel. */
(function () {
  if (!Auth.user || Auth.user.role !== "admin") return;

  var panel = document.getElementById("roomsPanel");
  var nameInput = document.getElementById("roomName");
  var capInput = document.getElementById("roomCapacity");
  var saveBtn = document.getElementById("roomSave");
  var resetBtn = document.getElementById("roomReset");
  var title = document.getElementById("roomsTitle");
  var msg = document.getElementById("roomMessage");
  var list = document.getElementById("adminRoomList");
  var editingId = null;

  panel.classList.remove("hidden");

  function say(text, good) {
    msg.textContent = text;
    msg.className = good ? "good" : "bad";
  }

  function drawList() {
    list.innerHTML = "";
    if (rooms.length === 0) {
      list.innerHTML = '<li class="empty">No rooms yet. Add one above.</li>';
      return;
    }
    rooms.slice().sort(function (a, b) {
      return a.name.localeCompare(b.name, undefined, { numeric: true });
    }).forEach(function (r) {
      var li = document.createElement("li");
      li.innerHTML =
        '<div class="b-body"><p class="room-name">' + escapeHtml(r.name) + "</p>" +
        '<p class="details">' + r.capacity + " seats</p></div>" +
        '<div class="b-actions">' +
          '<button class="edit-link" data-room-edit="' + r.id + '">Edit</button>' +
          '<button class="cancel-link" data-room-remove="' + r.id + '">Remove</button>' +
        "</div>";
      list.appendChild(li);
    });
  }

  // reload rooms from the database and refresh everything that shows them
  function refresh() {
    return loadRooms().then(function () {
      drawList();
      if (window.adminFillRooms) window.adminFillRooms();
      return renderAll();
    });
  }

  function resetForm() {
    editingId = null;
    title.textContent = "Manage rooms";
    saveBtn.textContent = "Add room";
    resetBtn.classList.add("hidden");
    nameInput.value = "";
    capInput.value = "";
  }

  function save() {
    var name = nameInput.value.trim();
    var capacity = Number(capInput.value);
    if (name === "") { say("Please enter a room name.", false); return; }
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) {
      say("Capacity must be a whole number from 1 to 1000.", false);
      return;
    }
    var wasEditing = editingId;
    var body = { name: name, capacity: capacity };
    saveBtn.disabled = true;
    var request = wasEditing
      ? api("PUT", "/api/rooms/" + wasEditing, body)
      : api("POST", "/api/rooms", body);
    request.then(function (res) {
      saveBtn.disabled = false;
      if (!res.ok) { say(res.data.error || "Could not save.", false); return; }
      say(wasEditing ? "Room updated." : res.data.name + " added.", true);
      resetForm();
      return refresh();
    }).catch(function () {
      saveBtn.disabled = false;
      say("Cannot reach the server.", false);
    });
  }

  list.addEventListener("click", function (e) {
    var edit = e.target.closest("[data-room-edit]");
    var remove = e.target.closest("[data-room-remove]");
    if (edit) {
      var id = edit.getAttribute("data-room-edit");
      var r = rooms.filter(function (x) { return String(x.id) === id; })[0];
      if (!r) return;
      editingId = r.id;
      nameInput.value = r.name;
      capInput.value = r.capacity;
      title.textContent = "Edit room";
      saveBtn.textContent = "Save changes";
      resetBtn.classList.remove("hidden");
      say("", true);
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (remove) {
      var rid = remove.getAttribute("data-room-remove");
      var room = rooms.filter(function (x) { return String(x.id) === rid; })[0];
      if (!room || !confirm("Remove " + room.name + " from the system?")) return;
      api("DELETE", "/api/rooms/" + rid).then(function (res) {
        if (!res.ok) { say(res.data.error || "Could not remove.", false); return; }
        say(room.name + " removed.", true);
        if (String(editingId) === rid) resetForm();
        return refresh();
      }).catch(function () { say("Cannot reach the server.", false); });
    }
  });

  saveBtn.addEventListener("click", save);
  resetBtn.addEventListener("click", function () { resetForm(); say("", true); });

  // draw the list as soon as the rooms have loaded
  var wait = setInterval(function () {
    if (rooms.length) { drawList(); clearInterval(wait); }
  }, 200);
})();
