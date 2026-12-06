/* Shared code for the classroom pages (student and professor/admin).
   The rooms and reservations come from the database through the API.
   Each page sets canReserve before using these functions:
   professor.js -> canReserve = true (professors and admins can reserve),
   student.js   -> canReserve = false (students can only view) */

var rooms = [];          // [{ id, name, capacity }]
var reservations = [];       // reservations of the selected date
var searched = false;    // true after the first search
var canReserve = false;     // professors/admins can reserve, students only view
var statusFilter = "all"; // all, free or taken (set by the status chips)

/* ---------- small helper functions ---------- */

function pad(n) {
  return n < 10 ? "0" + n : "" + n;
}

// returns date like 2026-11-24
function dateToString(d) {
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

// "09:30" -> 570 minutes, easier to compare
function toMinutes(time) {
  var parts = time.split(":");
  return Number(parts[0]) * 60 + Number(parts[1]);
}

// two time ranges overlap if each one starts before the other ends
function isOverlap(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

// stops users from putting html in their name/purpose
function escapeHtml(text) {
  var div = document.createElement("div");
  div.textContent = String(text);
  return div.innerHTML;
}

// escapes the text and wraps the part that matches the search in <mark>
function highlight(text, term) {
  text = String(text);
  if (term === "") return escapeHtml(text);
  var at = text.toLowerCase().indexOf(term);
  if (at === -1) return escapeHtml(text);
  return escapeHtml(text.slice(0, at)) +
    "<mark>" + escapeHtml(text.slice(at, at + term.length)) + "</mark>" +
    escapeHtml(text.slice(at + term.length));
}

function byStartTime(a, b) {
  return toMinutes(a.start) - toMinutes(b.start);
}

function showMessage(text, isGood) {
  var msg = document.getElementById("message");
  msg.textContent = text;
  msg.className = isGood ? "good" : "bad";
}

function serverDown() {
  showMessage("Cannot reach the server. Is server.py running?", false);
}

/* ---------- data from the database ---------- */

function loadRooms() {
  return api("GET", "/api/rooms").then(function (res) {
    if (res.ok) {
      rooms = res.data;
    }
  });
}

// gets the reservations of the chosen date
function loadReservations() {
  var date = document.getElementById("date").value;
  if (date === "") {
    reservations = [];
    return Promise.resolve();
  }
  return api("GET", "/api/reservations?date=" + encodeURIComponent(date)).then(function (res) {
    if (res.ok) {
      reservations = res.data;
    }
  });
}

/* ---------- form input ---------- */

function getInputs() {
  return {
    date: document.getElementById("date").value,
    start: document.getElementById("start").value,
    end: document.getElementById("end").value,
    capacity: Number(document.getElementById("capacity").value)
  };
}

// returns an error text, or "" if everything is ok
function validateInputs(q) {
  if (q.date === "" || q.start === "" || q.end === "") {
    return "Please select a date, start time and end time.";
  }
  if (toMinutes(q.end) <= toMinutes(q.start)) {
    return "End time must be after the start time.";
  }
  return "";
}

// default = today, next full hour
function setDefaultInputs() {
  var now = new Date();
  var hour = Math.min(now.getHours() + 1, 21);
  var dateInput = document.getElementById("date");
  dateInput.value = dateToString(now);
  dateInput.min = dateToString(now);
  document.getElementById("start").value = pad(hour) + ":00";
  document.getElementById("end").value = pad(hour + 1) + ":00";
}

/* ---------- search / filter / sort ---------- */

function getRoomFilters() {
  return {
    text: document.getElementById("roomSearch").value.trim().toLowerCase(),
    status: statusFilter,
    sort: document.getElementById("sortSelect").value
  };
}

function compareRooms(a, b, sort) {
  var byName = a.room.name.localeCompare(b.room.name, undefined, { numeric: true });
  if (sort === "cap-desc") return (b.room.capacity - a.room.capacity) || byName;
  if (sort === "cap-asc") return (a.room.capacity - b.room.capacity) || byName;
  if (sort === "free") return ((a.clash ? 1 : 0) - (b.clash ? 1 : 0)) || byName;
  return byName;
}

// highlights the active chip and shows how many rooms are in each group
function updateChips(counts) {
  var chips = document.querySelectorAll("#statusChips .chip");
  for (var i = 0; i < chips.length; i++) {
    var status = chips[i].getAttribute("data-status");
    chips[i].classList.toggle("active", status === statusFilter);
    chips[i].setAttribute("aria-pressed", status === statusFilter ? "true" : "false");
    chips[i].querySelector(".chip-count").textContent = counts[status];
  }
}

/* ---------- showing the results ---------- */

function renderRooms() {
  var q = getInputs();
  var f = getRoomFilters();
  var grid = document.getElementById("roomTable");
  var start = toMinutes(q.start);
  var end = toMinutes(q.end);
  var entries = [];

  // 1) work out the status of every room that matches capacity + search text
  for (var i = 0; i < rooms.length; i++) {
    var room = rooms[i];
    if (room.capacity < q.capacity) continue;
    if (f.text !== "" && room.name.toLowerCase().indexOf(f.text) === -1) continue;

    var roomReservations = reservations
      .filter(function (b) { return b.room === room.name; })
      .sort(byStartTime);

    var clash = null;   // reservation that overlaps the chosen time
    var next = null;    // next reservation after the chosen time
    for (var j = 0; j < roomReservations.length; j++) {
      var b = roomReservations[j];
      if (!clash && isOverlap(start, end, toMinutes(b.start), toMinutes(b.end))) {
        clash = b;
      }
      if (!next && toMinutes(b.start) >= end) {
        next = b;
      }
    }
    entries.push({ room: room, clash: clash, next: next });
  }

  // 2) counts for the chips, then apply the status filter and the sort
  var counts = { all: entries.length, free: 0, taken: 0 };
  entries.forEach(function (e) { counts[e.clash ? "taken" : "free"]++; });
  updateChips(counts);

  var shown = entries.filter(function (e) {
    if (f.status === "free") return !e.clash;
    if (f.status === "taken") return !!e.clash;
    return true;
  });
  shown.sort(function (a, b) { return compareRooms(a, b, f.sort); });

  // 3) draw the cards
  grid.innerHTML = "";
  if (shown.length === 0) {
    grid.innerHTML = '<div class="empty-state">No rooms match your search or filters.</div>';
  }
  shown.forEach(function (e) {
    var card = document.createElement("article");
    var free = !e.clash;
    var statusText = free
      ? (e.next ? "Free until " + e.next.start : "Free for the rest of the day")
      : "Occupied " + e.clash.start + "-" + e.clash.end;
    var action = (free && canReserve)
      ? '<button class="reserve-btn" data-reserve="' + e.room.id + '">Reserve this room</button>'
      : "";
    card.className = "room-card " + (free ? "free" : "taken");
    card.innerHTML =
      '<div class="room-top">' +
        "<h3>" + highlight(e.room.name, f.text) + "</h3>" +
        '<span class="badge ' + (free ? "free" : "taken") + '">' + (free ? "Available" : "Occupied") + "</span>" +
      "</div>" +
      '<p class="room-meta">Capacity: ' + e.room.capacity + " seats</p>" +
      '<p class="room-status">' + escapeHtml(statusText) + "</p>" +
      action;
    grid.appendChild(card);
  });

  document.getElementById("summary").textContent =
    counts.free + " of " + counts.all + " rooms free, " + q.start + "-" + q.end;
}

function renderReservations() {
  var date = document.getElementById("date").value;
  var list = document.getElementById("reservationList");
  var term = document.getElementById("reservationSearch").value.trim().toLowerCase();
  document.getElementById("reservationsDate").textContent = date || "selected date";
  list.innerHTML = "";

  if (date === "") {
    list.innerHTML = '<li class="empty">Choose a date to see its reservations.</li>';
    return;
  }
  if (reservations.length === 0) {
    list.innerHTML = '<li class="empty">No reservations on this date.</li>';
    return;
  }

  // search box: matches room, name, purpose or time
  var shown = reservations.filter(function (b) {
    if (term === "") return true;
    var text = (b.room + " " + b.name + " " + b.purpose + " " + b.start + " " + b.end).toLowerCase();
    return text.indexOf(term) !== -1;
  });
  if (shown.length === 0) {
    list.innerHTML = '<li class="empty">No reservations match your search.</li>';
    return;
  }

  var isAdmin = Auth.user && Auth.user.role === "admin";
  for (var i = 0; i < shown.length; i++) {
    var b = shown[i];
    var li = document.createElement("li");
    var details = highlight(b.name, term) + (b.purpose ? " - " + highlight(b.purpose, term) : "");
    // professors cancel their own reservations; admins can edit or remove any (the server checks this too)
    var actions = "";
    if (canReserve && isAdmin) {
      actions =
        '<div class="b-actions">' +
          '<button class="edit-link" data-edit="' + b.id + '">Edit</button>' +
          '<button class="cancel-link" data-cancel="' + b.id + '">Remove</button>' +
        "</div>";
    } else if (canReserve && b.mine) {
      actions = '<div class="b-actions"><button class="cancel-link" data-cancel="' + b.id + '">Cancel reservation</button></div>';
    }
    li.innerHTML =
      '<div class="b-time">' + b.start + "<br>" + b.end + "</div>" +
      '<div class="b-body">' +
        '<p class="room-name">' + highlight(b.room, term) + "</p>" +
        '<p class="details">' + details + "</p>" +
      "</div>" + actions;
    list.appendChild(li);
  }
}

// get the newest data from the database and redraw everything
function renderAll() {
  return loadReservations().then(function () {
    renderReservations();
    if (searched) {
      renderRooms();
    }
  }).catch(serverDown);
}

// runs when the Check button is pressed
function checkRooms() {
  var error = validateInputs(getInputs());
  if (error !== "") {
    showMessage(error, false);
    return;
  }
  showMessage("", true);
  searched = true;
  renderAll();
}

// when date/time/capacity changes
function onInputChange() {
  if (validateInputs(getInputs()) === "") {
    searched = true;
    renderAll();
  } else {
    // times are not valid yet, only update the list for the date
    loadReservations().then(renderReservations).catch(serverDown);
  }
}

/* ---------- search box, status chips, sort, clear ---------- */

function redrawRooms() {
  if (searched && validateInputs(getInputs()) === "") {
    renderRooms();
  }
}

function setupFilters() {
  document.getElementById("roomSearch").addEventListener("input", redrawRooms);
  document.getElementById("sortSelect").addEventListener("change", redrawRooms);
  document.getElementById("reservationSearch").addEventListener("input", renderReservations);

  document.getElementById("statusChips").addEventListener("click", function (e) {
    var chip = e.target.closest("[data-status]");
    if (!chip) return;
    statusFilter = chip.getAttribute("data-status");
    redrawRooms();
  });

  document.getElementById("clearFilters").addEventListener("click", function () {
    document.getElementById("roomSearch").value = "";
    document.getElementById("reservationSearch").value = "";
    document.getElementById("sortSelect").value = "name";
    statusFilter = "all";
    redrawRooms();
    renderReservations();
  });
}

// first load of the page: search right away with the default date and time
function startPage() {
  setDefaultInputs();
  setupFilters();
  searched = validateInputs(getInputs()) === "";
  loadRooms().then(renderAll).catch(serverDown);
}
