import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getAnalytics, isSupported } from "firebase/analytics";

// VelorisCharts' own Firebase project: its accounts are separate from TradePilot's (the backend is shared
// and tells the two apart by the project a sign-in token comes from)
const firebaseConfig = {
  apiKey: "AIzaSyBOuPGsNJoyB7OLlWTqT3Brma4nMsyjmgk",
  authDomain: "velorischarts.firebaseapp.com",
  projectId: "velorischarts",
  storageBucket: "velorischarts.firebasestorage.app",
  messagingSenderId: "441995506977",
  appId: "1:441995506977:web:c4107a31c32ae777417a60",
  measurementId: "G-PMF6VBEFPY"
};

// Initialize Firebase
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

// Initialize Analytics conditionally (only in browser and if supported)
const analytics = typeof window !== 'undefined' ? isSupported().then(yes => yes ? getAnalytics(app) : null) : null;

export { auth, db, googleProvider, analytics };
