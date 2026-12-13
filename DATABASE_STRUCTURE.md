# ডাটাবেস স্ট্রাকচার (Firestore)

সব তারিখ Firestore Timestamp। টাকার পরিমাণ টাকায় (BDT), সংখ্যা হিসেবে।

## users/{uid}
ইউজারের প্রোফাইল ও ব্যালেন্স। Document ID = Firebase Auth UID।
```json
{
  "name": "Rahim Uddin",
  "phone": "01712345678",
  "balance": 1500,
  "totalInvested": 5000,
  "totalProfit": 350,
  "referralCode": "INV-ABC123",
  "referredBy": "xYzUidOfReferrer",
  "status": "active",
  "createdAt": "<Timestamp>"
}
```
`status`: `active` | `blocked`। `referredBy` না থাকলে `null`।

## admins/{uid}
থাকলেই ওই UID অ্যাডমিন। শুধু Firebase Console থেকে তৈরি করা যায়।
```json
{ "role": "admin" }
```

## plans/{planId}
```json
{
  "name": "Starter Plan",
  "profitPercent": 1.5,
  "profitPeriod": "daily",
  "minAmount": 500,
  "maxAmount": 50000,
  "durationDays": 30,
  "status": "active",
  "createdAt": "<Timestamp>"
}
```
`profitPeriod`: `daily` | `weekly` | `monthly`। `status`: `active` | `off`।

## deposits/{depositId}
```json
{
  "userId": "uid123",
  "userPhone": "01712345678",
  "amount": 1000,
  "method": "bKash",
  "trxId": "9HX7K2LMNP",
  "status": "pending",
  "createdAt": "<Timestamp>",
  "reviewedAt": "<Timestamp>"
}
```
`method`: `bKash` | `Nagad` | `Rocket`।
`status`: `pending` | `approved` | `rejected`।

## withdrawals/{withdrawalId}
অনুরোধের সময়ই টাকা ব্যালেন্স থেকে hold (কাটা) হয়।
Approve = hold চূড়ান্ত, Reject = টাকা ফেরত।
```json
{
  "userId": "uid123",
  "userPhone": "01712345678",
  "amount": 500,
  "method": "Nagad",
  "accountNumber": "01812345678",
  "status": "pending",
  "createdAt": "<Timestamp>",
  "reviewedAt": "<Timestamp>"
}
```

## investments/{investmentId}
```json
{
  "userId": "uid123",
  "planId": "planId456",
  "planName": "Starter Plan",
  "amount": 5000,
  "profitPercent": 1.5,
  "profitPeriod": "daily",
  "durationDays": 30,
  "claimedAmount": 225,
  "status": "active",
  "startDate": "<Timestamp>",
  "lastClaimedAt": "<Timestamp>",
  "createdAt": "<Timestamp>"
}
```
প্ল্যানের শর্ত বিনিয়োগের সময় কপি করে রাখা হয়, যাতে পরে প্ল্যান বদলালেও
পুরনো বিনিয়োগের হিসাব না বদলায়। `status`: `active` | `completed`।

## referrals/{referralId}
রেফার করা ইউজারের ডিপোজিট অনুমোদিত হলে তৈরি হয় (প্রতি ডিপোজিটে একবার)।
```json
{
  "referrerId": "uidOfReferrer",
  "referredUserId": "uid123",
  "depositId": "depositId789",
  "depositAmount": 1000,
  "percent": 5,
  "bonus": 50,
  "createdAt": "<Timestamp>"
}
```

## notifications/{notificationId}
`userId` নির্দিষ্ট ইউজারের UID, অথবা সবার জন্য `"all"`।
```json
{
  "userId": "all",
  "title": "নতুন প্ল্যান চালু",
  "message": "Starter Plan এখন চালু আছে।",
  "createdAt": "<Timestamp>"
}
```

## profits/{profitId}
লাভ ক্লেইম ও অ্যাডমিনের ব্যালেন্স সমন্বয়ের হিস্ট্রি।
```json
{
  "userId": "uid123",
  "investmentId": "investmentId456",
  "planName": "Starter Plan",
  "amount": 75,
  "createdAt": "<Timestamp>"
}
```

## referralCodes/{code}
রেফারেল কোড থেকে UID খোঁজার জন্য (অন্যের প্রোফাইল না পড়েই)।
```json
{ "uid": "uid123" }
```

## trxIds/{trxId}
ব্যবহৃত Transaction ID — একই TrxID দিয়ে দ্বিতীয় ডিপোজিট ঠেকাতে।
```json
{ "userId": "uid123", "createdAt": "<Timestamp>" }
```
