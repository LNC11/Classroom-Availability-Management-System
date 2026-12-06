/* Admin only: add, edit and remove schedule entries (reservations) in the database.
   Loaded after common.js and professor.js. Professors never see this panel. */
(function () {
  if (!Auth.user || Auth.user.role !== "admin") return;

  var panel = document.getElementById("adminPanel");
  var roomSelect = document.getElementById("adminRoom");
  var dateInput = document.getElementById("adminDate");
  var startInput = document.getElementById("adminStart");
  var endInput = document.getElementById("adminEnd");
  var nameInput = document.getElementById("adminName");
  var purposeInput = document.getElementById("adminPurpose");
  var saveBtn = document.getElementById("adminSave");
  var resetBtn = document.getElementById("adminReset");
  var title = document.getElementById("adminTitle");
  var msg = document.getElementById("adminMessage");

  window.adminEditingId = null;   // id of the entry being edited, or null when adding
  panel.classList.remove("hidden");

  function say(text, good) {
    msg.textContent = text;
    msg.className = good ? "good" : "bad";
  }

  // fill the room list once the rooms are loaded
  function fillRooms() {
    var keep = roomSelect.value;
    roomSelect.innerHTML = "";
    rooms.forEach(function (r) {
      var o = document.createElement("option");
      o.value = r.id;
      o.textContent = r.name + " (" + r.capacity + " seats)";
      roomSelect.appendChild(o);
    });
    if (keep) roomSelect.value = keep;
  }
  window.adminFillRooms = fillRooms;
  var wait = setInterval(function () {
    if (rooms.length) { fillRooms(); clearInterval(wait); }
  }, 200);

  function resetForm() {
    window.adminEditingId = null;
    title.textContent = "Manage schedule";
    saveBtn.textContent = "Add to schedule";
    resetBtn.classList.add("hidden");
    startInput.value = "";
    endInput.value = "";
    nameInput.value = "";
    purposeInput.value = "";
    dateInput.value = document.getElementById("date").value;
  }
  window.adminResetForm = resetForm;
  dateInput.value = document.getElementById("date").value;

  function save() {
    var body = {
      room_id: roomSelect.value,
      date: dateInput.value,
      start: startInput.value,
      end: endInput.value,
      reserved_by: nameInput.value.trim(),
      purpose: purposeInput.value.trim()
    };
    if (!body.room_id || !body.date || !body.start || !body.end) {
      say("Please choose a room, date, start time and end time.", false);
      return;
    }
    if (toMinutes(body.end) <= toMinutes(body.start)) {
      say("End time must be after the start time.", false);
      return;
    }
    var editing = window.adminEditingId;
    if (editing && !body.reserved_by) {
      say("Please enter who the room is reserved for.", false);
      return;
    }

    saveBtn.disabled = true;
    var request = editing
      ? api("PUT", "/api/reservations/" + editing, body)
      : api("POST", "/api/reservations", body);
    request.then(function (res) {
      saveBtn.disabled = false;
      if (!res.ok) {
        say(res.data.error || "Could not save.", false);
        return;
      }
      say(editing ? "Schedule entry updated." : "Added to " + res.data.room + ".", true);
      // show the day that was just changed
      document.getElementById("date").value = body.date;
      searched = validateInputs(getInputs()) === "";
      resetForm();
      renderAll();
    }).catch(function () {
      saveBtn.disabled = false;
      say("Cannot reach the server.", false);
    });
  }

  // "Edit" button in the reservations list
  document.getElementById("reservationList").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-edit]");
    if (!btn) return;
    var id = btn.getAttribute("data-edit");
    var b = reservations.filter(function (x) { return String(x.id) === id; })[0];
    if (!b) return;
    window.adminEditingId = b.id;
    fillRooms();
    roomSelect.value = b.room_id;
    dateInput.value = b.date;
    startInput.value = b.start;
    endInput.value = b.end;
    nameInput.value = b.name;
    purposeInput.value = b.purpose || "";
    title.textContent = "Edit schedule entry";
    saveBtn.textContent = "Save changes";
    resetBtn.classList.remove("hidden");
    say("", true);
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  saveBtn.addEventListener("click", save);
  resetBtn.addEventListener("click", function () { resetForm(); say("", true); });

  // keep the form's date in step with the search date while adding
  document.getElementById("date").addEventListener("change", function () {
    if (!window.adminEditingId) dateInput.value = this.value;
  });
})();
