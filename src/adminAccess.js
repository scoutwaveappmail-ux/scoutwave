// Is the signed-in person on the admin list? This only decides whether Profile shows the
// dashboard button: the dashboard still asks for its own sign-in.
import { getAccessToken } from "./api/supabase.js";

const known = new Map(); // user id -> true / false

export async function isAdminAccount(user) {
  if (!user?.id) return false;
  if (known.has(user.id)) return known.get(user.id);
  try {
    const token = await getAccessToken();
    if (!token) return false;
    const res = await fetch("/api/me?check=admin", { cache: "no-store", headers: { Authorization: "Bearer " + token } });
    if (!res.ok) return false;
    const admin = (await res.json()).isAdmin === true;
    known.set(user.id, admin);
    return admin;
  } catch {
    return false; // offline: ask again next time
  }
}
