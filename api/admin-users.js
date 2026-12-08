import { SERVICE_ACCOUNT, getGoogleAccessToken } from './_fcmHelper.js';

const PROJECT_ID = SERVICE_ACCOUNT.project_id;
const AUTH_SCOPE = 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore';
const IDENTITY_BASE = `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}`;
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

function usernameToEmail(usernameOrEmail) {
  const raw = String(usernameOrEmail || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.includes('@')) return raw;
  const clean = raw.replace(/[^a-z0-9._-]/g, '');
  return clean ? `${clean}@caos.local` : '';
}

function toFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'boolean') fields[k] = { booleanValue: v };
    else if (typeof v === 'number') fields[k] = { integerValue: String(v) };
    else fields[k] = { stringValue: String(v) };
  }
  return { fields };
}

function fromFirestoreFields(doc) {
  const out = {};
  if (!doc || !doc.fields) return out;
  for (const [k, val] of Object.entries(doc.fields)) {
    if ('stringValue' in val) out[k] = val.stringValue;
    else if ('booleanValue' in val) out[k] = val.booleanValue;
    else if ('integerValue' in val) out[k] = Number(val.integerValue);
  }
  return out;
}

async function listFirestoreUsers(token) {
  const res = await fetch(`${FIRESTORE_BASE}/caos_users?pageSize=200`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.documents || []).map((doc) => ({
    uid: doc.name.split('/').pop(),
    ...fromFirestoreFields(doc)
  }));
}

async function getFirestoreUser(token, uid) {
  const res = await fetch(`${FIRESTORE_BASE}/caos_users/${encodeURIComponent(uid)}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) return null;
  const doc = await res.json();
  return { uid, ...fromFirestoreFields(doc) };
}

async function setFirestoreUser(token, uid, userObj) {
  const res = await fetch(`${FIRESTORE_BASE}/caos_users/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(toFirestoreFields(userObj))
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore write failed: ${errText}`);
  }
}

async function deleteFirestoreUser(token, uid) {
  await fetch(`${FIRESTORE_BASE}/caos_users/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
}

async function verifyCallerAdmin(token, idToken) {
  if (!idToken) {
    throw new Error('UNAUTHORIZED: Thiếu token xác thực.');
  }
  const lookupRes = await fetch(`${IDENTITY_BASE}/accounts:lookup`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ idToken })
  });
  const lookupData = await lookupRes.json();
  if (!lookupRes.ok || !lookupData.users || !lookupData.users[0]) {
    throw new Error('UNAUTHORIZED: Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
  }
  const callerUid = lookupData.users[0].localId;
  const callerProfile = await getFirestoreUser(token, callerUid);
  if (!callerProfile || callerProfile.role !== 'admin' || callerProfile.active === false) {
    throw new Error('FORBIDDEN: Chỉ Quản trị viên (Admin) mới có quyền thực hiện thao tác này.');
  }
  return { uid: callerUid, profile: callerProfile };
}

async function lookupAuthUserByEmail(token, email) {
  const res = await fetch(`${IDENTITY_BASE}/accounts:lookup`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ email: [email] })
  });
  const data = await res.json();
  return data.users && data.users[0] ? data.users[0] : null;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const token = await getGoogleAccessToken(AUTH_SCOPE);

    if (req.method === 'GET') {
      const users = await listFirestoreUsers(token);
      const hasAdmin = users.some((u) => u.role === 'admin' && u.active !== false);
      return res.status(200).json({ ok: true, hasAdmin });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const { action } = body;

    if (action === 'bootstrap-status') {
      const users = await listFirestoreUsers(token);
      const hasAdmin = users.some((u) => u.role === 'admin' && u.active !== false);
      return res.status(200).json({ ok: true, hasAdmin });
    }

    if (action === 'bootstrap-admin') {
      const users = await listFirestoreUsers(token);
      const hasAdmin = users.some((u) => u.role === 'admin' && u.active !== false);
      if (hasAdmin) {
        return res.status(403).json({
          ok: false,
          error: 'Hệ thống đã có tài khoản Quản trị viên. Không thể khởi tạo lại.'
        });
      }

      const username = String(body.username || 'admin').trim().toLowerCase();
      const fullName = String(body.fullName || 'Quản trị viên').trim();
      const password = String(body.password || '');
      const email = usernameToEmail(username);

      if (!email || password.length < 6) {
        return res.status(400).json({
          ok: false,
          error: 'Tên đăng nhập không hợp lệ hoặc mật khẩu dưới 6 ký tự.'
        });
      }

      let existing = await lookupAuthUserByEmail(token, email);
      let uid = existing?.localId;

      if (!uid) {
        const createRes = await fetch(`${IDENTITY_BASE}/accounts`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            email,
            password,
            displayName: fullName,
            emailVerified: true
          })
        });
        const createData = await createRes.json();
        if (!createRes.ok || !createData.localId) {
          throw new Error(createData?.error?.message || 'Không thể tạo tài khoản Admin trên Firebase Auth.');
        }
        uid = createData.localId;
      } else {
        await fetch(`${IDENTITY_BASE}/accounts:update`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            localId: uid,
            password,
            displayName: fullName,
            disableUser: false
          })
        });
      }

      const profile = {
        username: email.endsWith('@caos.local') ? email.replace('@caos.local', '') : email,
        email,
        fullName,
        role: 'admin',
        active: true,
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=faces',
        createdAt: new Date().toISOString()
      };
      await setFirestoreUser(token, uid, profile);
      return res.status(200).json({ ok: true, user: { id: uid, ...profile } });
    }

    // All remaining actions require verified Admin ID token
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const caller = await verifyCallerAdmin(token, idToken);

    if (action === 'create-user') {
      const fullName = String(body.fullName || '').trim();
      const rawUsername = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      const role = body.role === 'admin' ? 'admin' : 'staff';
      const email = usernameToEmail(rawUsername);

      if (!fullName || !email || password.length < 6) {
        return res.status(400).json({
          ok: false,
          error: 'Vui lòng nhập đầy đủ Họ tên, Tên đăng nhập (hoặc Gmail) và Mật khẩu tối thiểu 6 ký tự.'
        });
      }

      const existing = await lookupAuthUserByEmail(token, email);
      if (existing) {
        return res.status(409).json({
          ok: false,
          error: 'Tên tài khoản hoặc email này đã tồn tại trên hệ thống!'
        });
      }

      const createRes = await fetch(`${IDENTITY_BASE}/accounts`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email,
          password,
          displayName: fullName,
          emailVerified: true
        })
      });
      const createData = await createRes.json();
      if (!createRes.ok || !createData.localId) {
        throw new Error(createData?.error?.message || 'Không thể tạo tài khoản mới.');
      }

      const uid = createData.localId;
      const profile = {
        username: email.endsWith('@caos.local') ? email.replace('@caos.local', '') : email,
        email,
        fullName,
        role,
        active: true,
        avatar: role === 'admin'
          ? 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=faces'
          : 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&h=100&fit=crop&crop=faces',
        createdAt: new Date().toISOString()
      };

      await setFirestoreUser(token, uid, profile);
      return res.status(200).json({ ok: true, user: { id: uid, ...profile } });
    }

    if (action === 'update-user') {
      const uid = String(body.uid || '').trim();
      if (!uid) {
        return res.status(400).json({ ok: false, error: 'Thiếu UID tài khoản cần cập nhật.' });
      }
      const existingProfile = await getFirestoreUser(token, uid);
      if (!existingProfile) {
        return res.status(404).json({ ok: false, error: 'Không tìm thấy tài khoản trên hệ thống.' });
      }

      const fullName = String(body.fullName || existingProfile.fullName || '').trim();
      const role = body.role === 'admin' ? 'admin' : 'staff';
      const active = body.active !== undefined ? Boolean(body.active) : (existingProfile.active !== false);
      const password = String(body.password || '');

      if (uid === caller.uid && (role !== 'admin' || !active)) {
        return res.status(400).json({
          ok: false,
          error: 'Không thể tự hạ quyền hoặc tự khóa tài khoản Quản trị đang đăng nhập.'
        });
      }

      if (password && password.length < 6) {
        return res.status(400).json({
          ok: false,
          error: 'Mật khẩu mới phải có ít nhất 6 ký tự.'
        });
      }

      const updatePayload = {
        localId: uid,
        displayName: fullName,
        disableUser: !active
      };
      if (password) {
        updatePayload.password = password;
      }

      const updateRes = await fetch(`${IDENTITY_BASE}/accounts:update`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(updatePayload)
      });
      const updateData = await updateRes.json();
      if (!updateRes.ok) {
        throw new Error(updateData?.error?.message || 'Không thể cập nhật tài khoản trên Firebase Auth.');
      }

      const updatedProfile = {
        ...existingProfile,
        fullName,
        role,
        active,
        updatedAt: new Date().toISOString()
      };
      await setFirestoreUser(token, uid, updatedProfile);
      return res.status(200).json({ ok: true, user: { id: uid, ...updatedProfile } });
    }

    if (action === 'delete-user') {
      const uid = String(body.uid || '').trim();
      if (!uid) {
        return res.status(400).json({ ok: false, error: 'Thiếu UID tài khoản cần xóa.' });
      }
      if (uid === caller.uid) {
        return res.status(400).json({ ok: false, error: 'Không thể tự xóa tài khoản đang đăng nhập.' });
      }

      await fetch(`${IDENTITY_BASE}/accounts:delete`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ localId: uid })
      });
      await deleteFirestoreUser(token, uid);
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ ok: false, error: 'Hành động không hợp lệ.' });
  } catch (err) {
    const msg = err?.message || 'Lỗi máy chủ xác thực';
    const status = msg.startsWith('UNAUTHORIZED') ? 401 : msg.startsWith('FORBIDDEN') ? 403 : 500;
    return res.status(status).json({ ok: false, error: msg.replace(/^(UNAUTHORIZED|FORBIDDEN):\s*/, '') });
  }
}
