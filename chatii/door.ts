// Chatii's front door, a Supabase Edge Function named "door": joining, and getting back in with a recovery code.
// It runs on Supabase, which gives it its own keys. "Verify JWT" is off for it, since nobody using it is signed in yet.
import { createClient } from "npm:@supabase/supabase-js@2";
const env = (k: string) => Deno.env.get(k) ?? "";
const secret = env("SUPABASE_SERVICE_ROLE_KEY") || Object.values(JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}"))[0] as string;
const db = createClient(env("SUPABASE_URL"), secret, { auth: { persistSession: false } });
const say = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const no = (error: string) => say({ error }, 400);
const hash = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const plain = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
function newCode() { // 20 letters from a set of 31: far too many to guess
  let s = ""; while (s.length < 20) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 248) s += LETTERS[b % 31]; }
  return s.match(/.{5}/g)!.join("-");
}
async function run(name: string, args: Record<string, unknown>) { const { data, error } = await db.rpc(name, args); if (error) throw error; return data; }

Deno.serve(async (req) => {
  if (req.method !== "POST") return no("Not found");
  try {
    const q = await req.json(), username = String(q.username ?? "").trim().toLowerCase(), password = String(q.password ?? "");
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return no("Usernames are 3 to 20 letters, numbers or underscores.");
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) return no("Passwords need 8 to 72 characters.");
    if (q.do === "join") {
      const name = String(q.name ?? "").trim().slice(0, 30) || username;
      const spot = await run("door_claim", {});
      if (!spot) return no("A lot of people joined Chatii today. Try again tomorrow.");
      const made = await db.auth.admin.createUser({ email: `${username}@chatii.invalid`, password, email_confirm: true });
      if (made.error) {
        await run("door_release", { j: spot });
        return no(made.error.code === "email_exists" ? "That username is taken." : made.error.code === "weak_password" ? "That password is too easy to guess. Try another." : "Chatii couldn't make the account. Try again.");
      }
      const recovery = newCode();
      try { await run("door_join", { p: made.data.user.id, uname: username, shown: name, h: await hash(plain(recovery)) }); }
      catch (e) { await db.auth.admin.deleteUser(made.data.user.id); await run("door_release", { j: spot }); throw e; }
      return say({ recovery });
    }
    if (q.do === "recover") {
      const person = await run("door_find", { uname: username, h: await hash(plain(q.recovery)) });
      if (!person) return no("That username and recovery code don't match.");
      const changed = await db.auth.admin.updateUserById(person, { password });
      if (changed.error) return no("That password can't be used. Try another.");
      const recovery = newCode();
      await run("door_recovered", { p: person, h: await hash(plain(recovery)) });
      return say({ recovery });
    }
    return no("Not found");
  } catch (e) { console.error(e); return say({ error: "Chatii couldn't do that. Try again." }, 500); }
});
