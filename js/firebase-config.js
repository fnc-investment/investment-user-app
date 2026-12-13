// Firebase config — project: investment (investment-3e570)
// এটি পাবলিক ওয়েব config, কোডে রাখা নিরাপদ। আসল নিরাপত্তা
// Firestore Security Rules দিয়ে হয় (firebase/firestore.rules)।
// এই ফাইলটি user-app ও admin-app দুই জায়গাতেই একই রাখুন।
const firebaseConfig = {
  apiKey: "AIzaSyAj2pnY_2w5ANnjv3xykbEW1-RjPerD3YM",
  authDomain: "investment-3e570.firebaseapp.com",
  projectId: "investment-3e570",
  storageBucket: "investment-3e570.firebasestorage.app",
  messagingSenderId: "409808870755",
  appId: "1:409808870755:web:3269fd11d026a38eb70756"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
