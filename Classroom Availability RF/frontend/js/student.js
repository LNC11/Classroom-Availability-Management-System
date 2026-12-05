/* Student page: view only. Students can check rooms and see bookings,
   but cannot book or cancel (the server also blocks it). */
canBook = false;

document.getElementById("checkBtn").addEventListener("click", checkRooms);

["date", "start", "end", "capacity"].forEach(function (id) {
  document.getElementById(id).addEventListener("change", onInputChange);
});

/* ----- start ----- */
startPage();
