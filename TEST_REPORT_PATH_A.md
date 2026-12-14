# Investment System — পথ A টেস্ট রিপোর্ট (2026-12-15)

## পদ্ধতি ও সৎ সীমা

- এই মেশিনে `firebase-tools` ও Java নেই, তাই Firestore emulator
  চালানো যায়নি (ভারী ইনস্টল ছাড়া সম্ভব নয়)। Rules Playground-ও
  লাইভ কনসোলে, এই ধাপে লাইভ Firebase ছোঁয়া হয়নি।
- তাই পরীক্ষা হয়েছে: (১) rules ও দুই অ্যাপের কোড লাইন ধরে
  আক্রমণ-ভিত্তিক স্থির (static) পর্যালোচনা, (২) `node --check`
  দুই অ্যাপের সব JS-এ পাস, (৩) HTML element id ও JS-এর মিল যাচাই,
  (৪) indexes JSON যাচাই।
- **publish-এর আগে বাধ্যতামূলক:** emulator বা Rules Playground-এ
  নিচের কেসগুলো সত্যিই চালিয়ে দেখা, তারপর টেস্ট ইউজার দিয়ে পুরো
  ফ্লো (ডিপোজিট → approve → বিনিয়োগ → লাভের অনুরোধ → approve →
  উইথড্র → reject-এ ফেরত) লাইভ টেস্ট। স্থির পর্যালোচনা emulator
  পরীক্ষার বিকল্প নয়।

## এই ধাপে পাওয়া ও ঠিক করা ফাঁক

1. **একই TrxID দিয়ে দ্বিতীয় ডিপোজিট (গুরুতর):** খসড়া rules-এ
   `getAfter(trxIds)` মিললেই ডিপোজিট হতো; trxIds রেকর্ড আগে থেকে
   থাকলেও মিলত, ফলে এক TrxID দিয়ে দুটি pending ডিপোজিট বানিয়ে
   দুটোই approve হলে ডাবল ক্রেডিট হতো। ঠিক: ডিপোজিটের rules-এ
   `!exists(trxIds/{trxId})` যোগ — trxIds রেকর্ড একই transaction-এ
   নতুন তৈরি না হলে ডিপোজিট বাতিল।
2. **প্রোফাইলে ভুয়া ফোন নম্বর:** সাইনআপে `phone` ফিল্ড লগইন
   নম্বরের সঙ্গে মেলানো হতো না। ঠিক: rules-এ
   `request.auth.token.email == phone + '@investment.local'` এবং
   অ্যাপে নম্বর শুধু সংখ্যায় স্বাভাবিক করা।
3. **বাড়তি ফিল্ড/ভুয়া তারিখ/অসীম পরিমাণ:** users, deposits,
   withdrawals, investments, claimRequests, referralCodes, trxIds
   তৈরিতে `keys().hasOnly(...)`, type চেক, পরিমাণের সীমা
   (ডিপোজিট/উইথড্র/claim সর্বোচ্চ ৳1,00,00,000), method তালিকা,
   `createdAt == request.time`, userPhone প্রোফাইলের সঙ্গে মিল,
   claim-এ planName বিনিয়োগের সঙ্গে মিল যোগ হয়েছে।
4. **referredBy যাচাই:** নিজেকে বা অস্তিত্বহীন UID-কে রেফারার করা
   যাবে না; সত্যিকারের অন্য ইউজার হতে হবে।
5. **rejectDeposit-এ pending যাচাই ছিল না:** approve হয়ে যাওয়া
   ডিপোজিট পরে reject করে রেকর্ড উল্টে দেওয়া যেত। ঠিক:
   transaction-এ pending যাচাই (অন্য সব approve/reject-এর মতো)।
6. **রেফারেল কোড সংঘর্ষ:** কোড অন্যের সঙ্গে মিললে সাইনআপ আধা-ব্যর্থ
   হতো। ঠিক: transaction-এ কোড খালি কিনা দেখে, মিললে নতুন কোডে
   সর্বোচ্চ ৫ বার চেষ্টা।
7. **claimRequests index ছিল না:** `userId+createdAt` ও
   `userId+investmentId+status` composite index যোগ হয়েছে
   (`firebase/firestore.indexes.json`) — না হলে query ব্যর্থ হতে পারত।
8. **প্ল্যানের মান যাচাই:** অ্যাডমিন প্ল্যান তৈরি/এডিটে হার, min/max,
   মেয়াদ, period, status-এর সীমা rules-এ যোগ হয়েছে।

## আক্রমণ-ভিত্তিক যাচাই (স্থির পর্যালোচনা)

| # | আক্রমণ / কেস | প্রত্যাশিত | যাচাইয়ের ভিত্তি |
|---|---|---|---|
| 1 | ইউজার সরাসরি নিজের balance বাড়ানো | বাতিল | users update: balance শুধু কমতে পারে, শুধু balance/totalInvested বদলানো যায় |
| 2 | balance না কেটে investments তৈরি | বাতিল | getAfter balance ও totalInvested ঠিক amount মিলতে হবে |
| 3 | প্ল্যানের চেয়ে বেশি profitPercent / ভুয়া duration / বন্ধ প্ল্যানে বিনিয়োগ | বাতিল | প্ল্যানের সব ফিল্ড ও status active মিল বাধ্যতামূলক |
| 4 | min/max-এর বাইরে বিনিয়োগ | বাতিল | amount প্ল্যানের min–max-এর মধ্যে |
| 5 | startDate পেছনে দিয়ে বেশি লাভ | বাতিল | startDate == request.time; পরে update শুধু অ্যাডমিন |
| 6 | hold ছাড়া withdrawals তৈরি | বাতিল | getAfter balance ঠিক amount কমতে হবে |
| 7 | ব্যালেন্সের বেশি উইথড্র | বাতিল | balance ঋণাত্মক হতে পারে না + hold মিল |
| 8 | একই TrxID দিয়ে দ্বিতীয় ডিপোজিট | বাতিল | !exists(trxIds) + একই transaction-এ নতুন রেকর্ড (এই ধাপে ঠিক করা) |
| 9 | অন্যের TrxID আগে নিবন্ধন করে দখল | ডিপোজিট বাতিল, কিন্তু TrxID পুড়ে যাবে | trxIds create-only; আক্রমণকারী আগে বসালে আসল ইউজারের ডিপোজিট আটকাবে — অ্যাডমিন ম্যানুয়ালি মেলাবেন, প্রয়োজনে কনসোল থেকে রেকর্ড মুছবেন |
| 10 | জমা লাভের বেশি claim অনুরোধ | অনুরোধ যাবে, approve বাতিল | Admin approve-এ accrued আবার হিসাব করে cap |
| 11 | একই বিনিয়োগে একাধিক pending claim | মোট approve জমা লাভ ছাড়াবে না | প্রতি approve-এ claimedAmount বাড়ে, due কমে; transaction-এ pending যাচাই |
| 12 | অন্যের investmentId দিয়ে claim | বাতিল | investments.userId == নিজের UID বাধ্যতামূলক |
| 13 | ইউজারের profits/referrals/notifications তৈরি | বাতিল | শুধু অ্যাডমিন create |
| 14 | ডিপোজিট approve দুইবার (ডাবল ক্রেডিট + ডাবল রেফারেল বোনাস) | দ্বিতীয়বার বাতিল | approve transaction-এ status pending যাচাই; বোনাস একই transaction-এ |
| 15 | উইথড্র approve/reject দুইবার, reject-এ ডাবল ফেরত | দ্বিতীয়বার বাতিল | transaction-এ pending যাচাই; ফেরত একই transaction-এ |
| 16 | claim approve/reject দুইবার | দ্বিতীয়বার বাতিল | transaction-এ pending যাচাই |
| 17 | approve-এর পর ডিপোজিট reject | বাতিল | rejectDeposit-এ pending যাচাই (এই ধাপে ঠিক করা) |
| 18 | ব্লক করা ইউজারের deposit/withdraw/invest/claim/trxIds তৈরি | বাতিল | notBlockedOrAdmin() সব create-এ |
| 19 | অন্য ইউজারের ডেটা পড়া/বদলানো, users list | বাতিল | get শুধু মালিক/অ্যাডমিন, list শুধু অ্যাডমিন |
| 20 | ইউজারের plans বদলানো, নিজেকে অ্যাডমিন করা | বাতিল | plans write শুধু অ্যাডমিন; admins client-write পুরো বন্ধ |
| 21 | সাইনআপে balance > 0 / ভুয়া phone / নিজেকে referredBy | বাতিল | create শর্তসমূহ (এই ধাপে শক্ত করা) |
| 22 | স্বাভাবিক ফ্লো: সাইনআপ, ডিপোজিট, বিনিয়োগ, উইথড্র hold, claim অনুরোধ | সফল হওয়ার কথা | অ্যাপের transaction-গুলো rules-এর শর্তের সঙ্গে মিলিয়ে দেখা; **emulator/লাইভ টেস্ট বাকি** |
| 23 | অ্যাডমিন approve ফ্লো (ডিপোজিট/claim/উইথড্র) | সফল হওয়ার কথা | isAdmin() = admins/{uid} আছে; blocked-check অ্যাডমিনকে আটকায় না |
| 24 | ঋণাত্মক/শূন্য/অসীম পরিমাণ | বাতিল | amount > 0 (উইথড্র ≥ 100), সর্বোচ্চ ৳1,00,00,000, type number |

## জানা সীমা (পথ A-তেও থাকবে)

- অ্যাডমিন অ্যাকাউন্ট হ্যাক হলে সব ব্যালেন্স ঝুঁকিতে; শক্ত পাসওয়ার্ড
  জরুরি। বড় আকারে আসল টাকার আগে Blaze + Cloud Functions সঠিক পথ।
- ফোন OTP যাচাই নেই; একই ব্যক্তি একাধিক অ্যাকাউন্ট খুলে রেফারেল
  বোনাস নিতে পারে (Sybil) — অ্যাডমিনকে নজর রাখতে হবে।
- অন্যের TrxID অনুমান করে আগে নিবন্ধন করলে আসল ডিপোজিট আটকাতে
  পারে (কেস 9); টাকা চুরি নয়, ঝামেলা মাত্র।
- ইউজার নিজের ব্যালেন্স নিজে কমিয়ে/পুড়িয়ে ফেলতে পারে (নিজের ক্ষতি),
  totalInvested ভুয়া বাড়াতে পারে ব্যালেন্স পুড়িয়ে — অন্যের টাকা
  বাড়ে না।
- মেয়াদ শেষে মূল টাকা auto-ফেরত হয় না; অ্যাডমিন সমন্বয় লাগবে।
- ডিপোজিট সত্যিই এসেছে কিনা rules জানে না — অ্যাডমিনকে TrxID,
  পরিমাণ, প্রাপক ও প্রেরকের নম্বর মিলিয়ে তবেই approve করতে হবে।

## ফাইল অবস্থা

- চূড়ান্ত rules: `firebase/firestore.rules` (250 লাইন)
- পুরনো rules ব্যাকআপ: `firebase/firestore.rules.v1.bak`
- খসড়া `firebase/firestore.rules.pathA.draft` এখন পুরনো খসড়া
  হিসেবেই আছে; চূড়ান্ত সংস্করণ উপরের ফাইলটাই।
- লাইভ Firebase / GitHub-এ এই ধাপে কিছু publish/push হয়নি।
