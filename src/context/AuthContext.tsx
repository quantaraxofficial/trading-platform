'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { 
  onAuthStateChanged, 
  User, 
  signInWithPopup, 
  signInWithCredential,
  GoogleAuthProvider,
  signOut, 
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail
} from 'firebase/auth';
import { auth, googleProvider } from '@/lib/firebase';
import { backendFetch, BACKEND_URL } from "@/lib/backend";
import { visitorId } from "@/lib/visitor";
import { setAccess, setSignedOut, setNotPremium, refreshAccess, accessAge } from "@/lib/access";
import { noteArrival, arrivalInfo } from "@/app/lib/arrival";
import { inApp, postToApp, onAppCommand } from "@/app/lib/appBridge";
import { reportFailure } from "@/lib/requestTracker";
// A failed Google sign-in in the phone app, for the admin's Failed requests
const appSignInFailed = (code: string, message: string) => reportFailure({ path: "/app/google-sign-in", method: "UI", status_code: 0, reason_code: code, reason_message: message });

// (a Google sign-in this page asked the phone app for is under way)
let googlePending = false;

interface AuthContextType {
  user: User | null;
  userData: any | null;
  loading: boolean;
  signInWithGoogle: () => Promise<boolean>; // false when the Google window was closed
  signUp: (email: string, pass: string, name: string, phone: string, emailUpdates?: boolean) => Promise<void>;
  signIn: (email: string, pass: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  userData: null,
  loading: true,
  signInWithGoogle: async () => false,
  signUp: async () => {},
  signIn: async () => {},
  resetPassword: async () => {},
  logout: async () => {},
});

// Accounts made in admin with a user ID instead of an email sign in to Firebase as
// <id>@USER_ID_DOMAIN (a reserved domain no mail goes to). Same rule as backend/core/access.py
export const USER_ID_DOMAIN = 'id.tradepilot.invalid';
export const signInEmail = (login: string) => {
  const s = login.trim().toLowerCase();
  return s.includes('@') ? s : `${s}@${USER_ID_DOMAIN}`;
};

// Firebase's error codes as messages for the sign-in / sign-up forms
function authErrorMessage(error: any): string {
  switch (error?.code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials': return 'Incorrect email / user ID or password.';
    case 'auth/invalid-email': return "That email address or user ID isn't valid.";
    case 'auth/user-disabled': return 'This account has been disabled.';
    case 'auth/too-many-requests': return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/email-already-in-use': return 'An account with this email already exists. Sign in instead.';
    case 'auth/weak-password': return 'Choose a stronger password (at least 6 characters).';
    case 'auth/network-request-failed': return "Couldn't reach the sign-in service. Check your connection and try again.";
    case 'auth/operation-not-allowed': return "Email sign-in isn't enabled for this site.";
    default: return `Sign-in failed. Please try again.${error?.code ? ` (${String(error.code).replace('auth/', '')})` : ''}`;
  }
}

// The session key the server issued this browser (kept across reloads)
const storedKey = () => { try { return localStorage.getItem('tv_session_key') || ''; } catch { return ''; } };
const keepKey = (res: any) => {
  if (res && typeof res.session_key === 'string' && res.session_key) {
    try { localStorage.setItem('tv_session_key', res.session_key); } catch { /* ignore */ }
  }
};

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [userData, setUserData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  // This browser's session key: issued by the server at sign-in (a cryptographic random value) and
  // kept here; null until it's been read
  const [sessionKey, setSessionKey] = useState<string | null>(null);

  useEffect(() => {
    // where this visitor came from (an ad, a referral, a link…), sent with their sign-up
    noteArrival();
    try { setSessionKey(localStorage.getItem('tv_session_key') || ''); } catch { setSessionKey(''); }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      let activeUser = fbUser;
      if (!activeUser) {
        const savedMockUser = localStorage.getItem('tv_mock_user');
        if (savedMockUser) {
          try {
            activeUser = JSON.parse(savedMockUser);
          } catch {
            activeUser = null;
          }
        }
      }

      // Without a session key yet (a first sign-in, or a browser whose data was cleared) they count
      // as signed in only once the server has issued one: everything that loads with `user`
      // (drawings, chart state, templates) asked without it, was refused (401) and showed an empty
      // chart, drawings gone until the next reload, and nothing drawn meanwhile was saved
      const waitForKey = !!activeUser && !storedKey();
      if (!waitForKey) setUser(activeUser);

      if (activeUser && sessionKey !== null) {
        try {
          // Sync with Django API
          const syncRes = await fetch(`${BACKEND_URL}/api/users/sync/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              uid: activeUser.uid,
              name: activeUser.displayName || 'Trader',
              email: activeUser.email,
              phone: '',
              session_key: storedKey(),
              visitor_id: visitorId(),   // (the signed-out visitor this browser was: Site analytics)
              arrival: arrivalInfo(),
              id_token: fbUser ? await fbUser.getIdToken() : undefined
            })
          });
          
          if (!syncRes.ok) {
            console.warn('[Auth] Sync failed (SQLite lock?), ignoring:', syncRes.status);
          } else {
            const syncResult = await syncRes.json();
            keepKey(syncResult);
            
            if (syncResult.limit_reached) {
              // One device per account: signed in elsewhere, so not here (DeviceLimitDialog says why)
              window.dispatchEvent(new CustomEvent("tv:device-limit", { detail: { message: syncResult.message } }));
              if (fbUser) {
                await signOut(auth);
              } else {
                localStorage.removeItem('tv_mock_user');
                setUser(null);
              }
              setLoading(false);
              return;
            }
          }
          if (waitForKey) setUser(activeUser);
          
        // Fetch full profile from Django
          const profileRes = await backendFetch(`${BACKEND_URL}/api/users/user/${activeUser.uid}/`);
          const profileData = await profileRes.json();
          setUserData(profileData);
          // The server answered without their profile (e.g. a refused session): the free plan
          if (profileData?.access) setAccess(profileData.access); else setNotPremium();
        } catch (error) {
          if (waitForKey) setUser(activeUser);
          console.error("Error syncing with Django", error);
          setAccess(null);   // not known: nothing limited rather than a premium user held to the free plan
        }
      } else {
        setUserData(null);
        setSignedOut();
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [sessionKey]);

  // The subscription is read again when they come back to the tab (a renewal made in admin
  // meanwhile unlocks things without a reload)
  useEffect(() => {
    if (!user?.uid) return;
    const uid = user.uid;
    const onBack = () => { if (document.visibilityState === 'visible' && accessAge() > 60_000) refreshAccess(uid); };
    window.addEventListener('focus', onBack);
    document.addEventListener('visibilitychange', onBack);
    return () => { window.removeEventListener('focus', onBack); document.removeEventListener('visibilitychange', onBack); };
  }, [user?.uid]);

  // The phone app: Google sign-in done from another of its pages (its sign-in page) signs this one in too
  useEffect(() => {
    if (!inApp()) return;
    return onAppCommand(c => {
      if (c.type === 'googleToken' && c.token && !googlePending && !auth.currentUser)
        signInWithCredential(auth, GoogleAuthProvider.credential(c.token)).catch((e: any) => appSignInFailed("app_google_token_refused", `Google's token from the app's other page was refused: ${e?.code || e?.message || "error"}`));
    });
  }, []);

  const signInWithGoogle = async () => {
    // In the phone app Google refuses its sign-in inside the app's WebView: the app opens it in the
    // phone's browser (/app-google) and hands back Google's token, which signs in here
    if (inApp()) {
      if (!(window as any).TradePilotAndroid && !(window as any).webkit?.messageHandlers?.tradepilot) {
        appSignInFailed("app_google_no_bridge", "Google sign-in in an app without the bridge (an old app version)");
        throw new Error("Update the app to sign in with Google, or sign in with your email and password.");
      }
      googlePending = true;
      const token = await new Promise<string | null>(resolve => {
        let got = false;
        const off = onAppCommand(c => { if (c.type === 'googleToken') { got = true; off(); resolve(c.token || null); } });
        postToApp('googleSignIn');
        setTimeout(() => { if (!got) { off(); appSignInFailed("app_google_timeout", "No answer from the phone's browser within 5 minutes (sign-in left, or the app wasn't brought back)"); resolve(null); } }, 5 * 60_000);
      }).finally(() => { googlePending = false; });
      if (!token) return false;
      try {
        await signInWithCredential(auth, GoogleAuthProvider.credential(token));
        return true;
      } catch (error: any) {
        appSignInFailed("app_google_token_refused", `Firebase refused Google's token: ${error?.code || error?.message || "error"}`);
        throw new Error(authErrorMessage(error));
      }
    }
    try {
      await signInWithPopup(auth, googleProvider);
      return true;
    } catch (error: any) {
      // Closing the Google window isn't an error worth showing
      if (error?.code === 'auth/popup-closed-by-user' || error?.code === 'auth/cancelled-popup-request') return false;
      if (error?.code === 'auth/popup-blocked') throw new Error('The sign-in window was blocked. Allow pop-ups for this site and try again.');
      throw new Error(authErrorMessage(error));
    }
  };

  const signUp = async (email: string, pass: string, name: string, phone: string, emailUpdates = false) => {
    try {
      const res = await createUserWithEmailAndPassword(auth, email, pass);
      await updateProfile(res.user, { displayName: name });

      // Sync with Django API
      await fetch(`${BACKEND_URL}/api/users/sync/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: res.user.uid,
          name,
          email,
          phone,
          email_updates: emailUpdates === true,   // (the sign-up form's opt-in for our emails)
          session_key: storedKey(),
              visitor_id: visitorId(),   // (the signed-out visitor this browser was: Site analytics)
          arrival: arrivalInfo(),
          id_token: await res.user.getIdToken()
        })
      }).then(r => (r.ok ? r.json() : null)).then(keepKey).catch(() => {});
    } catch (error: any) {
      // A failed sign-up is shown to the user (no local stand-in account)
      throw new Error(authErrorMessage(error));
    }
  };

  // Forgot password: Firebase emails a link to set a new one (an unknown email is not revealed)
  const resetPassword = async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (error: any) {
      if (error?.code === 'auth/user-not-found') return;
      throw new Error(authErrorMessage(error));
    }
  };

  // `login` is an email or a user ID
  const signIn = async (login: string, pass: string) => {
    try {
      await signInWithEmailAndPassword(auth, signInEmail(login), pass);
    } catch (error: any) {
      // A wrong password etc. is an error on the form, never a local stand-in account
      throw new Error(authErrorMessage(error));
    }
  };

  const logout = async () => {
    try {
      // the server ends this device's session too, so the account can be signed in on another one
      const key = storedKey(), uid = user?.uid;
      if (key && uid) {
        await fetch(`${BACKEND_URL}/api/users/sign-out/${encodeURIComponent(uid)}/`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_key: key }),
        }).catch(() => {});
      }
      localStorage.removeItem('tv_mock_user');
      localStorage.removeItem('tv_session_key');   // the next sign-in is issued a new one
      await signOut(auth);
      setUser(null);
    } catch (error) {
      console.error("Error signing out", error);
    }
  };

  return (
    <AuthContext.Provider value={{ user, userData, loading, signInWithGoogle, signUp, signIn, resetPassword, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
