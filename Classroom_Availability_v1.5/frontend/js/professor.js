/* Professor / admin page: can check rooms, reserve and cancel reservations */
canReserve = true;

var pendingRoom = null;   // room being reserved right now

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
  document.getElementById("reserveRoom").textContent = pendingRoom.name;
  document.getElementById("reserveWhen").textContent = "(" + q.date + ", " + q.start + "-" + q.end + ")";
  document.getElementById("reservePanel").classList.remove("hidden");
  document.getElementById("reservePurpose").focus();
}

function closePanel() {
  pendingRoom = null;
  document.getElementById("reservePanel").classList.add("hidden");
  document.getElementById("reservePurpose").value = "";
}

function confirmReservation() {
  if (!pendingRoom) return;
  var q = getInputs();
  var purpose = document.getElementById("reservePurpose").value.trim();
  var roomName = pendingRoom.name;

  // the server saves it in the database and checks that the room is still free
  api("POST", "/api/reservations", {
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

function cancelReservation(id) {
  var isAdmin = Auth.user && Auth.user.role === "admin";
  if (!confirm(isAdmin ? "Remove this entry from the schedule?" : "Cancel this reservation?")) return;
  api("DELETE", "/api/reservations/" + id).then(function (res) {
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
  var btn = e.target.closest("[data-reserve]");
  if (btn) openPanel(btn.getAttribute("data-reserve"));
});
document.getElementById("reservationList").addEventListener("click", function (e) {
  var btn = e.target.closest("[data-cancel]");
  if (btn) cancelReservation(btn.getAttribute("data-cancel"));
});
document.getElementById("confirmBtn").addEventListener("click", confirmReservation);
document.getElementById("cancelBtn").addEventListener("click", closePanel);

/* ----- start ----- */
startPage();
