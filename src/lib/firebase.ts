import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

// VelorisCharts' own Firebase project (velorischarts-sign-in, since 13 Dec 2026: the first one, velorischarts,
// was suspended by Google): its accounts are separate from TradePilot's (the backend is shared and tells
// the two apart by the project a sign-in token comes from: VELORIS_FIREBASE_PROJECT_ID)
const firebaseConfig = {
  apiKey: "AIzaSyB8KU5eZ0hf5gXNKm2Z-574-o4ClEWlMgo",
  authDomain: "velorischarts-sign-in.firebaseapp.com",
  projectId: "velorischarts-sign-in",
  storageBucket: "velorischarts-sign-in.firebasestorage.app",
  messagingSenderId: "888348954422",
  appId: "1:888348954422:web:bc6a2b9c92b9e576c2ed97",
};

// Initialize Firebase
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

// Initialize Analytics conditionally (only in browser and if supported)
// (no Google Analytics in this project: sign-in only)
const analytics = null;

export { auth, db, googleProvider, analytics };
