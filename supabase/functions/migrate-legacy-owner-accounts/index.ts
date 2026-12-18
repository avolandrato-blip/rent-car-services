import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const ORIGINS = new Set(["https://avolandrato-blip.github.io", "https://vices-nu.vercel.app", "https://rent-car-services-nu.vercel.app"]);
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "").slice(0, 40);
const hash = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), b => b.toString(16).padStart(2, "0")).join("");
const randomPassword = () => { const alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%"; const bytes = crypto.getRandomValues(new Uint8Array(28)); return `Rcs-${Array.from(bytes, b => alphabet[b % alphabet.length]).join("")}-aA7!`; };
Deno.serve(async req => {
  const origin = req.headers.get("origin") || "";
  const cors = { ...(ORIGINS.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}), "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (!ORIGINS.has(origin)) return json({ error: "Origine non autorisée." }, 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), authorization = req.headers.get("Authorization");
  if (!url || !anon || !serviceKey || !authorization?.startsWith("Bearer ")) return json({ error: "Session administrateur requise." }, 401);
  const caller = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await caller.auth.getUser();
  if (authError || !auth.user) return json({ error: "Session invalide ou expirée." }, 401);
  const { data: isAdmin, error: roleError } = await caller.rpc("is_super_admin");
  if (roleError || isAdmin !== true) return json({ error: "Accès réservé au super-admin." }, 403);
  let body: any; try { body = await req.json(); } catch { return json({ error: "Corps JSON invalide." }, 400); }
  const owners = body?.owners;
  if (!Array.isArray(owners) || owners.length < 1 || owners.length > 10) return json({ error: "Liste des propriétaires invalide." }, 400);
  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const norm = (v: unknown) => String(v || "").trim().toLocaleLowerCase("fr");
  const plan: any[] = [], seenUids = new Set<number>();
  try {
    for (const item of owners) {
      const name = String(item?.display_name || "").trim().replace(/\s+/g, " ");
      if (name.length < 2 || name.length > 120 || !Array.isArray(item?.vehicle_uids) || !item.vehicle_uids.length) throw new Error("Nom ou liste de véhicules invalide.");
      const uids = [...new Set(item.vehicle_uids.map(Number))];
      if (uids.some((n: number) => !Number.isInteger(n) || n < 1 || seenUids.has(n))) throw new Error(`UID de véhicule invalide ou dupliqué pour ${name}.`);
      uids.forEach((n: number) => seenUids.add(n));
      const { data: vehicles, error } = await service.from("vehicles").select("id,uid,owner_name,owner_first_name,owner_phone,owner_user_id").in("uid", uids).limit(100);
      if (error || !vehicles || vehicles.length !== uids.length) throw new Error(`Véhicules introuvables pour ${name}.`);
      const phone = String(vehicles[0].owner_phone || "").trim();
      if (phone.length < 5 || vehicles.some((v: any) => !([v.owner_name, [v.owner_name, v.owner_first_name].filter(Boolean).join(" ")].some((candidate: unknown) => norm(candidate) === norm(name))) || norm(v.owner_phone) !== norm(phone) || v.owner_user_id)) throw new Error(`Vérification du propriétaire ou des véhicules échouée pour ${name}; aucune donnée n’a été modifiée.`);
      const { data: profiles, error: profileError } = await service.from("account_profiles").select("user_id,login_name,display_name,business_phone").eq("role", "partner").ilike("display_name", name).limit(10);
      if (profileError) throw new Error("Vérification des partenaires existants impossible.");
      const existing = (profiles || []).find((p: any) => norm(p.business_phone) === norm(phone));
      plan.push({ name, phone, vehicles, userId: existing?.user_id || null, loginName: existing?.login_name || null });
    }
  } catch (e) { return json({ error: e instanceof Error ? e.message : "Données invalides." }, 400); }
  const created: string[] = [], linked: string[] = [];
  const rollback = async () => {
    if (linked.length) await service.from("vehicles").update({ owner_user_id: null }).in("id", linked);
    for (const id of created.reverse()) { await service.from("partner_initial_credentials").delete().eq("user_id", id); await service.from("account_profiles").delete().eq("user_id", id); await service.auth.admin.deleteUser(id); }
  };
  try {
    const { data: profiles, error } = await service.from("account_profiles").select("login_name").not("login_name", "is", null).limit(5000);
    if (error) throw new Error("Vérification des identifiants impossible.");
    const used = new Set((profiles || []).map((p: any) => String(p.login_name).toLowerCase()));
    const result: any[] = [];
    for (const owner of plan) {
      let userId = owner.userId, loginName = owner.loginName, password: string | null = null;
      if (!userId) {
        const base = `P_${slug(owner.name)}`; if (base === "P_") throw new Error(`Identifiant partenaire invalide pour ${owner.name}.`);
        loginName = base; let suffix = 2; while (used.has(loginName.toLowerCase())) loginName = `${base}${suffix++}`; used.add(loginName.toLowerCase());
        const email = `${loginName}@partner.rent-car-service.local`; password = randomPassword();
        const { data, error: createError } = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role: "partner", login_name: loginName, display_name: owner.name } });
        if (createError || !data.user) throw new Error(`Création du compte de ${owner.name} impossible.`);
        userId = data.user.id; created.push(userId);
        const { error: insertError } = await service.from("account_profiles").insert({ user_id: userId, email, role: "partner", login_name: loginName, display_name: owner.name, business_name: owner.name, business_phone: owner.phone, partner_whatsapp: owner.phone, is_active: true, must_change_password: true, created_by: auth.user.id });
        if (insertError) throw new Error(`Création du profil de ${owner.name} impossible.`);
        const { error: secretError } = await service.from("partner_initial_credentials").insert({ user_id: userId, password_hash: await hash(password) });
        if (secretError) throw new Error(`Stockage sécurisé du mot de passe de ${owner.name} impossible.`);
      }
      const ids = owner.vehicles.map((v: any) => v.id);
      const { data: updated, error: linkError } = await service.from("vehicles").update({ owner_user_id: userId }).in("id", ids).is("owner_user_id", null).select("id");
      if (updated?.length) linked.push(...updated.map((v: any) => v.id));
      if (linkError || !updated || updated.length !== ids.length) throw new Error(`Liaison des véhicules de ${owner.name} impossible.`);
      result.push({ display_name: owner.name, user_id: userId, login_name: loginName, initial_password: password, vehicle_count: ids.length });
    }
    return json({ ok: true, owners: result });
  } catch (e) { await rollback(); console.error("legacy owner migration failed:", e instanceof Error ? e.message : "unknown error"); return json({ error: e instanceof Error ? e.message : "Migration annulée; restauration exécutée." }, 500); }
});
