canReserve = false;

document.getElementById("checkBtn").addEventListener("click", checkRooms);

["date", "start", "end", "capacity"].forEach(function (id) {
  document.getElementById(id).addEventListener("change", onInputChange);
});

startPage();
