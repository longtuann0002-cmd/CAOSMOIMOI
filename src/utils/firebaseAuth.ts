import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  sendPasswordResetEmail,
  User as FirebaseUser
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  collection,
  getDocs
} from 'firebase/firestore';
import { getFirebaseConfig } from './firebasePush';

export interface AppUserProfile {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: 'admin' | 'staff';
  avatar: string;
  active?: boolean;
  createdAt?: string;
}

function getFirebaseInstances() {
  const config = getFirebaseConfig();
  const app = getApps().length > 0 ? getApp() : initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  return { app, auth, db };
}

export function usernameToEmail(usernameOrEmail: string): string {
  const raw = (usernameOrEmail || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.includes('@')) return raw;
  const clean = raw.replace(/[^a-z0-9._-]/g, '');
  return clean ? `${clean}@caos.local` : '';
}

export function emailToUsername(email?: string | null): string {
  if (!email) return '';
  return email.endsWith('@caos.local') ? email.replace('@caos.local', '') : email;
}

export function translateFirebaseAuthError(err: any): string {
  const code = err?.code || '';
  const msg = String(err?.message || '');
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Tên tài khoản hoặc mật khẩu không chính xác!';
  }
  if (code === 'auth/too-many-requests') {
    return 'Bạn đã nhập sai quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.';
  }
  if (code === 'auth/user-disabled') {
    return 'Tài khoản này đã bị Quản trị viên tạm khóa.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Chưa bật phương thức đăng nhập Email/Mật khẩu trên Firebase Console (Authentication -> Sign-in method).';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Bạn đã đóng cửa sổ đăng nhập Google.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Trình duyệt đã chặn cửa sổ pop-up. Đang chuyển sang đăng nhập cùng trang...';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Tên miền web chưa được cấp phép trong Firebase Console (Authentication -> Settings -> Authorized domains).';
  }
  if (code === 'auth/network-request-failed') {
    return 'Lỗi kết nối mạng. Vui lòng kiểm tra Internet và thử lại.';
  }
  if (code === 'auth/weak-password') {
    return 'Mật khẩu phải có ít nhất 6 ký tự.';
  }
  if (msg) return msg;
  return 'Đăng nhập thất bại. Vui lòng thử lại!';
}

export async function fetchUserProfile(uid: string, fallbackEmail?: string | null): Promise<AppUserProfile | null> {
  const { db } = getFirebaseInstances();
  const snap = await getDoc(doc(db, 'caos_users', uid));
  if (snap.exists()) {
    const data = snap.data();
    return {
      id: uid,
      username: data.username || emailToUsername(data.email || fallbackEmail),
      email: data.email || fallbackEmail || '',
      fullName: data.fullName || 'Thành viên',
      role: data.role === 'admin' ? 'admin' : 'staff',
      avatar: data.avatar || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&h=100&fit=crop&crop=faces',
      active: data.active !== false,
      createdAt: data.createdAt
    };
  }
  return null;
}

export async function fetchAllUsersFromFirestore(): Promise<AppUserProfile[]> {
  const { db } = getFirebaseInstances();
  const snap = await getDocs(collection(db, 'caos_users'));
  const list: AppUserProfile[] = [];
  snap.forEach((d) => {
    const data = d.data();
    list.push({
      id: d.id,
      username: data.username || emailToUsername(data.email),
      email: data.email || '',
      fullName: data.fullName || 'Thành viên',
      role: data.role === 'admin' ? 'admin' : 'staff',
      avatar: data.avatar || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&h=100&fit=crop&crop=faces',
      active: data.active !== false,
      createdAt: data.createdAt
    });
  });
  return list.sort((a, b) => (a.role === 'admin' && b.role !== 'admin' ? -1 : 1));
}

export async function loginWithFirebase(usernameOrEmail: string, password: string): Promise<AppUserProfile> {
  const { auth } = getFirebaseInstances();
  const email = usernameToEmail(usernameOrEmail);
  if (!email) {
    throw new Error('Tên tài khoản không hợp lệ!');
  }
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const profile = await fetchUserProfile(cred.user.uid, cred.user.email);
  if (!profile) {
    await signOut(auth);
    throw new Error('Tài khoản chưa được cấp quyền trên hệ thống. Vui lòng liên hệ Quản trị viên.');
  }
  if (profile.active === false) {
    await signOut(auth);
    throw new Error('Tài khoản của bạn đã bị tạm khóa. Vui lòng liên hệ Quản trị viên.');
  }
  return profile;
}

async function resolveAuthorizedUser(fbUser: FirebaseUser): Promise<AppUserProfile> {
  const { auth, db } = getFirebaseInstances();
  const userEmail = (fbUser.email || '').toLowerCase();

  let profile = await fetchUserProfile(fbUser.uid, userEmail);
  if (!profile && userEmail) {
    // Check if Admin pre-registered this Gmail in caos_users by email
    const all = await getDocs(collection(db, 'caos_users'));
    let matchedDoc: any = null;
    all.forEach((d) => {
      const data = d.data();
      if ((data.email || '').toLowerCase() === userEmail) {
        matchedDoc = { id: d.id, ...data };
      }
    });
    if (matchedDoc) {
      const migrated = {
        username: matchedDoc.username || userEmail,
        email: userEmail,
        fullName: matchedDoc.fullName || fbUser.displayName || 'Thành viên',
        role: matchedDoc.role === 'admin' ? 'admin' : 'staff',
        avatar: matchedDoc.avatar || fbUser.photoURL || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&h=100&fit=crop&crop=faces',
        active: matchedDoc.active !== false,
        createdAt: matchedDoc.createdAt || new Date().toISOString()
      };
      await setDoc(doc(db, 'caos_users', fbUser.uid), migrated, { merge: true });
      profile = { id: fbUser.uid, ...migrated };
    }
  }

  if (!profile) {
    await signOut(auth);
    throw new Error(`Email "${userEmail}" chưa được Quản trị viên cấp quyền truy cập. Vui lòng yêu cầu Admin thêm email này trong mục Quản lý tài khoản.`);
  }
  if (profile.active === false) {
    await signOut(auth);
    throw new Error('Tài khoản của bạn đã bị tạm khóa.');
  }
  return profile;
}

export async function loginWithGoogleFirebase(): Promise<AppUserProfile | null> {
  const { auth } = getFirebaseInstances();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    return await resolveAuthorizedUser(cred.user);
  } catch (err: any) {
    if (err?.code === 'auth/popup-blocked' || err?.code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export async function logoutFirebase(): Promise<void> {
  const { auth } = getFirebaseInstances();
  await signOut(auth);
}

export function subscribeFirebaseAuth(
  onUser: (profile: AppUserProfile | null, fbUser: FirebaseUser | null, authError?: string) => void
): () => void {
  const { auth } = getFirebaseInstances();
  getRedirectResult(auth).catch((err) => {
    console.warn('Redirect sign-in warning:', err);
  });

  return onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) {
      onUser(null, null);
      return;
    }
    try {
      const profile = await resolveAuthorizedUser(fbUser);
      onUser(profile, fbUser);
    } catch (e: any) {
      console.warn('Error loading auth profile:', e);
      onUser(null, null, translateFirebaseAuthError(e));
    }
  });
}

export async function changeOwnPasswordFirebase(currentPassword: string, newPassword: string): Promise<void> {
  const { auth } = getFirebaseInstances();
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Không tìm thấy phiên đăng nhập hiện tại.');
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

export async function updateOwnProfileInFirestore(
  uid: string,
  updates: Partial<Pick<AppUserProfile, 'fullName' | 'avatar'>>
): Promise<void> {
  const { db } = getFirebaseInstances();
  await setDoc(doc(db, 'caos_users', uid), updates, { merge: true });
}

export async function sendPasswordResetForEmail(email: string): Promise<void> {
  const { auth } = getFirebaseInstances();
  await sendPasswordResetEmail(auth, email);
}

export async function getAdminBootstrapStatus(): Promise<{ hasAdmin: boolean }> {
  const res = await fetch('/api/admin-users?action=bootstrap-status');
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Không kiểm tra được trạng thái hệ thống.');
  }
  return { hasAdmin: Boolean(data.hasAdmin) };
}

export async function callAdminUsersApi(action: string, payload: Record<string, any> = {}): Promise<any> {
  const { auth } = getFirebaseInstances();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  if (action !== 'bootstrap-admin' && action !== 'bootstrap-status') {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) {
      throw new Error('Phiên đăng nhập Quản trị viên đã hết hạn. Vui lòng đăng nhập lại.');
    }
    headers['Authorization'] = `Bearer ${idToken}`;
  }
  const res = await fetch('/api/admin-users', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, ...payload })
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Thao tác thất bại.');
  }
  return data;
}
