// User App — Investment System
// লগইন: মোবাইল নম্বর + পাসওয়ার্ড। ভেতরে Firebase Email/Password auth ব্যবহার হয়,
// মোবাইল নম্বরকে <phone>@investment.local ইমেইলে রূপান্তর করে (README দেখুন)।
"use strict";
const $ = id => document.getElementById(id);
const MIN_WITHDRAW = 100;
let currentUser = null, profile = null, isSignup = false, unsubs = [];
let myInvestments = [], myClaimRequests = [], historyCache = { deposits: [], withdrawals: [], investments: [], profits: [] };
let activeHist = "deposits";
let myNotices = [], readNoticeIds = new Set();
let welcomeSettings = null, welcomeRequest = null;
let paymentSettings = null, depStep = 1;
let myCheckins = [], myRedeems = [], myMessages = [];
let planDocs = [], planSeats = {};

function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 3200); }
function taka(n) { return "৳" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 }); }
function normalizePhone(phone) {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.startsWith("880")) d = "0" + d.slice(3); // +8801... -> 01...
  return d;
}
function phoneToEmail(phone) { return normalizePhone(phone) + "@investment.local"; }
function fmtDate(ts) { return ts && ts.toDate ? ts.toDate().toLocaleString("bn-BD") : "—"; }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function makeRefCode() { return "INV-" + Math.random().toString(36).slice(2, 8).toUpperCase(); }

// ---------- Theme ----------
$("themeBtn").onclick = () => {
  const dark = document.body.classList.toggle("dark");
  localStorage.setItem("theme", dark ? "dark" : "light");
  $("themeBtn").textContent = dark ? "☀️ লাইট" : "🌙 ডার্ক";
};
if (localStorage.getItem("theme") === "dark") $("themeBtn").click();

// ---------- Tabs ----------
document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => {
  document.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("active", x === b));
  ["dashboard","plans","deposit","withdraw","referral","history","notices","support","profile"]
    .forEach(t => $("tab-" + t).classList.toggle("hidden", t !== b.dataset.tab));
  if (b.dataset.tab === "notices") markNoticesRead();
  if (b.dataset.tab === "dashboard") renderDashboard();
});
document.querySelectorAll("[data-hist]").forEach(b => b.onclick = () => {
  document.querySelectorAll("[data-hist]").forEach(x => x.classList.toggle("active", x === b));
  activeHist = b.dataset.hist; renderHistory();
});

// ---------- Auth ----------
$("toggleAuth").onclick = e => {
  e.preventDefault(); isSignup = !isSignup;
  $("authTitle").textContent = isSignup ? "সাইনআপ" : "লগইন";
  $("authBtn").textContent = isSignup ? "অ্যাকাউন্ট খুলুন" : "লগইন";
  $("nameField").classList.toggle("hidden", !isSignup);
  $("refField").classList.toggle("hidden", !isSignup);
  $("toggleAuth").textContent = isSignup ? "অ্যাকাউন্ট আছে? লগইন করুন" : "অ্যাকাউন্ট নেই? সাইনআপ করুন";
};

// রেফারেল লিংক (?ref=INV-XXXXXX) দিয়ে এলে সাইনআপ ফর্মে কোড বসিয়ে দেওয়া
(function () {
  const ref = (new URLSearchParams(location.search).get("ref") || "").trim().toUpperCase();
  if (/^INV-[A-Z0-9]{6}$/.test(ref)) {
    if (!isSignup) $("toggleAuth").click();
    $("refInput").value = ref;
  }
})();

$("authBtn").onclick = async () => {
  const phone = normalizePhone($("phoneInput").value), pass = $("passwordInput").value;
  $("authError").textContent = "";
  if (!/^01\d{9}$/.test(phone)) { $("authError").textContent = "সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (01 দিয়ে শুরু)।"; return; }
  if (pass.length < 6) { $("authError").textContent = "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।"; return; }
  $("authBtn").disabled = true;
  try {
    if (isSignup) {
      const name = $("nameInput").value.trim() || "User";
      const refCodeInput = $("refInput").value.trim().toUpperCase();
      const cred = await auth.createUserWithEmailAndPassword(phoneToEmail(phone), pass);
      // রেফারার খোঁজা (কোড থাকলে)
      let referredBy = null;
      if (refCodeInput) {
        const refDoc = await db.collection("referralCodes").doc(refCodeInput).get();
        if (refDoc.exists && refDoc.data().uid !== cred.user.uid) referredBy = refDoc.data().uid;
      }
      // রেফারেল কোড অন্যের সঙ্গে মিলে গেলে নতুন কোড নিয়ে আবার চেষ্টা;
      // প্রোফাইল ও কোড → UID ম্যাপিং একই transaction-এ তৈরি হয়,
      // যাতে অন্যের প্রোফাইল না পড়েই রেফারার খোঁজা যায়।
      let created = false;
      for (let attempt = 0; attempt < 5 && !created; attempt++) {
        const myCode = makeRefCode();
        try {
          await db.runTransaction(async tx => {
            const codeRef = db.collection("referralCodes").doc(myCode);
            const codeDoc = await tx.get(codeRef);
            if (codeDoc.exists) throw new Error("code-collision");
            tx.set(db.collection("users").doc(cred.user.uid), {
              name, phone, balance: 0, totalInvested: 0, totalProfit: 0,
              referralCode: myCode, referredBy, status: "active",
              createdAt: firebase.firestore.FieldValue.serverTimestamp()
            });
            tx.set(codeRef, { uid: cred.user.uid });
          });
          created = true;
        } catch (e) { if (e.message !== "code-collision") throw e; }
      }
      if (!created) throw new Error("রেফারেল কোড তৈরি করা যায়নি, আবার চেষ্টা করুন।");
      toast("অ্যাকাউন্ট তৈরি হয়েছে!");
    } else {
      await auth.signInWithEmailAndPassword(phoneToEmail(phone), pass);
    }
  } catch (err) {
    const map = {
      "auth/email-already-in-use": "এই নম্বরে আগেই অ্যাকাউন্ট আছে। লগইন করুন।",
      "auth/invalid-credential": "নম্বর বা পাসওয়ার্ড ভুল।",
      "auth/user-not-found": "এই নম্বরে অ্যাকাউন্ট নেই। সাইনআপ করুন।",
      "auth/wrong-password": "পাসওয়ার্ড ভুল।",
      "auth/too-many-requests": "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।"
    };
    $("authError").textContent = map[err.code] || ("সমস্যা হয়েছে: " + err.message);
  } finally { $("authBtn").disabled = false; }
};
$("logoutBtn").onclick = () => auth.signOut();

auth.onAuthStateChanged(user => {
  unsubs.forEach(u => u()); unsubs = [];
  currentUser = user;
  $("authView").classList.toggle("hidden", !!user);
  $("appView").classList.toggle("hidden", !user);
  $("logoutBtn").classList.toggle("hidden", !user);
  if (user) startListeners(user.uid);
});

// সাইনআপে auth অ্যাকাউন্ট তৈরি হলেও প্রোফাইল তৈরি ব্যর্থ হলে ইউজার আটকে
// যেতেন। লগইনের পর প্রোফাইল না থাকলে এখানে তৈরি করে দেওয়া হয়।
let ensuringProfile = false;
async function ensureProfile(uid) {
  if (ensuringProfile || !currentUser || currentUser.uid !== uid) return;
  ensuringProfile = true;
  try {
    const phone = normalizePhone((currentUser.email || "").split("@")[0]);
    for (let attempt = 0; attempt < 5; attempt++) {
      const myCode = makeRefCode();
      try {
        await db.runTransaction(async tx => {
          const codeRef = db.collection("referralCodes").doc(myCode);
          if ((await tx.get(codeRef)).exists) throw new Error("code-collision");
          if ((await tx.get(db.collection("users").doc(uid))).exists) return;
          tx.set(db.collection("users").doc(uid), {
            name: "User", phone, balance: 0, totalInvested: 0, totalProfit: 0,
            referralCode: myCode, referredBy: null, status: "active",
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
          tx.set(codeRef, { uid });
        });
        return;
      } catch (e) { if (e.message !== "code-collision") throw e; }
    }
  } catch (e) { toast("প্রোফাইল তৈরি হয়নি: " + e.message); }
  finally { ensuringProfile = false; }
}

// ---------- Real-time listeners ----------
function startListeners(uid) {
  unsubs.push(db.collection("users").doc(uid).onSnapshot(doc => {
    profile = doc.data();
    if (!profile) { ensureProfile(uid); return; }
    if (profile.status === "blocked") toast("⚠️ আপনার অ্যাকাউন্ট ব্লক করা হয়েছে। অ্যাডমিনের সঙ্গে যোগাযোগ করুন।");
    renderProfile(); renderDashboard(); renderCheckin();
  }, err => { console.warn("profile", err.message); toast("প্রোফাইল লোড হয়নি: " + err.message); }));
  unsubs.push(db.collection("plans").orderBy("createdAt", "desc").onSnapshot(s => {
    planDocs = s.docs; renderPlans();
  }, err => console.warn("plans", err.message)));
  // প্ল্যানের সিট কাউন্টার (সব প্ল্যানের, শুধু সংখ্যা)
  unsubs.push(db.collection("planSeats").onSnapshot(s => {
    planSeats = {}; s.docs.forEach(d => planSeats[d.id] = d.data().count || 0);
    renderPlans();
  }, err => console.warn("planSeats", err.message)));
  // ওয়েলকাম বোনাস: সেটিংস + নিজের অনুরোধ (ডকুমেন্ট ID = uid)
  unsubs.push(db.collection("settings").doc("welcomeBonus").onSnapshot(doc => {
    welcomeSettings = doc.exists ? doc.data() : null; renderWelcome();
  }, err => console.warn("settings", err.message)));
  // ডিপোজিটের বিকাশ নম্বর (অ্যাডমিন সেট করেন)
  unsubs.push(db.collection("settings").doc("payment").onSnapshot(doc => {
    paymentSettings = doc.exists ? doc.data() : null; renderDepositStep();
  }, err => console.warn("settings/payment", err.message)));
  unsubs.push(db.collection("welcomeBonusRequests").doc(uid).onSnapshot(doc => {
    welcomeRequest = doc.exists ? doc.data() : null; renderWelcome();
  }, err => console.warn("welcomeBonusRequests", err.message)));
  // চেক-ইন ও পয়েন্ট রিডিম
  unsubs.push(db.collection("checkins").where("uid", "==", uid).onSnapshot(s => {
    myCheckins = s.docs.map(d => d.data()); renderCheckin();
  }, err => console.warn("checkins", err.message)));
  unsubs.push(db.collection("pointsRedeemRequests").where("userId", "==", uid).onSnapshot(s => {
    myRedeems = s.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    renderCheckin();
  }, err => console.warn("pointsRedeemRequests", err.message)));
  // সাপোর্ট চ্যাট: নিজের থ্রেড, ক্লায়েন্টে সাজানো (composite index লাগবে না)
  unsubs.push(db.collection("messages").where("userId", "==", uid).onSnapshot(s => {
    myMessages = s.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
    renderChat();
  }, err => console.warn("messages", err.message)));
  // where + orderBy একসঙ্গে composite index লাগে, যা ডিপ্লয় করা হয়নি;
  // তাই শুধু where দিয়ে এনে ক্লায়েন্টে তারিখ অনুযায়ী সাজানো হয়।
  const ts = v => v && v.toMillis ? v.toMillis() : 0;
  const sorted = docs => docs.map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => ts(b.createdAt) - ts(a.createdAt));
  const watch = (col, key) => unsubs.push(
    db.collection(col).where("userId", "==", uid)
      .onSnapshot(s => { historyCache[key] = sorted(s.docs); renderHistory(); renderDashboard(); },
        err => console.warn(col, err.message)));
  watch("deposits", "deposits"); watch("withdrawals", "withdrawals");
  unsubs.push(db.collection("investments").where("userId", "==", uid)
    .onSnapshot(s => {
      myInvestments = sorted(s.docs);
      historyCache.investments = myInvestments; renderHistory(); renderDashboard();
    }, err => console.warn("investments", err.message)));
  unsubs.push(db.collection("claimRequests").where("userId", "==", uid)
    .onSnapshot(s => { myClaimRequests = sorted(s.docs); renderClaimRequests(); },
      err => console.warn("claimRequests", err.message)));
  unsubs.push(db.collection("profits").where("userId", "==", uid)
    .onSnapshot(s => { historyCache.profits = sorted(s.docs); renderHistory(); },
      err => console.warn("profits", err.message)));
  unsubs.push(db.collection("referrals").where("referrerId", "==", uid)
    .onSnapshot(s => renderReferrals(sorted(s.docs).map(r => ({ data: () => r }))),
      err => console.warn("referrals", err.message)));
  // নোটিফিকেশন: নিজের + সবার জন্য (userId == "all")
  unsubs.push(db.collection("notifications").where("userId", "in", [uid, "all"])
    .onSnapshot(s => { myNotices = sorted(s.docs).slice(0, 50); renderNotices(); },
      err => { console.warn("notifications", err.message); toast("নোটিফিকেশন লোড হয়নি: " + err.message); }));
  // পড়া নোটিফিকেশনের রেকর্ড (ব্যাজের জন্য)
  unsubs.push(db.collection("readReceipts").where("uid", "==", uid)
    .onSnapshot(s => {
      readNoticeIds = new Set(s.docs.map(d => d.data().notificationId));
      renderNotices();
    }, err => console.warn("readReceipts", err.message)));
}

function renderProfile() {
  $("pName").textContent = profile.name || "—";
  $("pPhone").textContent = profile.phone || "—";
  $("pUid").textContent = currentUser.uid;
  $("pBalance").textContent = taka(profile.balance);
  $("pStatus").innerHTML = `<span class="badge ${profile.status === "blocked" ? "blocked" : "active"}">${profile.status === "blocked" ? "ব্লক" : "সক্রিয়"}</span>`;
  $("myRefCode").textContent = profile.referralCode || "—";
  if (document.activeElement !== $("editName")) $("editName").value = profile.name || "";
}

// ---------- Profile edit + change password ----------
$("saveNameBtn").onclick = async () => {
  const name = $("editName").value.trim();
  if (!name || name.length > 100) return toast("নাম ১ থেকে ১০০ অক্ষরের মধ্যে দিন।");
  $("saveNameBtn").disabled = true;
  try {
    await db.collection("users").doc(currentUser.uid).update({ name });
    toast("✅ নাম আপডেট হয়েছে।");
  } catch (e) { toast("সমস্যা: " + e.message); }
  finally { $("saveNameBtn").disabled = false; }
};

$("changePassBtn").onclick = async () => {
  const cur = $("curPass").value, next = $("newPass").value, next2 = $("newPass2").value;
  if (!cur) return toast("বর্তমান পাসওয়ার্ড দিন।");
  if (next.length < 6) return toast("নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।");
  if (next !== next2) return toast("নতুন পাসওয়ার্ড দুইবার একই হয়নি।");
  if (next === cur) return toast("নতুন পাসওয়ার্ড আগেরটার থেকে আলাদা দিন।");
  $("changePassBtn").disabled = true;
  try {
    // সংবেদনশীল কাজ, তাই আগে বর্তমান পাসওয়ার্ড দিয়ে আবার যাচাই (reauthenticate)
    const cred = firebase.auth.EmailAuthProvider.credential(currentUser.email, cur);
    await currentUser.reauthenticateWithCredential(cred);
    await currentUser.updatePassword(next);
    $("curPass").value = ""; $("newPass").value = ""; $("newPass2").value = "";
    toast("✅ পাসওয়ার্ড বদল হয়েছে। পরেরবার নতুন পাসওয়ার্ড দিয়ে লগইন করুন।");
  } catch (e) {
    const map = {
      "auth/wrong-password": "বর্তমান পাসওয়ার্ড ভুল।",
      "auth/invalid-credential": "বর্তমান পাসওয়ার্ড ভুল।",
      "auth/weak-password": "নতুন পাসওয়ার্ড দুর্বল, আরেকটু লম্বা দিন।",
      "auth/too-many-requests": "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।"
    };
    toast(map[e.code] || ("সমস্যা: " + e.message));
  } finally { $("changePassBtn").disabled = false; }
};

// ---------- Profit accrual ----------
// প্ল্যানের profitPercent প্রতি profitPeriod-এ (daily=1 দিন, weekly=7, monthly=30) প্রযোজ্য।
// মেয়াদ (durationDays) শেষ হলে আর লাভ জমে না।
function periodDays(p) { return p === "weekly" ? 7 : p === "monthly" ? 30 : 1; }
function accruedProfit(inv, now = Date.now()) {
  if (!inv.startDate) return 0;
  const start = inv.startDate.toMillis ? inv.startDate.toMillis() : inv.startDate;
  const elapsedDays = Math.min((now - start) / 86400000, inv.durationDays);
  if (elapsedDays <= 0) return 0;
  const periods = Math.floor(elapsedDays / periodDays(inv.profitPeriod));
  const total = inv.amount * (inv.profitPercent / 100) * periods;
  return Math.max(0, total - (inv.claimedAmount || 0));
}

function renderDashboard() {
  if (!profile) return;
  $("dBalance").textContent = taka(profile.balance);
  $("dInvested").textContent = taka(profile.totalInvested);
  $("dProfit").textContent = taka(profile.totalProfit);
  const active = myInvestments.filter(i => i.status === "active");
  $("dActive").textContent = active.length;
  $("dAccrued").textContent = taka(active.reduce((s, i) => s + accruedProfit(i), 0));
  const pend = historyCache.withdrawals.filter(w => w.status === "pending").length;
  const appr = historyCache.withdrawals.filter(w => w.status === "approved").length;
  $("dWithdraw").textContent = `পেন্ডিং: ${pend} · অনুমোদিত: ${appr}`;
  renderInvestments(active);
}

// মোট লাভ (ক্লেইম করা + জমা) সময়ের সঙ্গে: প্রতি পূর্ণ সময়কালে ধাপে বাড়ে
function totalProfitAt(inv, elapsedDays) {
  const days = Math.max(0, Math.min(elapsedDays, inv.durationDays));
  const periods = Math.floor(days / periodDays(inv.profitPeriod));
  return inv.amount * (inv.profitPercent / 100) * periods;
}

function profitGraph(inv) {
  const W = 300, H = 90, pad = 6;
  const maxProfit = Math.max(totalProfitAt(inv, inv.durationDays), 1);
  const start = inv.startDate && inv.startDate.toMillis ? inv.startDate.toMillis() : Date.now();
  const elapsed = Math.min((Date.now() - start) / 86400000, inv.durationDays);
  // ধাপে ধাপে রেখা: প্রতি সময়কাল শেষে লাফ দিয়ে বাড়ে
  const pd = periodDays(inv.profitPeriod);
  let pts = [`${pad},${H - pad}`];
  for (let d = pd; d <= inv.durationDays; d += pd) {
    const x = pad + (W - 2 * pad) * (d / inv.durationDays);
    const yPrev = H - pad - (H - 2 * pad) * (totalProfitAt(inv, d - 0.001) / maxProfit);
    const y = H - pad - (H - 2 * pad) * (totalProfitAt(inv, d) / maxProfit);
    pts.push(`${x.toFixed(1)},${yPrev.toFixed(1)}`, `${x.toFixed(1)},${y.toFixed(1)}`);
  }
  pts.push(`${W - pad},${(H - pad - (H - 2 * pad) * (totalProfitAt(inv, inv.durationDays) / maxProfit)).toFixed(1)}`);
  const nowX = pad + (W - 2 * pad) * Math.max(0, elapsed / inv.durationDays);
  return `<svg class="inv-graph" viewBox="0 0 ${W} ${H}" role="img" aria-label="লাভের গ্রাফ">
    <polyline points="${pts.join(" ")}" fill="none" stroke="var(--brand)" stroke-width="2"/>
    <line x1="${nowX.toFixed(1)}" y1="${pad}" x2="${nowX.toFixed(1)}" y2="${H - pad}" stroke="var(--warn)" stroke-width="1.5" stroke-dasharray="3 3"/>
    <text x="${pad}" y="12" font-size="10" fill="var(--muted)">সর্বোচ্চ লাভ ${taka(maxProfit)}</text>
    <text x="${W - pad}" y="${H - 1}" font-size="10" fill="var(--muted)" text-anchor="end">${inv.durationDays} দিন</text>
  </svg>`;
}

function renderInvestments(active) {
  const el = $("invList"); if (!el) return;
  if (!active.length) { el.innerHTML = `<p class="muted">কোনো সক্রিয় বিনিয়োগ নেই।</p>`; return; }
  el.innerHTML = active.map(inv => {
    const start = inv.startDate && inv.startDate.toMillis ? inv.startDate.toMillis() : Date.now();
    const end = start + inv.durationDays * 86400000;
    const remainMs = end - Date.now();
    const remain = remainMs <= 0 ? "মেয়াদ শেষ"
      : `${Math.floor(remainMs / 86400000)} দিন ${Math.floor(remainMs % 86400000 / 3600000)} ঘণ্টা বাকি`;
    const pct = Math.min(100, Math.max(0, (Date.now() - start) / (inv.durationDays * 86400000) * 100));
    return `<div style="padding:10px 0;border-bottom:1px solid var(--border)">
      <div class="row" style="border:0;padding:0"><span><b>${esc(inv.planName || "")}</b> · ${taka(inv.amount)}<br>
      <span class="muted">${esc(inv.profitPercent)}%/${{ daily: "দিন", weekly: "সপ্তাহ", monthly: "মাস" }[inv.profitPeriod] || inv.profitPeriod} · মেয়াদ শেষ: ${new Date(end).toLocaleDateString("bn-BD")}</span></span>
      <span style="text-align:right"><b>${remain}</b><br><span class="muted">জমা লাভ ${taka(accruedProfit(inv))} · ক্লেইম ${taka(inv.claimedAmount || 0)}</span></span></div>
      <div class="progress"><div style="width:${pct.toFixed(1)}%"></div></div>
      ${profitGraph(inv)}
    </div>`;
  }).join("");
}
// কাউন্টডাউন/জমা লাভ মিনিটে মিনিটে তাজা রাখা
setInterval(() => { if (currentUser && profile) renderDashboard(); }, 60000);

// পথ A: লাভ সরাসরি ব্যালেন্সে যোগ হয় না। প্রতি বিনিয়োগের জমা লাভের জন্য
// claimRequests-এ pending অনুরোধ যায়; অ্যাডমিন যাচাই করে approve করলেই
// ব্যালেন্স/totalProfit বাড়ে ও profits রেকর্ড হয় (Admin App দেখুন)।
function renderClaimRequests() {
  const el = $("claimReqList");
  if (!el) return;
  const badge = st => `<span class="badge ${esc(st)}">${{ pending: "পেন্ডিং", approved: "অনুমোদিত", rejected: "প্রত্যাখ্যাত" }[st] || st}</span>`;
  el.innerHTML = myClaimRequests.length ? myClaimRequests.slice(0, 10).map(c =>
    `<div class="row"><span>${esc(c.planName || "")} · ${taka(c.amount)}<br><span class="muted">${fmtDate(c.createdAt)}</span></span>${badge(c.status)}</div>`
  ).join("") : `<p class="muted">এখনো কোনো লাভের অনুরোধ পাঠানো হয়নি।</p>`;
}

$("claimBtn").onclick = async () => {
  if (!currentUser) return;
  if (profile && profile.status === "blocked") return toast("অ্যাকাউন্ট ব্লক থাকায় লাভের অনুরোধ পাঠানো যাবে না।");
  $("claimBtn").disabled = true;
  try {
    let sent = 0, sentAmount = 0, skippedPending = 0;
    // পেন্ডিং অনুরোধ একবারই এনে সব বিনিয়োগে মেলানো হয়
    const mine = await db.collection("claimRequests")
      .where("userId", "==", currentUser.uid).get();
    const pendingInvIds = new Set(mine.docs
      .filter(d => d.data().status === "pending")
      .map(d => d.data().investmentId));
    for (const inv of myInvestments.filter(i => i.status === "active")) {
      const due = Math.floor(accruedProfit(inv) * 100) / 100;
      if (due <= 0) continue;
      const hasPending = pendingInvIds.has(inv.id);
      if (hasPending) { skippedPending++; continue; }
      await db.collection("claimRequests").add({
        userId: currentUser.uid, investmentId: inv.id, planName: inv.planName,
        amount: due, status: "pending",
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      sent++; sentAmount += due;
    }
    if (sent > 0) toast(`✅ ${taka(sentAmount)} লাভের অনুরোধ পাঠানো হয়েছে। অ্যাডমিন যাচাই করে ব্যালেন্সে যোগ করবেন।`);
    else if (skippedPending > 0) toast("আপনার আগের লাভের অনুরোধ এখনো পেন্ডিং আছে। অ্যাডমিন যাচাই করে ব্যালেন্সে যোগ করবেন।");
    else toast("অনুরোধ করার মতো লাভ এখনো জমেনি।");
  } catch (e) { toast("সমস্যা: " + e.message); }
  finally { $("claimBtn").disabled = false; }
};

// ---------- Plans & invest ----------
function renderPlans() {
  const periodBn = { daily: "প্রতিদিন", weekly: "প্রতি সপ্তাহে", monthly: "প্রতি মাসে" };
  $("planList").innerHTML = planDocs.length ? planDocs.map(d => {
    const p = d.data();
    const limit = Number(p.seatLimit || 0), taken = planSeats[d.id] || 0;
    const full = limit > 0 && taken >= limit;
    const seatText = limit > 0
      ? `<br>সিট: ${taken}/${limit} ভর্তি · ${full ? "<b>সিট শেষ</b>" : `আর ${limit - taken}টি বাকি`}`
      : `<br>সিট: ${taken}টি বিনিয়োগ হয়েছে · সীমাহীন`;
    return `<div class="card">
      <div class="row"><b>${esc(p.name)}</b><span class="badge ${p.status === "active" ? "active" : "off"}">${p.status === "active" ? "চালু" : "বন্ধ"}</span></div>
      <p class="muted">লাভের হার: ${esc(p.profitPercent)}% (${esc(periodBn[p.profitPeriod] || p.profitPeriod)}) · মেয়াদ: ${esc(p.durationDays)} দিন<br>
      সর্বনিম্ন ${taka(p.minAmount)} · সর্বোচ্চ ${taka(p.maxAmount)}${seatText}</p>
      ${p.status === "active" && !full ? `<input type="number" id="amt-${d.id}" placeholder="বিনিয়োগের পরিমাণ (টাকা)">
      <button style="width:100%" onclick="invest('${d.id}', this)">বিনিয়োগ করুন</button>` : ""}
      ${p.status === "active" && full ? `<button style="width:100%" disabled>সিট শেষ হয়ে গেছে</button>` : ""}
    </div>`;
  }).join("") : `<div class="card muted">এখনো কোনো প্ল্যান নেই।</div>`;
}

window.invest = async (planId, btn) => {
  const amount = Number($("amt-" + planId).value);
  if (!amount || amount <= 0) return toast("সঠিক পরিমাণ দিন।");
  if (!profile) return toast("প্রোফাইল এখনো লোড হয়নি, একটু অপেক্ষা করুন।");
  if (profile.status === "blocked") return toast("অ্যাকাউন্ট ব্লক থাকায় বিনিয়োগ করা যাবে না।");
  if (btn) btn.disabled = true; // ডাবল-ক্লিকে দুইবার বিনিয়োগ রোধ
  try {
    await db.runTransaction(async tx => {
      const planRef = db.collection("plans").doc(planId);
      const userRef = db.collection("users").doc(currentUser.uid);
      const seatRef = db.collection("planSeats").doc(planId);
      const [planDoc, userDoc, seatDoc] = await Promise.all([tx.get(planRef), tx.get(userRef), tx.get(seatRef)]);
      const plan = planDoc.data(), user = userDoc.data();
      if (!plan || plan.status !== "active") throw new Error("প্ল্যানটি এখন চালু নেই।");
      if (amount < plan.minAmount || amount > plan.maxAmount)
        throw new Error(`পরিমাণ ${taka(plan.minAmount)} থেকে ${taka(plan.maxAmount)}-এর মধ্যে হতে হবে।`);
      if ((user.balance || 0) < amount) throw new Error("ব্যালেন্স পর্যাপ্ত নয়। আগে ডিপোজিট করুন।");
      // সিট কাউন্টার একই transaction-এ ১ বাড়ে; rules-ও এটা বাধ্যতামূলক করে
      const taken = seatDoc.exists ? (seatDoc.data().count || 0) : 0;
      if (Number(plan.seatLimit || 0) > 0 && taken >= plan.seatLimit)
        throw new Error("এই প্ল্যানের সিট শেষ হয়ে গেছে।");
      const invRef = db.collection("investments").doc();
      tx.set(seatRef, { count: taken + 1, investmentId: invRef.id });
      tx.update(userRef, { balance: user.balance - amount, totalInvested: (user.totalInvested || 0) + amount });
      tx.set(invRef, {
        userId: currentUser.uid, planId, planName: plan.name, amount,
        profitPercent: plan.profitPercent, profitPeriod: plan.profitPeriod, durationDays: plan.durationDays,
        claimedAmount: 0, status: "active",
        startDate: firebase.firestore.FieldValue.serverTimestamp(),
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
    toast("✅ বিনিয়োগ সম্পন্ন হয়েছে।");
  } catch (e) { toast("সমস্যা: " + e.message); }
  finally { if (btn) btn.disabled = false; }
};

// ---------- Deposit (শুধু বিকাশ, ৩ ধাপ: পরিমাণ → নম্বর → TrxID) ----------
const DEFAULT_BKASH_NUMBER = "01641568707"; // অ্যাডমিন সেট না করলে এই নম্বর দেখাবে
function depBkashNumber() {
  const n = (paymentSettings && paymentSettings.bKash) || DEFAULT_BKASH_NUMBER;
  return /^01\d{9}$/.test(String(n || "")) ? String(n) : "";
}
function renderDepositStep() {
  [1, 2, 3].forEach(s => $("depStep" + s).classList.toggle("hidden", s !== depStep));
  document.querySelectorAll("#depSteps [data-step]").forEach(el =>
    el.classList.toggle("active", Number(el.dataset.step) === depStep));
  const amount = Number($("depAmount").value) || 0;
  $("depAmountShow").textContent = taka(amount);
  $("depAmountWarn").textContent = taka(amount);
  $("depAmountShow3").textContent = taka(amount);
  const num = depBkashNumber();
  $("depBkashNumber").textContent = num || "—";
  $("depNumberShow3").textContent = num || "—";
  $("depInstructions").textContent =
    (paymentSettings && paymentSettings.instructions) || "";
  $("depNumberBox").classList.toggle("hidden", !num);
  $("depNoNumber").classList.toggle("hidden", !!num);
  $("depNext2").disabled = !num;
  $("depBtn").disabled = !num;
}
function gotoDepStep(s) { depStep = s; renderDepositStep(); }
document.querySelectorAll("#depChips [data-amount]").forEach(b =>
  b.onclick = () => { $("depAmount").value = b.dataset.amount; });
$("depNext1").onclick = () => {
  const amount = Number($("depAmount").value);
  if (!amount || amount <= 0 || amount > 10000000)
    return toast("সঠিক পরিমাণ দিন (সর্বনিম্ন ৳1, সর্বোচ্চ ৳1,00,00,000)।");
  if (profile && profile.status === "blocked")
    return toast("অ্যাকাউন্ট ব্লক থাকায় ডিপোজিট করা যাবে না।");
  gotoDepStep(2);
};
$("depBack2").onclick = () => gotoDepStep(1);
$("depNext2").onclick = () => {
  if (!depBkashNumber()) return toast("অ্যাডমিন এখনো বিকাশ নম্বর সেট করেননি।");
  gotoDepStep(3);
};
$("depBack3").onclick = () => gotoDepStep(2);
$("depCopyBtn").onclick = async () => {
  const num = depBkashNumber();
  if (!num) return;
  try { await navigator.clipboard.writeText(num); toast("বিকাশ নম্বর কপি হয়েছে: " + num); }
  catch (e) { toast("কপি হয়নি, নম্বরটা লিখে নিন: " + num); }
};
renderDepositStep();

$("depBtn").onclick = async () => {
  const amount = Number($("depAmount").value), trx = $("depTrx").value.trim().toUpperCase().replace(/\s+/g, "");
  if (!depBkashNumber()) return toast("অ্যাডমিন এখনো বিকাশ নম্বর সেট করেননি, ডিপোজিট সাবমিট করা যাবে না।");
  if (!amount || amount <= 0 || amount > 10000000) return toast("সঠিক পরিমাণ দিন (সর্বোচ্চ ৳1,00,00,000)।");
  if (!/^[A-Z0-9-]{6,64}$/.test(trx)) return toast("সঠিক Transaction ID দিন (শুধু ইংরেজি অক্ষর, সংখ্যা ও হাইফেন)।");
  if (profile && profile.status === "blocked") return toast("অ্যাকাউন্ট ব্লক থাকায় ডিপোজিট করা যাবে না।");
  $("depBtn").disabled = true;
  try {
    // TrxID রেকর্ড ও ডিপোজিট অনুরোধ একই transaction-এ: মাঝপথে ব্যর্থ হলে
    // TrxID পুড়ে যাবে না, আর একই TrxID দ্বিতীয়বার ব্যবহারও হবে না
    // (trxIds/{trxId} আগে থাকলে transaction ব্যর্থ হবে)।
    const trxRef = db.collection("trxIds").doc(trx);
    const depRef = db.collection("deposits").doc();
    await db.runTransaction(async tx => {
      const existing = await tx.get(trxRef);
      if (existing.exists) throw new Error("এই TrxID আগেই ব্যবহার হয়েছে।");
      tx.set(trxRef, { userId: currentUser.uid, depositId: depRef.id, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
      tx.set(depRef, {
        userId: currentUser.uid, userPhone: profile.phone, amount,
        method: "bKash", trxId: trx, status: "pending",
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
    $("depAmount").value = ""; $("depTrx").value = "";
    gotoDepStep(1);
    toast("✅ ডিপোজিট অনুরোধ পাঠানো হয়েছে। অ্যাডমিন যাচাই করবেন।");
  } catch (e) { toast("সমস্যা: " + e.message); }
  finally { renderDepositStep(); }
};

// ---------- Withdraw (hold-on-request) ----------
$("wdBtn").onclick = async () => {
  const amount = Number($("wdAmount").value), account = normalizePhone($("wdAccount").value);
  if (!amount || amount < MIN_WITHDRAW) return toast(`সর্বনিম্ন উইথড্র ${taka(MIN_WITHDRAW)}।`);
  if (amount > 10000000) return toast("সর্বোচ্চ উইথড্র ৳1,00,00,000।");
  if (!/^01\d{9}$/.test(account)) return toast("সঠিক অ্যাকাউন্ট নম্বর দিন (01 দিয়ে শুরু, ১১ সংখ্যা)।");
  if (!profile) return toast("প্রোফাইল এখনো লোড হয়নি, একটু অপেক্ষা করুন।");
  if (profile.status === "blocked") return toast("অ্যাকাউন্ট ব্লক থাকায় উইথড্র করা যাবে না।");
  $("wdBtn").disabled = true;
  try {
    await db.runTransaction(async tx => {
      const userRef = db.collection("users").doc(currentUser.uid);
      const userDoc = await tx.get(userRef);
      const bal = userDoc.data().balance || 0;
      if (bal < amount) throw new Error("ব্যালেন্স পর্যাপ্ত নয়।");
      // অনুরোধের সময়ই টাকা hold করা হয় — double-spend রোধে।
      // অ্যাডমিন reject করলে টাকা ফেরত, approve করলে hold-ই চূড়ান্ত কাটা।
      tx.update(userRef, { balance: bal - amount });
      tx.set(db.collection("withdrawals").doc(), {
        userId: currentUser.uid, userPhone: profile.phone, amount,
        method: $("wdMethod").value, accountNumber: account, status: "pending",
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
    $("wdAmount").value = "";
    toast("✅ উইথড্র অনুরোধ পাঠানো হয়েছে।");
  } catch (e) { toast("সমস্যা: " + e.message); }
  finally { $("wdBtn").disabled = false; }
};

// ---------- Referral / notices / history ----------
$("copyRefBtn").onclick = async () => {
  if (!profile || !profile.referralCode) return toast("রেফারেল কোড এখনো তৈরি হয়নি।");
  try { await navigator.clipboard.writeText(profile.referralCode); toast("কোড কপি হয়েছে।"); }
  catch (e) { toast("কপি হয়নি, কোডটা লিখে নিন: " + profile.referralCode); }
};

$("shareRefBtn").onclick = async () => {
  if (!profile || !profile.referralCode) return toast("রেফারেল কোড এখনো তৈরি হয়নি।");
  const link = location.origin + location.pathname + "?ref=" + profile.referralCode;
  const text = `আমার রেফারেল কোড ${profile.referralCode} দিয়ে যোগ দিন: ${link}`;
  if (navigator.share) {
    try { await navigator.share({ title: "Investment", text, url: link }); } catch (e) { /* ব্যবহারকারী বাতিল করেছেন */ }
  } else {
    try { await navigator.clipboard.writeText(link); toast("রেফারেল লিংক কপি হয়েছে।"); }
    catch (e) { toast("লিংকটা লিখে নিন: " + link); }
  }
};

function renderReferrals(docs) {
  $("refHistory").innerHTML = docs.length ? docs.map(d => {
    const r = d.data();
    const who = r.referredPhone ? esc(r.referredPhone) : "নম্বর জানা নেই (পুরনো রেকর্ড)";
    return `<div class="row"><span><b>${who}</b><br>
      <span class="muted">ডিপোজিট ${taka(r.depositAmount)} · বোনাস ${esc(r.percent)}% · ${fmtDate(r.createdAt)}</span></span>
      <b>+${taka(r.bonus)}</b></div>`;
  }).join("") : `<p class="muted">এখনো কেউ আপনার রেফারেলে ডিপোজিট করেননি।</p>`;
}

// ---------- Notifications: badge + read state ----------
function renderNotices() {
  const unread = myNotices.filter(n => !readNoticeIds.has(n.id)).length;
  const badge = $("noticeCount");
  badge.textContent = unread ? String(unread) : "";
  badge.classList.toggle("hidden", !unread);
  $("noticeList").innerHTML = myNotices.length ? myNotices.map(n =>
    `<div class="row ${readNoticeIds.has(n.id) ? "read" : ""}"><span><b>${esc(n.title)}</b><br>${esc(n.message)}<br><span class="muted">${fmtDate(n.createdAt)}</span></span></div>`
  ).join("") : `<p class="muted">কোনো নোটিফিকেশন নেই।</p>`;
}

async function markNoticesRead() {
  if (!currentUser) return;
  const unread = myNotices.filter(n => !readNoticeIds.has(n.id));
  if (!unread.length) return;
  // সঙ্গে সঙ্গে ব্যাজ সরানো, সার্ভারে লেখা পেছনে চলবে
  unread.forEach(n => readNoticeIds.add(n.id));
  renderNotices();
  try {
    const batch = db.batch();
    unread.forEach(n => batch.set(
      db.collection("readReceipts").doc(currentUser.uid + "_" + n.id),
      { uid: currentUser.uid, notificationId: n.id,
        readAt: firebase.firestore.FieldValue.serverTimestamp() }));
    await batch.commit();
  } catch (e) { console.warn("readReceipts write", e.message); }
}

function renderHistory() {
  const items = historyCache[activeHist] || [];
  const statusBadge = s => `<span class="badge ${esc(s)}">${{ pending: "পেন্ডিং", approved: "অনুমোদিত", rejected: "প্রত্যাখ্যাত", active: "চলমান", completed: "সম্পন্ন" }[s] || s}</span>`;
  $("historyList").innerHTML = items.length ? items.map(i => {
    let main = "", sub = fmtDate(i.createdAt);
    if (activeHist === "deposits") { main = `${taka(i.amount)} · ${esc(i.method)}`; sub += ` · TrxID: ${esc(i.trxId)}`; }
    if (activeHist === "withdrawals") { main = `${taka(i.amount)} · ${esc(i.method)}`; sub += ` · ${esc(i.accountNumber)}`; }
    if (activeHist === "investments") { main = `${esc(i.planName)} · ${taka(i.amount)}`; sub += ` · ${esc(i.profitPercent)}%/${esc(i.profitPeriod)} · ক্লেইম: ${taka(i.claimedAmount)}`; }
    if (activeHist === "profits") { main = `+${taka(i.amount)} · ${esc(i.planName || "")}`; }
    return `<div class="row"><span>${main}<br><span class="muted">${sub}</span></span>${i.status ? statusBadge(i.status) : ""}</div>`;
  }).join("") : `<p class="muted">কোনো রেকর্ড নেই।</p>`;
}

// ---------- Welcome bonus (অনুরোধ → অ্যাডমিন approve → ব্যালেন্স) ----------
function renderWelcome() {
  const card = $("welcomeCard"); if (!card) return;
  const enabled = welcomeSettings && welcomeSettings.enabled && Number(welcomeSettings.amount) > 0;
  if (!enabled && !welcomeRequest) { card.classList.add("hidden"); return; }
  card.classList.remove("hidden");
  if (welcomeRequest) {
    const st = { pending: "অনুরোধ পাঠানো হয়েছে, অ্যাডমিন যাচাই করছেন।",
      approved: "✅ বোনাস আপনার ব্যালেন্সে যোগ হয়েছে।",
      rejected: "বোনাসের অনুরোধ প্রত্যাখ্যান করা হয়েছে।" }[welcomeRequest.status] || welcomeRequest.status;
    $("welcomeText").textContent = `${taka(welcomeRequest.amount)} ওয়েলকাম বোনাস — ${st}`;
    $("welcomeBtn").classList.add("hidden");
  } else {
    $("welcomeText").textContent = `নতুন ইউজারদের জন্য ${taka(welcomeSettings.amount)} ওয়েলকাম বোনাস। অনুরোধ পাঠালে অ্যাডমিন যাচাই করে ব্যালেন্সে যোগ করবেন। জীবনে একবারই পাওয়া যাবে।`;
    $("welcomeBtn").classList.remove("hidden");
  }
}
$("welcomeBtn").onclick = async () => {
  if (!currentUser || !welcomeSettings) return;
  if (profile && profile.status === "blocked") return toast("অ্যাকাউন্ট ব্লক থাকায় বোনাসের অনুরোধ পাঠানো যাবে না।");
  $("welcomeBtn").disabled = true;
  try {
    // ডকুমেন্ট ID = uid, তাই একবারের বেশি অনুরোধ তৈরি হবে না (rules-ও আটকায়)
    await db.collection("welcomeBonusRequests").doc(currentUser.uid).set({
      userId: currentUser.uid, userPhone: profile.phone,
      amount: Number(welcomeSettings.amount), status: "pending",
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    toast("✅ ওয়েলকাম বোনাসের অনুরোধ পাঠানো হয়েছে।");
  } catch (e) { toast("সমস্যা: " + e.message); }
  finally { $("welcomeBtn").disabled = false; }
};

// ---------- Daily check-in points + redeem ----------
// তারিখ Asia/Dhaka অনুযায়ী (YYYY-MM-DD); ডকুমেন্ট ID-তে তারিখ থাকায়
// দিনে একবারের বেশি চেক-ইন হবে না।
function dhakaDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(d);
}
// বৈধ চেক-ইন: date ফিল্ড সার্ভারের createdAt-এর ঢাকা-তারিখের সঙ্গে মিলতে
// হবে। ঘড়ি এগিয়ে ভবিষ্যতের তারিখে আগাম চেক-ইন করলে সেটা গোনা হবে না।
function validCheckins() {
  return myCheckins.filter(c => c.createdAt && c.createdAt.toDate &&
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(c.createdAt.toDate()) === c.date);
}
function availablePoints() {
  return Math.max(0, validCheckins().length - Number((profile && profile.redeemedPoints) || 0));
}
function renderCheckin() {
  if (!$("pointsAvail")) return;
  const valid = validCheckins();
  const dates = new Set(valid.map(c => c.date));
  let streak = 0;
  for (let i = dates.has(dhakaDate(0)) ? 0 : 1; dates.has(dhakaDate(-i)); i++) streak++;
  $("pointsAvail").textContent = availablePoints();
  $("pointsTotal").textContent = `${valid.length} · ${streak} দিন`;
  const doneToday = dates.has(dhakaDate(0));
  $("checkinBtn").disabled = doneToday;
  $("checkinBtn").textContent = doneToday ? "✅ আজকের চেক-ইন হয়ে গেছে" : "আজকের চেক-ইন করুন (+১ পয়েন্ট)";
  const badge = s => `<span class="badge ${s}">${{ pending: "পেন্ডিং", approved: "অনুমোদিত", rejected: "প্রত্যাখ্যাত" }[s] || s}</span>`;
  $("redeemList").innerHTML = myRedeems.length ? myRedeems.slice(0, 5).map(r =>
    `<div class="row"><span>${r.points} পয়েন্ট = ${taka(r.points)}<br><span class="muted">${fmtDate(r.createdAt)}</span></span>${badge(r.status)}</div>`
  ).join("") : "";
}
$("checkinBtn").onclick = async () => {
  if (!currentUser) return;
  if (profile && profile.status === "blocked") return toast("অ্যাকাউন্ট ব্লক থাকায় চেক-ইন করা যাবে না।");
  $("checkinBtn").disabled = true;
  try {
    const date = dhakaDate(0);
    await db.collection("checkins").doc(currentUser.uid + "_" + date).set({
      uid: currentUser.uid, date,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    toast("✅ চেক-ইন হয়েছে, +১ পয়েন্ট।");
  } catch (e) { toast("সমস্যা: " + e.message); renderCheckin(); }
};
$("redeemBtn").onclick = async () => {
  const points = Math.floor(Number($("redeemPoints").value));
  if (!points || points < 10) return toast("সর্বনিম্ন ১০ পয়েন্ট রিডিম করা যাবে।");
  if (points > availablePoints()) return toast(`আপনার ব্যবহারযোগ্য পয়েন্ট ${availablePoints()}টি।`);
  if (myRedeems.some(r => r.status === "pending"))
    return toast("আগের রিডিম অনুরোধ এখনো পেন্ডিং আছে।");
  if (profile && profile.status === "blocked") return toast("অ্যাকাউন্ট ব্লক থাকায় রিডিম করা যাবে না।");
  $("redeemBtn").disabled = true;
  try {
    await db.collection("pointsRedeemRequests").add({
      userId: currentUser.uid, userPhone: profile.phone, points, status: "pending",
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    $("redeemPoints").value = "";
    toast("✅ রিডিম অনুরোধ পাঠানো হয়েছে। অ্যাডমিন যাচাই করে ব্যালেন্সে যোগ করবেন।");
  } catch (e) { toast("সমস্যা: " + e.message); }
  finally { $("redeemBtn").disabled = false; }
};

// ---------- Live support chat ----------
function renderChat() {
  const el = $("chatList"); if (!el) return;
  el.innerHTML = myMessages.length ? myMessages.map(m =>
    `<div class="chat-msg ${m.sender === "user" ? "me" : "them"}">${esc(m.text)}<span class="chat-time">${m.sender === "admin" ? "অ্যাডমিন · " : ""}${fmtDate(m.createdAt)}</span></div>`
  ).join("") : `<p class="muted">এখনো কোনো মেসেজ নেই।</p>`;
  el.scrollTop = el.scrollHeight;
}
$("chatSendBtn").onclick = async () => {
  const text = $("chatInput").value.trim();
  if (!text) return toast("মেসেজ লিখুন।");
  if (profile && profile.status === "blocked") return toast("অ্যাকাউন্ট ব্লক থাকায় মেসেজ পাঠানো যাবে না।");
  $("chatSendBtn").disabled = true;
  try {
    await db.collection("messages").add({
      userId: currentUser.uid, userPhone: profile.phone, sender: "user", text,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    $("chatInput").value = "";
  } catch (e) { toast("সমস্যা: " + e.message); }
  finally { $("chatSendBtn").disabled = false; }
};
