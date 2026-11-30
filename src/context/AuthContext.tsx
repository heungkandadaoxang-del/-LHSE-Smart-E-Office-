import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  onIdTokenChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { ApiError, clearInMemorySessionId, createEnterpriseApi, EnterpriseApi } from '../services/apiClient';
import { OrganizationRecord, UserAccountRecord, WorkspaceMode } from '../phase1/types';
import { demoStore } from '../phase1/demoStore';

interface AuthContextValue {
  mode: WorkspaceMode;
  firebaseUser: User | null;
  currentUser: UserAccountRecord | null;
  organization: OrganizationRecord | null;
  loading: boolean;
  authError: string | null;
  popupBlocked: boolean;
  api: EnterpriseApi;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  enterDemoPreview: () => void;
  exitWorkspace: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isAutostartDemo(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

function formatFriendlyAuthError(error: unknown): { message: string; isPopupBlocked: boolean } {
  if (error instanceof ApiError) {
    if (error.code === 'UNAUTHORIZED_USER_REGISTRATION_DISABLED') {
      return {
        message:
          'ບັນຊີ Google ນີ້ຍັງບໍ່ໄດ້ຮັບການອະນຸຍາດໃນລະບົບ IAM (ປິດການລົງທະບຽນອັດຕະໂນມັດ) — ກະລຸນາຕິດຕໍ່ຜູ້ບໍລິຫານ HR ຫຼື Admin ເພື່ອລົງທະບຽນລ່ວງໜ້າ. / This Google account is not pre-authorized in LHSE IAM (self-registration is disabled).',
        isPopupBlocked: false,
      };
    }
    if (error.code === 'ACCOUNT_INACTIVE') {
      return {
        message:
          'ບັນຊີຜູ້ໃຊ້ນີ້ຖືກປິດການໃຊ້ງານຊົ່ວຄາວ (INACTIVE). / This enterprise account is inactive.',
        isPopupBlocked: false,
      };
    }
    if (error.code === 'DATABASE_UNAVAILABLE' || error.code === 'AUTH_PROVIDER_UNAVAILABLE' || error.status === 503) {
      return {
        message:
          'ລະບົບຖານຂໍ້ມູນ ຫຼື ຜູ້ໃຫ້ບໍລິການຢືນຢັນຕົວຕົນບໍ່ສາມາດເຊື່ອມຕໍ່ໄດ້ຊົ່ວຄາວ (503 Service Unavailable). / Database or identity provider is temporarily unavailable (503).',
        isPopupBlocked: false,
      };
    }
    if (error.code === 'SESSION_REVOKED' || error.code === 'TOKEN_REVOKED') {
      return {
        message:
          'Session ຂອງທ່ານຖືກຖອນສິດແລ້ວ — ກະລຸນາເຂົ້າສູ່ລະບົບໃໝ່. / Your session has been revoked. Please sign in again.',
        isPopupBlocked: false,
      };
    }
    return { message: error.message, isPopupBlocked: false };
  }

  const fbCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  if (fbCode === 'auth/popup-blocked') {
    return {
      message:
        'Browser ບລັອກໜ້າຕ່າງ Popup ຂອງ Google — ກະລຸນາອະນຸຍາດ Popup ຫຼື ກົດເຂົ້າສູ່ລະບົບແບບ Redirect. / Browser blocked Google Sign-In popup. Use Redirect Sign-In below.',
      isPopupBlocked: true,
    };
  }
  if (fbCode === 'auth/popup-closed-by-user' || fbCode === 'auth/cancelled-popup-request') {
    return {
      message: 'ການເຂົ້າສູ່ລະບົບຖືກຍົກເລີກກ່ອນສຳເລັດ. / Sign-in popup was closed before completing.',
      isPopupBlocked: false,
    };
  }
  if (fbCode === 'auth/unauthorized-domain') {
    return {
      message:
        'ໂດເມນນີ້ຍັງບໍ່ຢູ່ໃນ Firebase Authorized Domains. / Current preview domain is not in Firebase Authorized Domains.',
      isPopupBlocked: false,
    };
  }
  if (fbCode === 'auth/network-request-failed') {
    return {
      message: 'ການເຊື່ອມຕໍ່ເຄືອຂ່າຍຂັດຂ້ອງ ກະລຸນາລອງໃໝ່. / Network error during Google Sign-In.',
      isPopupBlocked: false,
    };
  }

  return {
    message: error instanceof Error ? error.message : 'Unable to complete authentication.',
    isPopupBlocked: false,
  };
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
  const [popupBlocked, setPopupBlocked] = useState<boolean>(false);
  const idTokenRef = useRef<string | null>(null);
  const syncingUidRef = useRef<string | null>(null);

  const getToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    if (!auth.currentUser) return null;
    const token = await auth.currentUser.getIdToken(forceRefresh);
    idTokenRef.current = token;
    return token;
  }, []);

  const handleAuthExpired = useCallback(() => {
    idTokenRef.current = null;
    clearInMemorySessionId();
    setCurrentUser(null);
    setOrganization(null);
    setMode('unauthenticated');
    setAuthError('Session ໝົດອາຍຸ ຫຼື ຖືກຖອນສິດ ກະລຸນາເຂົ້າສູ່ລະບົບໃໝ່. / Session expired or revoked. Please sign in again.');
    signOut(auth).catch(() => undefined);
  }, []);

  const api = useMemo(
    () => createEnterpriseApi({ mode, getToken, onAuthExpired: handleAuthExpired }),
    [mode, getToken, handleAuthExpired],
  );

  const syncLiveProfile = useCallback(async (user: User, forceRefresh = false) => {
    if (syncingUidRef.current === user.uid && !forceRefresh) {
      return;
    }
    syncingUidRef.current = user.uid;
    try {
      const token = await user.getIdToken(forceRefresh);
      idTokenRef.current = token;
      const liveApi = createEnterpriseApi({
        mode: 'live',
        getToken: async (refresh = false) => user.getIdToken(refresh),
      });
      const me = await liveApi.getMe();
      setCurrentUser(me.user);
      setOrganization(me.organization);
      setMode('live');
      setAuthError(null);
      setPopupBlocked(false);
    } catch (error) {
      console.error('Failed to sync authenticated profile:', error);
      const formatted = formatFriendlyAuthError(error);
      setAuthError(formatted.message);
      setPopupBlocked(formatted.isPopupBlocked);
      setCurrentUser(null);
      setOrganization(null);
      setMode('unauthenticated');
      idTokenRef.current = null;
      clearInMemorySessionId();
      // Ensure unauthorized or rejected Google accounts are immediately signed out of Firebase client state
      await signOut(auth).catch(() => undefined);
    } finally {
      syncingUidRef.current = null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    getRedirectResult(auth).catch((error) => {
      if (!active) return;
      const formatted = formatFriendlyAuthError(error);
      setAuthError(formatted.message);
    });

    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (!active) return;
      setFirebaseUser(user);
      if (user) {
        setLoading(true);
        await syncLiveProfile(user);
        if (active) setLoading(false);
      } else {
        idTokenRef.current = null;
        if (active) setLoading(false);
      }
    });

    const unsubscribeToken = onIdTokenChanged(auth, async (user) => {
      if (!active) return;
      if (user) {
        try {
          idTokenRef.current = await user.getIdToken();
        } catch {
          idTokenRef.current = null;
        }
      } else {
        idTokenRef.current = null;
      }
    });

    return () => {
      active = false;
      unsubscribeAuth();
      unsubscribeToken();
    };
  }, [syncLiveProfile]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setPopupBlocked(false);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      await syncLiveProfile(cred.user, true);
    } catch (error) {
      const formatted = formatFriendlyAuthError(error);
      setAuthError(formatted.message);
      setPopupBlocked(formatted.isPopupBlocked);
    } finally {
      setLoading(false);
    }
  }, [syncLiveProfile]);

  const signInWithGoogleRedirect = useCallback(async () => {
    setAuthError(null);
    setPopupBlocked(false);
    setLoading(true);
    try {
      await signInWithRedirect(auth, googleAuthProvider);
    } catch (error) {
      const formatted = formatFriendlyAuthError(error);
      setAuthError(formatted.message);
      setLoading(false);
    }
  }, []);

  const enterDemoPreview = useCallback(() => {
    setAuthError(null);
    setPopupBlocked(false);
    setCurrentUser(demoStore.listUsers()[0]);
    setOrganization(demoStore.getSettings());
    setMode('demo');
  }, []);

  const exitWorkspace = useCallback(async () => {
    if (mode === 'live' && firebaseUser) {
      await api.logout().catch(() => undefined);
    }
    idTokenRef.current = null;
    clearInMemorySessionId();
    if (firebaseUser) {
      await signOut(auth).catch(() => undefined);
    }
    setCurrentUser(null);
    setOrganization(null);
    setMode('unauthenticated');
  }, [mode, firebaseUser, api]);

  const refreshProfile = useCallback(async () => {
    if (mode === 'live' && firebaseUser) {
      await syncLiveProfile(firebaseUser, true);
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
        popupBlocked,
        api,
        signInWithGoogle,
        signInWithGoogleRedirect,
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
