/* Professor / admin page: can check rooms, book and cancel bookings */
canBook = true;

var pendingRoom = null;   // room being booked right now

function findRoom(id) {
  for (var i = 0; i < rooms.length; i++) {
    if (String(rooms[i].id) === String(id)) return rooms[i];
  }
  return null;
}

function openPanel(roomId) {
  var q = getInputs();
  pendingRoom = findRoom(roomId);
  if (!pendingRoom) return;
  document.getElementById("bookRoom").textContent = pendingRoom.name;
  document.getElementById("bookWhen").textContent = "(" + q.date + ", " + q.start + "-" + q.end + ")";
  document.getElementById("bookPanel").classList.remove("hidden");
  document.getElementById("bookPurpose").focus();
}

function closePanel() {
  pendingRoom = null;
  document.getElementById("bookPanel").classList.add("hidden");
  document.getElementById("bookPurpose").value = "";
}

function confirmBooking() {
  if (!pendingRoom) return;
  var q = getInputs();
  var purpose = document.getElementById("bookPurpose").value.trim();
  var roomName = pendingRoom.name;

  // the server saves it in the database and checks that the room is still free
  api("POST", "/api/bookings", {
    room_id: pendingRoom.id,
    date: q.date,
    start: q.start,
    end: q.end,
    purpose: purpose
  }).then(function (res) {
    if (res.ok) {
      showMessage(roomName + " reserved for " + q.date + ", " + q.start + "-" + q.end + ".", true);
    } else {
      showMessage(res.data.error || "Reservation failed.", false);
    }
    closePanel();
    renderAll();
  }).catch(serverDown);
}

function cancelBooking(id) {
  var isAdmin = Auth.user && Auth.user.role === "admin";
  if (!confirm(isAdmin ? "Remove this entry from the schedule?" : "Cancel this reservation?")) return;
  api("DELETE", "/api/bookings/" + id).then(function (res) {
    showMessage(res.ok ? (isAdmin ? "Entry removed." : "Reservation cancelled.") : (res.data.error || "Could not remove."), res.ok);
    if (res.ok && window.adminEditingId == id) window.adminResetForm();
    renderAll();
  }).catch(serverDown);
}

/* ----- events ----- */
document.getElementById("checkBtn").addEventListener("click", function () {
  closePanel();
  checkRooms();
});

["date", "start", "end", "capacity"].forEach(function (id) {
  document.getElementById(id).addEventListener("change", function () {
    closePanel();
    onInputChange();
  });
});

// buttons inside the table / list are created by js, so listen on the parent
document.getElementById("roomTable").addEventListener("click", function (e) {
  var btn = e.target.closest("[data-book]");
  if (btn) openPanel(btn.getAttribute("data-book"));
});
document.getElementById("bookingList").addEventListener("click", function (e) {
  var btn = e.target.closest("[data-cancel]");
  if (btn) cancelBooking(btn.getAttribute("data-cancel"));
});
document.getElementById("confirmBtn").addEventListener("click", confirmBooking);
document.getElementById("cancelBtn").addEventListener("click", closePanel);

/* ----- start ----- */
startPage();
