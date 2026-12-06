/* Student page: view only. Students can check rooms and see reservations,
   but cannot reserve or cancel (the server also blocks it). */
canReserve = false;

document.getElementById("checkBtn").addEventListener("click", checkRooms);

["date", "start", "end", "capacity"].forEach(function (id) {
  document.getElementById(id).addEventListener("change", onInputChange);
});

/* ----- start ----- */
startPage();
