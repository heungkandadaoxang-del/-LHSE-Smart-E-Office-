import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { createEnterpriseApi, EnterpriseApi } from '../services/apiClient';
import { OrganizationRecord, UserAccountRecord, WorkspaceMode } from '../phase1/types';
import { demoStore } from '../phase1/demoStore';

interface AuthContextValue {
  mode: WorkspaceMode;
  firebaseUser: User | null;
  currentUser: UserAccountRecord | null;
  organization: OrganizationRecord | null;
  loading: boolean;
  authError: string | null;
  api: EnterpriseApi;
  signInWithGoogle: () => Promise<void>;
  enterDemoPreview: () => void;
  exitWorkspace: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isAutostartDemo(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [mode, setMode] = useState<WorkspaceMode>(() => (isAutostartDemo() ? 'demo' : 'unauthenticated'));
  const [currentUser, setCurrentUser] = useState<UserAccountRecord | null>(() =>
    isAutostartDemo() ? demoStore.listUsers()[0] : null,
  );
  const [organization, setOrganization] = useState<OrganizationRecord | null>(() =>
    isAutostartDemo() ? demoStore.getSettings() : null,
  );
  const [loading, setLoading] = useState<boolean>(() => !isAutostartDemo());
  const [authError, setAuthError] = useState<string | null>(null);
  const idTokenRef = useRef<string | null>(null);

  const getToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    const token = await auth.currentUser.getIdToken();
    idTokenRef.current = token;
    return token;
  }, []);

  const api = useMemo(
    () => createEnterpriseApi({ mode, getToken }),
    [mode, getToken],
  );

  const syncLiveProfile = useCallback(async (user: User) => {
    try {
      const token = await user.getIdToken();
      idTokenRef.current = token;
      const liveApi = createEnterpriseApi({ mode: 'live', getToken: async () => user.getIdToken() });
      const me = await liveApi.getMe();
      setCurrentUser(me.user);
      setOrganization(me.organization);
      setMode('live');
      setAuthError(null);
    } catch (error) {
      console.error('Failed to sync authenticated profile:', error);
      setAuthError(
        error instanceof Error ? error.message : 'Unable to initialize your account profile.',
      );
      setMode('unauthenticated');
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        setLoading(true);
        await syncLiveProfile(user);
        setLoading(false);
      } else {
        idTokenRef.current = null;
        setLoading(false);
      }
    });
    return () => unsubscribe();
  }, [syncLiveProfile]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      await syncLiveProfile(cred.user);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Google Sign-In failed.';
      setAuthError(msg);
    } finally {
      setLoading(false);
    }
  }, [syncLiveProfile]);

  const enterDemoPreview = useCallback(() => {
    setAuthError(null);
    setCurrentUser(demoStore.listUsers()[0]);
    setOrganization(demoStore.getSettings());
    setMode('demo');
  }, []);

  const exitWorkspace = useCallback(async () => {
    idTokenRef.current = null;
    if (firebaseUser) {
      await signOut(auth);
    }
    setCurrentUser(null);
    setOrganization(null);
    setMode('unauthenticated');
  }, [firebaseUser]);

  const refreshProfile = useCallback(async () => {
    if (mode === 'live' && firebaseUser) {
      await syncLiveProfile(firebaseUser);
    } else if (mode === 'demo') {
      setCurrentUser(demoStore.listUsers()[0]);
      setOrganization(demoStore.getSettings());
    }
  }, [mode, firebaseUser, syncLiveProfile]);

  return (
    <AuthContext.Provider
      value={{
        mode,
        firebaseUser,
        currentUser,
        organization,
        loading,
        authError,
        api,
        signInWithGoogle,
        enterDemoPreview,
        exitWorkspace,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
