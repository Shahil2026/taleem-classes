// Taleem Classes v1.8 — extra student functions:
// test history/analysis, profile edit, dark mode, certificate, wishlist, share.
"use strict";

// ---------- Dark mode ----------
function applyDarkMode() {
  document.documentElement.classList.toggle("tc-dark", localStorage.getItem("tc_dark") === "1");
}
function toggleDarkMode() {
  const on = localStorage.getItem("tc_dark") === "1";
  if (on) localStorage.removeItem("tc_dark"); else localStorage.setItem("tc_dark", "1");
  applyDarkMode();
  toast(on ? "☀️ Light mode chalu ho gaya" : "🌙 Dark mode chalu ho gaya");
  if (typeof curScreen !== "undefined" && curScreen === "profile") renderProfile();
}
applyDarkMode();

// ---------- Wishlist (pasandeeda course) ----------
function wishlist() {
  try { return JSON.parse(localStorage.getItem("tc_wishlist") || "[]"); } catch (e) { return []; }
}
function toggleWishlist(cid, btn) {
  let list = wishlist();
  const has = list.includes(cid);
  list = has ? list.filter(x => x !== cid) : [...list, cid];
  try { localStorage.setItem("tc_wishlist", JSON.stringify(list)); } catch (e) {}
  if (btn) btn.textContent = has ? "🤍 Wishlist me Dalo" : "❤️ Wishlist me hai";
  toast(has ? "Wishlist se hat gaya" : "❤️ Wishlist me jud gaya — Profile › Bookmarks me dikhega");
}

// ---------- Course share ----------
async function shareCourse(cid) {
  const c = courseById(cid); if (!c) return;
  const text = "🎓 " + c.title + " — Taleem Classes app par padho!\n" + location.origin + location.pathname;
  try {
    if (navigator.share) { await navigator.share({ title: c.title, text }); return; }
  } catch (e) { if (e && e.name === "AbortError") return; }
  try {
    await navigator.clipboard.writeText(text);
    toast("🔗 Course ka link copy ho gaya — WhatsApp par bhej do");
  } catch (e) {
    location.href = "https://wa.me/?text=" + encodeURIComponent(text);
  }
}

// ---------- Test history aur analysis ----------
function attemptLabel(a) {
  const cid = String(a.courseId);
  if (cid.startsWith("daily:")) return "🔥 Daily Practice (" + cid.slice(6) + ")";
  if (cid.startsWith("affairs:")) return "📰 Current Affairs Quiz";
  const c = courseById(cid);
  const name = c ? c.title : "Course Test";
  if (a.mock !== undefined && a.mock !== null) {
    const m = c && c.lessons[a.mock];
    return "📝 " + name + (m ? " — " + m.t : " — Mock Test");
  }
  return "📝 " + name + " — Course Test";
}
function showTestHistory() {
  if (!me) return ensureLogin(() => showTestHistory());
  const mine = DB.quizAttempts.filter(a => a.mobile === me.mobile)
    .sort((x, y) => y.at - x.at);
  if (!mine.length) {
    openModal(`<h3>📊 Meri Test History</h3>
    <div class="empty"><span class="big">📊</span>Abhi koi test nahi diya hai.<br>Mock test ya daily practice do — tumhara result aur analysis yahan dikhega.</div>
    <button class="btn btn-primary mt" onclick="closeModal();showScreen('tests')">📝 Test Do</button>`);
    return;
  }
  const totalTests = mine.length;
  const avgPct = Math.round(mine.reduce((s, a) =>
    s + (a.total ? Math.max(0, (a.correct !== undefined ? a.correct : a.score)) / a.total * 100 : 0), 0) / totalTests);
  const best = mine.reduce((b, a) => {
    const pct = a.total ? Math.max(0, (a.correct !== undefined ? a.correct : a.score)) / a.total : 0;
    return pct > b.pct ? { pct, a } : b;
  }, { pct: -1, a: null });
  // Galti-copy: mock tests ke galat sawal
  const wrongs = [];
  mine.filter(a => a.mock !== undefined && a.mock !== null && Array.isArray(a.answers)).forEach(a => {
    const c = courseById(a.courseId);
    const m = c && c.lessons[a.mock];
    if (!m) return;
    (m.questions || []).forEach((q, i) => {
      if (a.answers[i] !== -1 && a.answers[i] !== undefined && a.answers[i] !== q.answer)
        wrongs.push({ q, course: c.title });
    });
  });
  openModal(`<h3>📊 Meri Test History</h3>
  <div class="detail-stats">
    <div class="dstat"><b>${totalTests}</b><span>Test Diye</span></div>
    <div class="dstat"><b>${avgPct}%</b><span>Ausat Score</span></div>
    <div class="dstat"><b>${Math.round(best.pct * 100)}%</b><span>Sabse Achha</span></div>
    <div class="dstat"><b>⭐ ${pointsOf(me.mobile)}</b><span>Points</span></div>
  </div>
  <div class="sec-head"><h3>🕘 Pichhle Results</h3></div>
  ${mine.slice(0, 20).map(a => `<div class="row-card" style="margin-bottom:9px">
    <b>${esc(attemptLabel(a))}</b>
    <div class="meta">Score: <b>${a.score}/${a.total}</b>${a.accuracy !== undefined ? ` • 🎯 Accuracy ${a.accuracy}%` : ""}${a.wrong !== undefined ? ` • ❌ ${a.wrong} galat` : ""}<br>${fmtDT(a.at)}</div>
  </div>`).join("")}
  ${wrongs.length ? `<div class="sec-head"><h3>📕 Galti-Copy (${wrongs.length} galat sawal)</h3></div>
  <p class="meta">Ye sawal mock test me galat hue the — inhe dobara padho, exam me yahi kaam aayenge.</p>
  ${wrongs.slice(0, 30).map((w, i) => `<div class="row-card" style="margin-bottom:9px">
    <b>${i + 1}. ${esc(w.q.q)}</b>
    <div class="meta mt">✔️ Sahi jawab: <b>${"ABCD"[w.q.answer]}. ${esc(w.q.options[w.q.answer])}</b>${w.q.exp ? `<br>💡 ${esc(w.q.exp)}` : ""}<br>📚 ${esc(w.course)}</div>
  </div>`).join("")}` : ""}
  <button class="btn btn-ghost mt" onclick="closeModal()">Band Karo</button>`);
}

// ---------- Profile edit ----------
function editProfile() {
  if (!me) return ensureLogin(() => editProfile());
  openModal(`<h3>✏️ Profile Edit Karo</h3>
  <label>Tumhara Naam</label>
  <input id="epName" value="${esc(me.name)}" placeholder="Apna naam likho">
  <label>Mobile Number</label>
  <input value="${esc(me.mobile || "")}" disabled>
  <p class="meta">Mobile number course aur payment se juda hai, isliye yahan se nahi badlega. Badalna ho to coaching se sampark karo.</p>
  ${me.email ? `<label>Email</label><input value="${esc(me.email)}" disabled>` : ""}
  <button class="btn btn-primary mt" onclick="saveProfileEdit()">💾 Save Karo</button>
  <button class="btn btn-ghost mt" onclick="closeModal();newPasswordModal()">🔑 Password Badlo</button>`);
}
function saveProfileEdit() {
  const name = $("#epName").value.trim();
  if (name.length < 2) return toast("Apna naam likho");
  me.name = name;
  localStorage.setItem("tc_me", JSON.stringify(me));
  const st = DB.students.find(s => s.mobile === me.mobile);
  if (st) { st.name = name; pushStudent(st); }
  if (DB.settings.studentAccounts && DB.settings.studentAccounts[me.mobile]) {
    DB.settings.studentAccounts[me.mobile].name = name;
    pushSettingKey("studentAccounts", JSON.stringify(DB.settings.studentAccounts));
  }
  saveDB(); closeModal(); toast("✅ Profile save ho gaya");
  if (curScreen === "profile") renderProfile();
}

// ---------- Course certificate ----------
function downloadCertificate() {
  if (!me) return ensureLogin(() => downloadCertificate());
  const done = DB.enrollments
    .filter(e => e.mobile === me.mobile && e.status === "approved")
    .map(e => courseById(e.courseId))
    .filter(c => c && !isTestSeries(c) && c.lessons.length && progressPct(c.id) >= 100);
  if (!done.length) {
    openModal(`<h3>🏆 Course Certificate</h3>
    <div class="empty"><span class="big">🏆</span>Certificate tab milega jab kisi course ke saare lesson pure ho jayenge.<br>Padhai jaari rakho — tum kar sakte ho!</div>
    <button class="btn btn-primary mt" onclick="closeModal();showScreen('mycourses')">🎒 My Courses Dekho</button>`);
    return;
  }
  openModal(`<h3>🏆 Course Certificate</h3>
  <p class="meta">Tumne ye course pure kar liye hain — certificate download karo:</p>
  ${done.map(c => `<button class="btn btn-mint mt" onclick="makeCertificate('${c.id}')">🏆 ${esc(c.title)}</button>`).join("")}
  <button class="btn btn-ghost mt" onclick="closeModal()">Band Karo</button>`);
}
function makeCertificate(cid) {
  const c = courseById(cid); if (!c || !me) return;
  const cv = document.createElement("canvas");
  cv.width = 1200; cv.height = 850;
  const x = cv.getContext("2d");
  x.fillStyle = "#faf6ec"; x.fillRect(0, 0, 1200, 850);
  x.strokeStyle = "#12275a"; x.lineWidth = 10; x.strokeRect(35, 35, 1130, 780);
  x.strokeStyle = "#f0a81c"; x.lineWidth = 4; x.strokeRect(60, 60, 1080, 730);
  x.textAlign = "center";
  x.fillStyle = "#12275a";
  x.font = "bold 44px Georgia, serif";
  x.fillText("🎓 Taleem Classes", 600, 165);
  x.font = "30px Georgia, serif"; x.fillStyle = "#6b7494";
  x.fillText("Certificate of Completion", 600, 225);
  x.font = "26px Georgia, serif";
  x.fillText("Ye certificate garv ke saath diya jata hai", 600, 310);
  x.fillStyle = "#12275a"; x.font = "bold 56px Georgia, serif";
  x.fillText(me.name, 600, 395);
  x.fillStyle = "#6b7494"; x.font = "26px Georgia, serif";
  x.fillText("inhone safalta se pura kiya:", 600, 465);
  x.fillStyle = "#a66a00"; x.font = "bold 40px Georgia, serif";
  const title = c.title.length > 46 ? c.title.slice(0, 46) + "…" : c.title;
  x.fillText(title, 600, 535);
  x.fillStyle = "#6b7494"; x.font = "24px Georgia, serif";
  x.fillText("Tarikh: " + new Date().toLocaleDateString("hi-IN"), 600, 640);
  x.fillText("⭐ " + pointsOf(me.mobile) + " points  •  🔥 " + myStreak() + " din streak", 600, 690);
  const a = document.createElement("a");
  a.href = cv.toDataURL("image/png");
  a.download = "Taleem-Certificate.png";
  document.body.appendChild(a); a.click(); a.remove();
  toast("🏆 Certificate download ho gaya!");
}
