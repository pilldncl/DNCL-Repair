"use client";

import { useEffect, useMemo, useState } from "react";
import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { auth } from "@/lib/firebase";

const googleProvider = new GoogleAuthProvider();

export async function signInWithGoogle(): Promise<void> {
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "Unable to sign in with Google. Please try again.",
    );
  }
}

export async function signOutFromGoogle(): Promise<void> {
  try {
    await signOut(auth);
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? error.message
        : "Unable to sign out. Please try again.",
    );
  }
}

interface AuthState {
  user: User | null;
  loading: boolean;
  error: string | null;
  signOutUser: () => Promise<void>;
}

export function useAuthUser(enabled = true): AuthState {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const unsubscribe = onAuthStateChanged(
      auth,
      (currentUser) => {
        setUser(currentUser);
        setLoading(false);
      },
      (authError) => {
        setError(authError.message);
        setLoading(false);
      },
    );

    return () => unsubscribe();
  }, [enabled]);

  const signOutUser = useMemo(
    () => async () => {
      setError(null);
      try {
        await signOutFromGoogle();
      } catch (signOutError) {
        setError(
          signOutError instanceof Error
            ? signOutError.message
            : "Sign out failed.",
        );
      }
    },
    [],
  );

  if (!enabled) {
    return {
      user: null,
      loading: false,
      error: null,
      signOutUser: async () => undefined,
    };
  }

  return { user, loading, error, signOutUser };
}
