# Investment System — User App + Admin App

মোবাইল-ফ্রেন্ডলি ওয়েব অ্যাপ (HTML, CSS, JavaScript), ব্যাকএন্ডে Firebase
(Authentication + Firestore + Storage)। কোনো বিল্ড স্টেপ নেই — স্ট্যাটিক
ফাইল হিসেবে GitHub Pages / Firebase Hosting-এ চলবে।

## ১. সিস্টেম ব্যাখ্যা

```
investment_system/
├── user-app/     ইউজার অ্যাপ (সাইনআপ, ড্যাশবোর্ড, প্ল্যান, ডিপোজিট,
│                 উইথড্র, রেফারেল, হিস্ট্রি, নোটিফিকেশন, প্রোফাইল)
├── admin-app/    অ্যাডমিন অ্যাপ (ড্যাশবোর্ড, ইউজার ম্যানেজমেন্ট,
│                 ডিপোজিট/উইথড্র অনুমোদন, প্ল্যান CRUD, নোটিফিকেশন)
└── firebase/     firestore.rules, storage.rules, firestore.indexes.json
```

- সব ডেটা Firestore থেকে **রিয়েল-টাইমে** আপডেট হয় (`onSnapshot`)।
- টাকার হিসাব Firestore **transaction** দিয়ে হয়, যাতে একই সময়ে দুই
  জায়গা থেকে ব্যালেন্স নষ্ট না হয়।
- **লগইন:** ইউজার মোবাইল নম্বর + পাসওয়ার্ড দেয়। ভেতরে Firebase
  Email/Password auth ব্যবহার হয় — নম্বরটাকে `01XXXXXXXXX@investment.local`
  ইমেইলে রূপান্তর করা হয়। আসল ফোন OTP (Phone Auth) ব্যবহার করা হয়নি,
  কারণ সেটায় SMS খরচ ও Blaze প্ল্যান লাগে। আসল নম্বর প্রোফাইলে থাকে।
  অর্থাৎ নম্বরটা সত্যিই ইউজারের কিনা তা যাচাই হয় না — এটা জানা সীমাবদ্ধতা।
- **উইথড্র hold-on-request:** ইউজার উইথড্র অনুরোধ পাঠালেই টাকা ব্যালেন্স
  থেকে কেটে hold রাখা হয় (double-spend ঠেকাতে)। অ্যাডমিন টাকা পাঠিয়ে
  Approve করলে আর কাটা হয় না; Reject করলে টাকা ব্যালেন্সে ফেরত যায়।
- **ডিপোজিট:** ইউজার bKash/Nagad/Rocket-এ Send Money করে TrxID দেয়।
  একই TrxID দ্বিতীয়বার ব্যবহার করা যায় না (`trxIds` collection)।
  অ্যাডমিন নিজের অ্যাপে TrxID, পরিমাণ ও প্রাপক নম্বর মিলিয়ে Approve
  করলে তবেই ব্যালেন্স যোগ হয়।
- **রেফারেল বোনাস:** রেফার করা ইউজারের ডিপোজিট **অনুমোদিত হলেই**
  রেফারার ৫% বোনাস পায়, প্রতি ডিপোজিটে একবার। হার বদলাতে
  `admin-app/js/app.js`-এর `REFERRAL_BONUS_PERCENT` বদলান।
- **লাভ (profit):** প্ল্যানে লাভের হার ও সময়কাল (daily/weekly/monthly)
  থাকে। মেয়াদের মধ্যে পূর্ণ সময়কাল পার হলেই লাভ জমে; ইউজার ড্যাশবোর্ড
  থেকে "ক্লেইম" করলে ব্যালেন্সে যোগ হয়। একই লাভ দুইবার ক্লেইম করা যায়
  না (`claimedAmount` দিয়ে হিসাব রাখা হয়)। মেয়াদ শেষ হলে বিনিয়োগ
  `completed` হয়ে যায়। মূল টাকা (principal) মেয়াদ শেষে আলাদাভাবে
  ফেরত দেওয়ার ফ্লো এখানে নেই — অ্যাডমিন ব্যালেন্স সমন্বয় দিয়ে বা
  ভবিষ্যৎ আপগ্রেডে (FUTURE_UPGRADES.md) যোগ করতে হবে।

## ২. Firebase সেটআপ (ধাপে ধাপে)

> **বর্তমান অবস্থা (2026-12-13):** প্রজেক্ট `investment`
> (`investment-3e570`, Spark ফ্রি প্ল্যান) তৈরি। Authentication-এ
> Email/Password চালু, Firestore Production mode-এ (`asia-south1`)
> তৈরি, আসল `firebaseConfig` দুই অ্যাপেই বসানো আছে।
>
> ⚠️ **বাকি আছে: Security Rules ডিপ্লয়।** Production mode-এর ডিফল্ট
> rules সব অ্যাক্সেস বন্ধ (deny all) করে রাখে, তাই rules না বসালে
> অ্যাপে কোনো ডেটা পড়া/লেখা যাবে না। নিচের ৫ নম্বর ধাপ অনুযায়ী
> `firebase/firestore.rules` বসিয়ে Publish করুন।

1. [Firebase Console](https://console.firebase.google.com)-এ যান,
   প্রজেক্ট খুলুন (বা নতুন প্রজেক্ট তৈরি করুন)। ✅ করা হয়েছে
2. **Authentication** → Get started → Sign-in method →
   **Email/Password** চালু (Enable) করুন। ✅ করা হয়েছে
3. **Firestore Database** → Create database → Production mode →
   কাছের region (যেমন `asia-south1`) বেছে নিন। ✅ করা হয়েছে
4. Project settings (⚙️) → Your apps → **Web (`</>`)** অ্যাপ যোগ করুন।
   পাওয়া `firebaseConfig` অবজেক্টটি কপি করে দুই জায়গায় বসান:
   - `user-app/js/firebase-config.js`
   - `admin-app/js/firebase-config.js`

   ✅ আসল config বসানো হয়েছে।
5. **Rules বসান (এখনো বাকি):** Firebase Console → Firestore Database →
   **Rules** ট্যাব → সেখানকার লেখা মুছে `firebase/firestore.rules`
   ফাইলের পুরো লেখা পেস্ট করুন → **Publish** চাপুন। Storage ব্যবহার
   করলে একইভাবে Storage → Rules-এ `firebase/storage.rules` বসান।
   অথবা Firebase CLI থাকলে: `firebase deploy --only firestore:rules`।
6. **Index:** অ্যাপ প্রথম চালালে কনসোলে index তৈরির লিংক আসতে পারে —
   ক্লিক করে তৈরি করুন। অথবা Firebase CLI দিয়ে
   `firebase/firestore.indexes.json` ডিপ্লয় করুন।
7. **প্রথম অ্যাডমিন তৈরি:**
   - আগে User App-এ নিজের মোবাইল নম্বর দিয়ে সাইনআপ করুন।
   - Firestore → `users` collection-এ আপনার ডকুমেন্টের ID-টাই আপনার UID।
   - Firestore-এ নতুন collection `admins` তৈরি করুন, Document ID হিসেবে
     ওই UID বসান, ফিল্ড হিসেবে `role: "admin"` দিন।
   - এবার Admin App-এ একই নম্বর ও পাসওয়ার্ড দিয়ে লগইন করুন।
8. Admin App → প্ল্যান ট্যাব থেকে প্রথম বিনিয়োগ প্ল্যান তৈরি করুন।
9. ইউজারদের জানান কোন bKash/Nagad/Rocket নম্বরে Send Money করতে হবে
   (নোটিফিকেশন পাঠিয়ে জানাতে পারেন)।

### লোকালি চালানো

```bash
cd user-app && python3 -m http.server 8000    # http://localhost:8000
cd admin-app && python3 -m http.server 8001   # http://localhost:8001
```

## ৩. ডাটাবেস স্ট্রাকচার

বিস্তারিত উদাহরণসহ [DATABASE_STRUCTURE.md](DATABASE_STRUCTURE.md) দেখুন।
Collection: `users`, `admins`, `plans`, `deposits`, `withdrawals`,
`investments`, `referrals`, `notifications`, `profits`, `referralCodes`,
`trxIds`, `claimRequests`।

## ৪. নিরাপত্তা — সৎ সীমাবদ্ধতা

- পথ A (ফ্রি Spark) কড়া rules (`firebase/firestore.rules`, 2026-12-15
  চূড়ান্ত): ইউজার নিজের ব্যালেন্স বাড়াতে পারে না, শুধু কমাতে পারে;
  বিনিয়োগ/উইথড্রতে একই transaction-এ ঠিক পরিমাণ কাটা `getAfter()`
  দিয়ে মেলানো হয়; লাভ সরাসরি ব্যালেন্সে যায় না, `claimRequests`-এ
  অনুরোধ গিয়ে অ্যাডমিন approve করলেই যোগ হয়; একই TrxID দিয়ে
  দ্বিতীয় ডিপোজিট হয় না; ব্লক করা ইউজার নতুন অনুরোধ বানাতে পারে না।
  বিস্তারিত: `TEST_REPORT_PATH_A.md`।
- **তবু** অ্যাডমিন অ্যাকাউন্টই সব ব্যালেন্স বাড়ানোর চাবি — অ্যাডমিন
  হ্যাক হলে সব ঝুঁকিতে। বড় আকারে আসল টাকা চালানোর আগে হিসাবগুলো
  Cloud Functions-এ (Blaze প্ল্যান) সরানোই সঠিক পথ।
- ডিপোজিট অনুমোদনের আগে অ্যাডমিনকে অবশ্যই নিজের bKash/Nagad অ্যাপে
  TrxID, পরিমাণ ও প্রাপক নম্বর মিলিয়ে দেখতে হবে। ভুয়া TrxID দিয়ে
  অনুরোধ আসতেই পারে।
- অ্যাডমিন অ্যাকাউন্টের পাসওয়ার্ড শক্ত রাখুন, কারো সঙ্গে শেয়ার করবেন না।

## ৫. আইনি সতর্কতা

এই সফটওয়্যারটি শুধু একটি টুল। অন্যের কাছ থেকে টাকা নিয়ে লাভ দেওয়ার
ব্যবসা বাংলাদেশসহ অনেক দেশে লাইসেন্স ও নিয়ন্ত্রণের আওতায় পড়ে।
চালানোর আগে স্থানীয় আইন যাচাই করুন, প্রয়োজনীয় অনুমতি নিন, এবং
ইউজারদের কখনো লাভের গ্যারান্টি দেবেন না।

## ৬. ভবিষ্যৎ আপগ্রেড

[FUTURE_UPGRADES.md](FUTURE_UPGRADES.md) দেখুন।
