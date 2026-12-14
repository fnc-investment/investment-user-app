// User App — Investment System
// লগইন: মোবাইল নম্বর + পাসওয়ার্ড। ভেতরে Firebase Email/Password auth ব্যবহার হয়,
// মোবাইল নম্বরকে <phone>@investment.local ইমেইলে রূপান্তর করে (README দেখুন)।
"use strict";
const $ = id => document.getElementById(id);
const MIN_WITHDRAW = 100;
let currentUser = null, profile = null, isSignup = false, unsubs = [];
let myInvestments = [], myClaimRequests = [], historyCache = { deposits: [], withdrawals: [], investments: [], profits: [] };
let activeHist = "deposits";

function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 3200); }
function taka(n) { return "৳" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 }); }
function phoneToEmail(phone) { return phone.replace(/\D/g, "") + "@investment.local"; }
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
  ["dashboard","plans","deposit","withdraw","referral","history","notices","profile"]
    .forEach(t => $("tab-" + t).classList.toggle("hidden", t !== b.dataset.tab));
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

$("authBtn").onclick = async () => {
  const phone = $("phoneInput").value.replace(/\D/g, ""), pass = $("passwordInput").value;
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

// ---------- Real-time listeners ----------
function startListeners(uid) {
  unsubs.push(db.collection("users").doc(uid).onSnapshot(doc => {
    profile = doc.data(); if (!profile) return;
    if (profile.status === "blocked") toast("⚠️ আপনার অ্যাকাউন্ট ব্লক করা হয়েছে। অ্যাডমিনের সঙ্গে যোগাযোগ করুন।");
    renderProfile(); renderDashboard();
  }));
  unsubs.push(db.collection("plans").orderBy("createdAt", "desc").onSnapshot(s => renderPlans(s.docs)));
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
    .onSnapshot(s => renderNotices(sorted(s.docs).slice(0, 50).map(n => ({ data: () => n }))),
      err => { console.warn("notifications", err.message); toast("নোটিফিকেশন লোড হয়নি: " + err.message); }));
}

function renderProfile() {
  $("pName").textContent = profile.name || "—";
  $("pPhone").textContent = profile.phone || "—";
  $("pUid").textContent = currentUser.uid;
  $("pBalance").textContent = taka(profile.balance);
  $("pStatus").innerHTML = `<span class="badge ${profile.status === "blocked" ? "blocked" : "active"}">${profile.status === "blocked" ? "ব্লক" : "সক্রিয়"}</span>`;
  $("myRefCode").textContent = profile.referralCode || "—";
}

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
}

// পথ A: লাভ সরাসরি ব্যালেন্সে যোগ হয় না। প্রতি বিনিয়োগের জমা লাভের জন্য
// claimRequests-এ pending অনুরোধ যায়; অ্যাডমিন যাচাই করে approve করলেই
// ব্যালেন্স/totalProfit বাড়ে ও profits রেকর্ড হয় (Admin App দেখুন)।
function renderClaimRequests() {
  const el = $("claimReqList");
  if (!el) return;
  const badge = st => `<span class="badge ${st}">${{ pending: "পেন্ডিং", approved: "অনুমোদিত", rejected: "প্রত্যাখ্যাত" }[st] || st}</span>`;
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
    for (const inv of myInvestments.filter(i => i.status === "active")) {
      const due = Math.floor(accruedProfit(inv) * 100) / 100;
      if (due <= 0) continue;
      // একই বিনিয়োগের আগের অনুরোধ পেন্ডিং থাকলে নতুন অনুরোধ পাঠানো হবে না
      // composite index ছাড়া চলতে শুধু userId দিয়ে এনে ক্লায়েন্টে মেলানো হয়
      const mine = await db.collection("claimRequests")
        .where("userId", "==", currentUser.uid).get();
      const hasPending = mine.docs.some(d => {
        const c = d.data();
        return c.investmentId === inv.id && c.status === "pending";
      });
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
function renderPlans(docs) {
  const periodBn = { daily: "প্রতিদিন", weekly: "প্রতি সপ্তাহে", monthly: "প্রতি মাসে" };
  $("planList").innerHTML = docs.length ? docs.map(d => {
    const p = d.data();
    return `<div class="card">
      <div class="row"><b>${esc(p.name)}</b><span class="badge ${p.status === "active" ? "active" : "off"}">${p.status === "active" ? "চালু" : "বন্ধ"}</span></div>
      <p class="muted">লাভের হার: ${p.profitPercent}% (${periodBn[p.profitPeriod] || p.profitPeriod}) · মেয়াদ: ${p.durationDays} দিন<br>
      সর্বনিম্ন ${taka(p.minAmount)} · সর্বোচ্চ ${taka(p.maxAmount)}</p>
      ${p.status === "active" ? `<input type="number" id="amt-${d.id}" placeholder="বিনিয়োগের পরিমাণ (টাকা)">
      <button style="width:100%" onclick="invest('${d.id}')">বিনিয়োগ করুন</button>` : ""}
    </div>`;
  }).join("") : `<div class="card muted">এখনো কোনো প্ল্যান নেই।</div>`;
}

window.invest = async planId => {
  const amount = Number($("amt-" + planId).value);
  if (!amount || amount <= 0) return toast("সঠিক পরিমাণ দিন।");
  if (profile.status === "blocked") return toast("অ্যাকাউন্ট ব্লক থাকায় বিনিয়োগ করা যাবে না।");
  try {
    await db.runTransaction(async tx => {
      const planRef = db.collection("plans").doc(planId);
      const userRef = db.collection("users").doc(currentUser.uid);
      const [planDoc, userDoc] = await Promise.all([tx.get(planRef), tx.get(userRef)]);
      const plan = planDoc.data(), user = userDoc.data();
      if (!plan || plan.status !== "active") throw new Error("প্ল্যানটি এখন চালু নেই।");
      if (amount < plan.minAmount || amount > plan.maxAmount)
        throw new Error(`পরিমাণ ${taka(plan.minAmount)} থেকে ${taka(plan.maxAmount)}-এর মধ্যে হতে হবে।`);
      if ((user.balance || 0) < amount) throw new Error("ব্যালেন্স পর্যাপ্ত নয়। আগে ডিপোজিট করুন।");
      tx.update(userRef, { balance: user.balance - amount, totalInvested: (user.totalInvested || 0) + amount });
      tx.set(db.collection("investments").doc(), {
        userId: currentUser.uid, planId, planName: plan.name, amount,
        profitPercent: plan.profitPercent, profitPeriod: plan.profitPeriod, durationDays: plan.durationDays,
        claimedAmount: 0, status: "active",
        startDate: firebase.firestore.FieldValue.serverTimestamp(),
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
    toast("✅ বিনিয়োগ সম্পন্ন হয়েছে।");
  } catch (e) { toast("সমস্যা: " + e.message); }
};

// ---------- Deposit ----------
$("depBtn").onclick = async () => {
  const amount = Number($("depAmount").value), trx = $("depTrx").value.trim();
  if (!amount || amount <= 0 || amount > 10000000) return toast("সঠিক পরিমাণ দিন (সর্বোচ্চ ৳1,00,00,000)।");
  if (trx.length < 6) return toast("সঠিক Transaction ID দিন।");
  if (profile && profile.status === "blocked") return toast("অ্যাকাউন্ট ব্লক থাকায় ডিপোজিট করা যাবে না।");
  try {
    // TrxID রেকর্ড ও ডিপোজিট অনুরোধ একই transaction-এ: মাঝপথে ব্যর্থ হলে
    // TrxID পুড়ে যাবে না, আর একই TrxID দ্বিতীয়বার ব্যবহারও হবে না
    // (trxIds/{trxId} আগে থাকলে transaction ব্যর্থ হবে)।
    const trxRef = db.collection("trxIds").doc(trx);
    const depRef = db.collection("deposits").doc();
    await db.runTransaction(async tx => {
      const existing = await tx.get(trxRef);
      if (existing.exists) throw new Error("এই TrxID আগেই ব্যবহার হয়েছে।");
      tx.set(trxRef, { userId: currentUser.uid, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
      tx.set(depRef, {
        userId: currentUser.uid, userPhone: profile.phone, amount,
        method: $("depMethod").value, trxId: trx, status: "pending",
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
    $("depAmount").value = ""; $("depTrx").value = "";
    toast("✅ ডিপোজিট অনুরোধ পাঠানো হয়েছে। অ্যাডমিন যাচাই করবেন।");
  } catch (e) { toast("সমস্যা: " + e.message); }
};

// ---------- Withdraw (hold-on-request) ----------
$("wdBtn").onclick = async () => {
  const amount = Number($("wdAmount").value), account = $("wdAccount").value.trim();
  if (!amount || amount < MIN_WITHDRAW) return toast(`সর্বনিম্ন উইথড্র ${taka(MIN_WITHDRAW)}।`);
  if (!/^01\d{9}$/.test(account.replace(/\D/g, ""))) return toast("সঠিক অ্যাকাউন্ট নম্বর দিন।");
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
$("copyRefBtn").onclick = () => { navigator.clipboard.writeText(profile.referralCode || ""); toast("কোড কপি হয়েছে।"); };

function renderReferrals(docs) {
  $("refHistory").innerHTML = docs.length ? docs.map(d => {
    const r = d.data();
    return `<div class="row"><span>বোনাস (${esc(r.percent)}%)<br><span class="muted">${fmtDate(r.createdAt)}</span></span><b>+${taka(r.bonus)}</b></div>`;
  }).join("") : `<p class="muted">এখনো রেফারেল আয় নেই।</p>`;
}

function renderNotices(docs) {
  $("noticeList").innerHTML = docs.length ? docs.map(d => {
    const n = d.data();
    return `<div class="row"><span><b>${esc(n.title)}</b><br>${esc(n.message)}<br><span class="muted">${fmtDate(n.createdAt)}</span></span></div>`;
  }).join("") : `<p class="muted">কোনো নোটিফিকেশন নেই।</p>`;
  $("noticeCount").textContent = docs.length ? `(${docs.length})` : "";
}

function renderHistory() {
  const items = historyCache[activeHist] || [];
  const statusBadge = s => `<span class="badge ${s}">${{ pending: "পেন্ডিং", approved: "অনুমোদিত", rejected: "প্রত্যাখ্যাত", active: "চলমান", completed: "সম্পন্ন" }[s] || s}</span>`;
  $("historyList").innerHTML = items.length ? items.map(i => {
    let main = "", sub = fmtDate(i.createdAt);
    if (activeHist === "deposits") { main = `${taka(i.amount)} · ${esc(i.method)}`; sub += ` · TrxID: ${esc(i.trxId)}`; }
    if (activeHist === "withdrawals") { main = `${taka(i.amount)} · ${esc(i.method)}`; sub += ` · ${esc(i.accountNumber)}`; }
    if (activeHist === "investments") { main = `${esc(i.planName)} · ${taka(i.amount)}`; sub += ` · ${i.profitPercent}%/${i.profitPeriod} · ক্লেইম: ${taka(i.claimedAmount)}`; }
    if (activeHist === "profits") { main = `+${taka(i.amount)} · ${esc(i.planName || "")}`; }
    return `<div class="row"><span>${main}<br><span class="muted">${sub}</span></span>${i.status ? statusBadge(i.status) : ""}</div>`;
  }).join("") : `<p class="muted">কোনো রেকর্ড নেই।</p>`;
}
