import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const ALLOWED_ORIGINS = new Set([
  "https://avolandrato-blip.github.io",
  "https://vices-nu.vercel.app",
  "https://rent-car-services-nu.vercel.app",
]);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !datePattern.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function todayInMadagascar(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Indian/Antananarivo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function slugName(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "").slice(0, 40);
}

function randomPassword(): string {
  const alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%";
  const bytes = crypto.getRandomValues(new Uint8Array(28));
  const random = Array.from(bytes, byte => alphabet[byte % alphabet.length]).join("");
  return `Rcs-${random}-aA7!`;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstValue(...values: unknown[]): unknown {
  return values.find(value => value !== undefined && value !== null && value !== "");
}

function requiredText(value: unknown, label: string, min = 1, max = 500): string {
  const text = String(value ?? "").trim().replace(/\s+/g, " ");
  if (text.length < min || text.length > max) throw new Error(`${label} est obligatoire ou invalide.`);
  return text;
}

function optionalRate(value: unknown, label: string, required = false): number | null {
  if (value === undefined || value === null || value === "") {
    if (required) throw new Error(`${label} est obligatoire.`);
    return null;
  }
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate < 0) throw new Error(`${label} doit être un montant positif ou nul.`);
  return rate;
}

function contractEndDate(startDate: string, months: number): string {
  const [year, month, day] = startDate.split("-").map(Number);
  const firstOfTargetMonth = new Date(Date.UTC(year, month - 1 + months, 1));
  const targetYear = firstOfTargetMonth.getUTCFullYear();
  const targetMonth = firstOfTargetMonth.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const anniversary = new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay)));
  anniversary.setUTCDate(anniversary.getUTCDate() - 1);
  return anniversary.toISOString().slice(0, 10);
}

function normalizedVehicleRates(vehicle: JsonRecord, mode: string) {
  const input = isRecord(vehicle.rates) ? vehicle.rates : vehicle;
  const pick = (...keys: string[]) => firstValue(...keys.map(key => input[key]));
  const rate12 = optionalRate(pick("partner_price_12h", "rate_12h", "price_12h", "12h"), "Tarif partenaire 12 h", true)!;
  const rate24 = optionalRate(pick("partner_price_24h", "rate_24h", "price_24h", "24h"), "Tarif partenaire 24 h", true)!;
  const daily = optionalRate(pick("partner_price_per_day", "rate_per_day", "price_per_day", "day"), "Tarif partenaire journalier", true)!;
  const band30 = optionalRate(pick("partner_price_30_100_per_day", "rate_30_100_per_day", "price_30_100_per_day", "30_100"), "Tarif partenaire 30–100 km", true)!;
  const band100 = optionalRate(pick("partner_price_100_200_per_day", "rate_100_200_per_day", "price_100_200_per_day", "100_200"), "Tarif partenaire 100–200 km", true)!;
  const band200 = optionalRate(pick("partner_price_over_200_per_day", "rate_over_200_per_day", "price_over_200_per_day", "over_200"), "Tarif partenaire au-delà de 200 km", true)!;
  const driver = optionalRate(pick("partner_price_driver_per_day", "driver_fee", "extra_driver_fee", "driver"), "Tarif partenaire chauffeur", true)!;
  const delivery = optionalRate(pick("partner_price_delivery", "delivery_fee", "delivery"), "Tarif partenaire livraison", true)!;
  const recovery = optionalRate(pick("partner_price_recovery", "recovery_fee", "recovery"), "Tarif partenaire récupération", true)!;
  const clientRentalRate = (rate: number | null) => rate === null ? null : rate + (mode === "per_booking" ? 30000 : 0);
  return {
    privateRates: {
      rate_12h: rate12, rate_24h: rate24, rate_per_day: daily,
      rate_30_100_per_day: band30, rate_100_200_per_day: band100, rate_over_200_per_day: band200,
      driver_fee: driver, extra_driver_fee: driver, delivery_fee: delivery, recovery_fee: recovery,
    },
    clientRates: {
      price_12h: clientRentalRate(rate12),
      price_24h: clientRentalRate(rate24),
      price_per_day: clientRentalRate(daily ?? rate12),
      price_30_100_per_day: clientRentalRate(band30),
      price_100_200_per_day: clientRentalRate(band100),
      price_over_200_per_day: clientRentalRate(band200),
      driver_fee: driver,
      extra_driver_fee: driver,
      delivery_fee: delivery,
      recovery_fee: recovery,
    },
  };
}

Deno.serve(async req => {
  const origin = req.headers.get("origin") || "";
  const isAllowedOrigin = ALLOWED_ORIGINS.has(origin);
  const corsHeaders = {
    ...(isAllowedOrigin ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  if (!isAllowedOrigin) {
    console.warn("manage-partner-account rejected origin:", origin || "(missing)");
    return json({ error: "Origine non autorisée." }, 403);
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = req.headers.get("Authorization");
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Configuration serveur incomplète." }, 503);
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Session administrateur requise." }, 401);

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser();
  if (authError || !authData.user) return json({ error: "Session invalide ou expirée." }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Corps JSON invalide." }, 400); }
  const service = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  if (body.action === "complete_first_login") {
    const temporaryPassword = String(body.temporary_password || "");
    const newPassword = String(body.new_password || "");
    if (temporaryPassword.length < 12 || newPassword.length < 12 || newPassword.length > 128 || temporaryPassword === newPassword) {
      return json({ error: "Le mot de passe temporaire est invalide, ou le nouveau mot de passe n’est pas assez robuste." }, 400);
    }
    const { data: profile, error: profileError } = await service.from("account_profiles")
      .select("user_id,role,is_active,access_ends_on,must_change_password")
      .eq("user_id", authData.user.id).maybeSingle();
    if (profileError) return json({ error: "Impossible de vérifier le compte partenaire." }, 500);
    if (!profile || profile.role !== "partner" || profile.is_active !== true || profile.must_change_password !== true || (profile.access_ends_on && profile.access_ends_on < todayInMadagascar())) {
      return json({ error: "Aucun changement initial de mot de passe n’est requis pour ce compte." }, 403);
    }
    const { data: credential, error: credentialError } = await service.from("partner_initial_credentials")
      .select("password_hash").eq("user_id", authData.user.id).maybeSingle();
    if (credentialError) return json({ error: "Impossible de vérifier le mot de passe temporaire." }, 500);
    if (credential?.password_hash) {
      const submittedHash = await sha256(temporaryPassword);
      if (!constantTimeEqual(submittedHash, credential.password_hash)) {
        return json({ error: "Le mot de passe temporaire ne correspond pas." }, 401);
      }
    } else {
      // Compatibilité avec les comptes créés avant la table privée des secrets
      // temporaires : Auth reste la seule source de vérification du mot de passe.
      const verifier = createClient(supabaseUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error: temporaryAuthError } = await verifier.auth.signInWithPassword({
        email: authData.user.email || "",
        password: temporaryPassword,
      });
      if (temporaryAuthError) return json({ error: "Le mot de passe temporaire ne correspond pas." }, 401);
    }
    const { error: authUpdateError } = await service.auth.admin.updateUserById(authData.user.id, { password: newPassword, email_confirm: true });
    if (authUpdateError) return json({ error: "Supabase Auth n’a pas accepté le nouveau mot de passe." }, 400);
    const { data: completed, error: completeError } = await service.from("account_profiles").update({
      must_change_password: false,
      updated_at: new Date().toISOString(),
    }).eq("user_id", authData.user.id).eq("role", "partner").eq("must_change_password", true).select("user_id").maybeSingle();
    if (completeError || !completed) return json({ error: "Mot de passe mis à jour, mais l’ouverture du compte reste bloquée. Contactez le super-admin pour un nouveau mot de passe temporaire." }, 500);
    await service.from("partner_initial_credentials").delete().eq("user_id", authData.user.id);
    return json({ ok: true, action: "complete_first_login" });
  }

  const { data: isSuperAdmin, error: roleError } = await caller.rpc("is_super_admin");
  if (roleError || isSuperAdmin !== true) return json({ error: "Accès réservé au super-admin." }, 403);

  if (body.action === "create_legacy_owner_accounts") {
    const owners = Array.isArray(body.owners) ? body.owners : [];
    if (owners.length < 1 || owners.length > 10) return json({ error: "La liste des propriétaires est invalide." }, 400);

    const planned: Array<{ displayName: string; phone: string; vehicleUids: number[]; vehicleRows: Array<{ id: string; uid: number; owner_name: string | null; owner_phone: string | null; owner_user_id: string | null }>; existingUserId?: string; existingLoginName?: string }> = [];
    const allUids: number[] = [];
    try {
      for (const item of owners) {
        if (!isRecord(item) || !Array.isArray(item.vehicle_uids) || item.vehicle_uids.length < 1 || item.vehicle_uids.length > 100) {
          throw new Error("Chaque propriétaire doit être lié à au moins un véhicule.");
        }
        const vehicleUids = [...new Set(item.vehicle_uids.map(Number))];
        if (vehicleUids.some(uid => !Number.isInteger(uid) || uid < 1)) throw new Error("Un identifiant de véhicule est invalide.");
        const displayName = requiredText(item.display_name, "Nom du propriétaire", 2, 120);
        const { data: vehicleRows, error: vehicleError } = await service.from("vehicles")
          .select("id,uid,owner_name,owner_first_name,owner_phone,owner_user_id").in("uid", vehicleUids).limit(100);
        if (vehicleError || !vehicleRows || vehicleRows.length !== vehicleUids.length) throw new Error(`Véhicules introuvables pour ${displayName}.`);
        const normalized = (value: unknown) => String(value || "").trim().toLocaleLowerCase("fr");
        if (vehicleRows.some(row => ![row.owner_name, [row.owner_name, row.owner_first_name].filter(Boolean).join(" ")].some(name => normalized(name) === normalized(displayName)))) throw new Error(`Les véhicules de ${displayName} ne correspondent pas au nom propriétaire historique.`);
        const phone = requiredText(vehicleRows[0].owner_phone, `Téléphone historique de ${displayName}`, 5, 32);
        if (vehicleRows.some(row => normalized(row.owner_phone) !== normalized(phone))) throw new Error(`Les téléphones historiques sont incohérents pour ${displayName}.`);
        if (vehicleRows.some(row => row.owner_user_id)) throw new Error(`Au moins un véhicule de ${displayName} est déjà lié à un compte partenaire.`);
        if (allUids.some(uid => vehicleUids.includes(uid))) throw new Error("Un véhicule apparaît dans plusieurs propriétaires.");
        allUids.push(...vehicleUids);

        const { data: profiles, error: profileError } = await service.from("account_profiles")
          .select("user_id,login_name,display_name,business_phone").eq("role", "partner").ilike("display_name", displayName).limit(10);
        if (profileError) throw new Error("Impossible de vérifier les comptes partenaires existants.");
        const existing = (profiles || []).find(profile => normalized(profile.business_phone) === normalized(phone));
        planned.push({ displayName, phone, vehicleUids, vehicleRows, ...(existing ? { existingUserId: existing.user_id, existingLoginName: existing.login_name || "" } : {}) });
      }
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Données propriétaires invalides." }, 400);
    }

    const createdUsers: Array<{ userId: string; profileCreated: boolean; loginName: string; initialPassword: string }> = [];
    const linkedVehicleIds: string[] = [];
    const rollback = async () => {
      if (linkedVehicleIds.length) await service.from("vehicles").update({ owner_user_id: null }).in("id", linkedVehicleIds);
      for (const created of createdUsers.reverse()) {
        await service.from("partner_initial_credentials").delete().eq("user_id", created.userId);
        if (created.profileCreated) await service.from("account_profiles").delete().eq("user_id", created.userId);
        await service.auth.admin.deleteUser(created.userId);
      }
    };

    try {
      const { data: profiles, error: lookupError } = await service.from("account_profiles").select("login_name").not("login_name", "is", null).limit(5000);
      if (lookupError) throw new Error("Impossible de vérifier les identifiants partenaires.");
      const used = new Set((profiles || []).map(row => String(row.login_name || "").toLowerCase()));
      const results: Array<{ display_name: string; user_id: string; login_name: string; initial_password: string | null; vehicle_count: number }> = [];

      for (const owner of planned) {
        let userId = owner.existingUserId || "";
        let loginName = owner.existingLoginName || "";
        let initialPassword: string | null = null;
        if (!userId) {
          const base = slugName(owner.displayName);
          if (!base) throw new Error(`Impossible de créer un identifiant à partir du nom ${owner.displayName}.`);
          const loginBase = `P_${base}`;
          loginName = loginBase;
          let suffix = 2;
          while (used.has(loginName.toLowerCase())) loginName = `${loginBase}${suffix++}`;
          used.add(loginName.toLowerCase());
          const email = `${loginName}@partner.rent-car-service.local`;
          initialPassword = randomPassword();
          const { data: created, error: authCreateError } = await service.auth.admin.createUser({
            email, password: initialPassword, email_confirm: true,
            user_metadata: { role: "partner", login_name: loginName, display_name: owner.displayName },
          });
          if (authCreateError || !created.user) throw new Error(`Création du compte ${owner.displayName} impossible.`);
          userId = created.user.id;
          createdUsers.push({ userId, profileCreated: false, loginName, initialPassword });
          const { error: profileInsertError } = await service.from("account_profiles").insert({
            user_id: userId, email, role: "partner", login_name: loginName, display_name: owner.displayName,
            business_name: owner.displayName, business_phone: owner.phone, partner_whatsapp: owner.phone,
            is_active: true, must_change_password: true, created_by: authData.user.id,
          });
          if (profileInsertError) throw new Error(`Création du profil ${owner.displayName} impossible.`);
          createdUsers[createdUsers.length - 1].profileCreated = true;
          const { error: credentialError } = await service.from("partner_initial_credentials")
            .insert({ user_id: userId, password_hash: await sha256(initialPassword) });
          if (credentialError) throw new Error(`Stockage sécurisé du mot de passe temporaire de ${owner.displayName} impossible.`);
        }
        const ids = owner.vehicleRows.map(row => row.id);
        const { data: linked, error: linkError } = await service.from("vehicles").update({ owner_user_id: userId })
          .in("id", ids).is("owner_user_id", null).select("id");
        if (linked?.length) linkedVehicleIds.push(...linked.map(row => row.id));
        if (linkError || !linked || linked.length !== ids.length) throw new Error(`Liaison des véhicules de ${owner.displayName} impossible; aucune donnée historique n’a été effacée.`);
        results.push({ display_name: owner.displayName, user_id: userId, login_name: loginName, initial_password: initialPassword, vehicle_count: ids.length });
      }
      return json({ ok: true, action: "legacy_owners_created", owners: results });
    } catch (error) {
      await rollback();
      console.error("legacy owner account provisioning failed:", error instanceof Error ? error.message : "unknown error");
      return json({ error: error instanceof Error ? error.message : "Conversion annulée; les modifications ont été restaurées." }, 500);
    }
  }

  if (body.action === "approve_partner_request") {
    const requestId = String(body.request_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) return json({ error: "Identifiant de candidature invalide." }, 400);
    const { data: request, error: requestError } = await service.from("partner_requests")
      .select("id,request_type,payload,review_data,status")
      .eq("id", requestId).maybeSingle();
    if (requestError || !request) return json({ error: "Candidature introuvable." }, 404);
    if (!(["pending", "contacted"].includes(request.status))) return json({ error: "Seules les candidatures en attente ou contactées peuvent être acceptées." }, 409);
    if (request.request_type !== "vehicle_owner") return json({ error: "Seules les candidatures P2P peuvent créer un compte partenaire." }, 400);

    let createdUserId: string | null = null;
    let profileCreated = false;
    const createdVehicleIds: string[] = [];
    const rollback = async () => {
      if (createdVehicleIds.length) await service.from("vehicles").delete().in("id", createdVehicleIds);
      if (createdUserId) {
        await service.from("partner_vehicle_rates").delete().eq("partner_user_id", createdUserId);
        await service.from("partner_initial_credentials").delete().eq("user_id", createdUserId);
        if (profileCreated) await service.from("account_profiles").delete().eq("user_id", createdUserId);
        await service.auth.admin.deleteUser(createdUserId);
      }
    };

    try {
      const storedPayload = isRecord(request.payload) ? request.payload : {};
      const payload = isRecord(storedPayload.payload) ? storedPayload.payload : storedPayload;
      const review = isRecord(body.review_data) ? body.review_data : isRecord(request.review_data) ? request.review_data : {};
      const applicantName = requiredText(firstValue(review.contact_name, payload.contact_name), "Nom du partenaire", 2, 120);
      const cin = requiredText(firstValue(review.cin, review.partner_cin), "CIN", 3, 80);
      const address = requiredText(firstValue(review.address, review.business_address), "Adresse", 4, 500);
      const contact1 = requiredText(firstValue(review.contact_1, review.phone_1), "Premier contact", 5, 32);
      const contact2 = requiredText(firstValue(review.contact_2, review.phone_2), "Second contact", 5, 32);
      const startDate = firstValue(review.contract_start_date, review.start_date);
      if (!validDate(startDate)) throw new Error("Date de début du contrat invalide.");
      const duration = Number(firstValue(payload.duration_months, payload.contract_duration_months));
      if (![3, 6, 12, 24].includes(duration)) throw new Error("La durée doit être de 3, 6, 12 ou 24 mois.");
      const compensationMode = String(review.compensation_mode || "");
      if (!["per_booking", "monthly"].includes(compensationMode)) throw new Error("Mode de rémunération invalide.");
      const declaredVehicles = Array.isArray(payload.vehicles) ? payload.vehicles : [];
      const reviewedVehicles = Array.isArray(review.vehicles) ? review.vehicles : [];
      if (declaredVehicles.length < 1 || declaredVehicles.length > 5) throw new Error("La demande doit contenir de 1 à 5 véhicules.");
      const declaredGps = declaredVehicles.every(item => isRecord(item) && item.gps_installed === true);
      const verifiedGps = declaredVehicles.every((_, index) =>
        isRecord(reviewedVehicles[index]) && reviewedVehicles[index].gps_verified === true
        || Array.isArray(review.gps_verified) && review.gps_verified[index] === true
      );
      if (!declaredGps || !verifiedGps) throw new Error("Chaque véhicule doit être déclaré équipé d’un GPS et vérifié par le super-admin.");

      const accessEndsOn = contractEndDate(startDate, duration);
      const whatsapp = String(firstValue(review.whatsapp, review.whatsapp_phone, payload.whatsapp_phone, contact1));
      const monthlyFee = optionalRate(firstValue(review.monthly_fee, review.partner_monthly_fee, 150000), "Forfait mensuel")!;
      const base = slugName(applicantName);
      if (!base) throw new Error("Le nom ne permet pas de générer un login partenaire.");
      const loginBase = `P_${base}`;
      const { data: profiles, error: lookupError } = await service.from("account_profiles")
        .select("login_name").not("login_name", "is", null).limit(5000);
      if (lookupError) throw new Error("Impossible de vérifier les identifiants existants.");
      const used = new Set((profiles || []).map(row => String(row.login_name || "").toLowerCase()));
      let loginName = loginBase;
      let suffix = 2;
      while (used.has(loginName.toLowerCase())) loginName = `${loginBase}${suffix++}`;

      const email = `${loginName}@partner.rent-car-service.local`;
      const initialPassword = randomPassword();
      const { data: created, error: authCreateError } = await service.auth.admin.createUser({
        email, password: initialPassword, email_confirm: true,
        user_metadata: { role: "partner", login_name: loginName, display_name: applicantName },
      });
      if (authCreateError || !created.user) throw new Error(authCreateError?.message || "Création du compte Auth impossible.");
      createdUserId = created.user.id;

      const profileInsert = await service.from("account_profiles").insert({
        user_id: createdUserId, email, role: "partner", login_name: loginName,
        display_name: applicantName, business_address: address, business_phone: contact1,
        partner_cin: cin, partner_whatsapp: whatsapp, partner_phone_2: contact2,
        partner_contract_start_date: startDate, partner_contract_duration_months: duration,
        partner_compensation_mode: compensationMode, partner_monthly_fee: monthlyFee,
        is_active: true, access_ends_on: accessEndsOn, must_change_password: true,
        created_by: authData.user.id,
      });
      if (profileInsert.error) throw new Error("Création du profil partenaire impossible.");
      profileCreated = true;

      for (let index = 0; index < declaredVehicles.length; index++) {
        const candidate = declaredVehicles[index];
        if (!isRecord(candidate)) throw new Error("Données véhicule invalides.");
        const make = requiredText(candidate.make, `Marque véhicule ${index + 1}`, 1, 80);
        const model = requiredText(candidate.model, `Modèle véhicule ${index + 1}`, 1, 100);
        const rates = normalizedVehicleRates(candidate, compensationMode);
        const maxDistance = String(candidate.max_distance_km ?? "");
        if (!["30", "100", "200", "over_200"].includes(maxDistance)) throw new Error(`Distance maximale invalide pour le véhicule ${index + 1}.`);
        const seats = Number(candidate.seats);
        if (!Number.isInteger(seats) || seats < 1 || seats > 30) throw new Error(`Nombre de places invalide pour le véhicule ${index + 1}.`);
        const year = candidate.year === null || candidate.year === undefined || candidate.year === "" ? null : Number(candidate.year);
        if (year !== null && (!Number.isInteger(year) || year < 1900 || year > new Date().getUTCFullYear() + 1)) {
          throw new Error(`Année invalide pour le véhicule ${index + 1}.`);
        }
        const vehicleName = `${make} ${model}`.trim();
        const driverMode = candidate.driver_mode === "with_driver" ? "with_driver" : "without_driver";
        const vehicleRow = {
          name: vehicleName, slug: `${slugName(vehicleName)}-${crypto.randomUUID().slice(0, 8)}`,
          make, model, description: String(candidate.description || `Véhicule partenaire ${make} ${model}`),
          transmission: String(candidate.transmission || "Autre"), fuel: String(candidate.fuel || "Autre"), seats,
          year,
          status: "available", image_urls: [], owner_user_id: createdUserId,
          contract_start_date: startDate, contract_end_date: accessEndsOn,
          owner_phone: whatsapp, owner_whatsapp_enabled: true, gps_installed: true,
          max_distance_km: maxDistance, driver_mode: driverMode,
          price_12h: rates.clientRates.price_12h, price_24h: rates.clientRates.price_24h,
          price_per_day: rates.clientRates.price_per_day,
          price_30_100_per_day: rates.clientRates.price_30_100_per_day,
          price_100_200_per_day: rates.clientRates.price_100_200_per_day,
          price_over_200_per_day: rates.clientRates.price_over_200_per_day,
          driver_fee: rates.clientRates.driver_fee, extra_driver_fee: rates.clientRates.extra_driver_fee,
        };
        const { data: insertedVehicle, error: vehicleError } = await service.from("vehicles").insert(vehicleRow).select("id").single();
        if (vehicleError || !insertedVehicle) throw new Error(`Création du véhicule ${index + 1} impossible.`);
        createdVehicleIds.push(insertedVehicle.id);
        const { error: rateError } = await service.from("partner_vehicle_rates").insert({
          vehicle_id: insertedVehicle.id, partner_user_id: createdUserId, ...rates.privateRates,
        });
        if (rateError) throw new Error(`Enregistrement confidentiel des tarifs du véhicule ${index + 1} impossible.`);
      }

      const { error: credentialError } = await service.from("partner_initial_credentials")
        .insert({ user_id: createdUserId, password_hash: await sha256(initialPassword) });
      if (credentialError) throw new Error("Enregistrement du secret temporaire impossible.");

      const { data: accepted, error: acceptError } = await service.from("partner_requests").update({
        status: "accepted", partner_user_id: createdUserId, accepted_by: authData.user.id,
        accepted_at: new Date().toISOString(), updated_at: new Date().toISOString(), review_data: review,
      }).eq("id", requestId).in("status", ["pending", "contacted"]).select("id").maybeSingle();
      if (acceptError || !accepted) throw new Error("La candidature a changé d’état pendant le provisionnement; la création est annulée.");

      return json({ ok: true, action: "approved", request_id: requestId, user_id: createdUserId,
        login_name: loginName, display_name: applicantName, access_ends_on: accessEndsOn,
        initial_password: initialPassword, must_change_password: true, vehicle_count: createdVehicleIds.length });
    } catch (error) {
      await rollback();
      console.error("approve_partner_request provisioning failed:", error instanceof Error ? error.message : "unknown error");
      return json({ error: error instanceof Error ? error.message : "Provisionnement annulé; aucune acceptation n’a été enregistrée." }, 500);
    }
  }

  if (body.action === "update") {
    const userId = String(body.user_id || "");
    const accessEndsOn = body.access_ends_on == null || body.access_ends_on === "" ? null : body.access_ends_on;
    const isActive = body.is_active;
    const resetPassword = body.reset_password === true;
    if (!/^[0-9a-f-]{36}$/i.test(userId) || (accessEndsOn !== null && !validDate(accessEndsOn)) || typeof isActive !== "boolean" || (isActive && accessEndsOn !== null && accessEndsOn < todayInMadagascar())) {
      return json({ error: "Données de mise à jour invalides ou date déjà expirée." }, 400);
    }

    const { data: profile, error: profileError } = await service.from("account_profiles")
      .select("user_id,role,login_name,email,is_active,access_ends_on,must_change_password")
      .eq("user_id", userId).maybeSingle();
    if (profileError || !profile || profile.role !== "partner") return json({ error: "Compte partenaire introuvable ou protégé." }, 404);

    const initialPassword = resetPassword ? randomPassword() : null;
    let previousCredentialHash: string | null = null;
    if (resetPassword) {
      const { data: previousCredential, error: readCredentialError } = await service.from("partner_initial_credentials")
        .select("password_hash").eq("user_id", userId).maybeSingle();
      if (readCredentialError) return json({ error: "Impossible de vérifier le secret temporaire précédent." }, 500);
      previousCredentialHash = previousCredential?.password_hash || null;
    }
    const updated = await service.from("account_profiles").update({
      access_ends_on: accessEndsOn,
      is_active: isActive,
      ...(resetPassword ? { must_change_password: true } : {}),
      updated_at: new Date().toISOString(),
    }).eq("user_id", userId);
    if (updated.error) return json({ error: "Impossible d’enregistrer les changements du compte." }, 500);

    if (resetPassword) {
      const { error: credentialError } = await service.from("partner_initial_credentials").upsert({ user_id: userId, password_hash: await sha256(initialPassword!) }, { onConflict: "user_id" });
      if (credentialError) {
        await service.from("account_profiles").update({ is_active: profile.is_active, access_ends_on: profile.access_ends_on, must_change_password: profile.must_change_password }).eq("user_id", userId);
        return json({ error: "Impossible de stocker le nouveau secret temporaire; aucune mise à jour du mot de passe n’a été faite." }, 500);
      }
    }

    const { error: authUpdateError } = await service.auth.admin.updateUserById(userId, {
      ban_duration: isActive ? "none" : "876000h",
      ...(resetPassword ? { password: initialPassword!, email_confirm: true } : {}),
    });
    if (authUpdateError) {
      await service.from("account_profiles").update({ is_active: profile.is_active, access_ends_on: profile.access_ends_on, must_change_password: profile.must_change_password }).eq("user_id", userId);
      if (resetPassword) {
        if (previousCredentialHash) await service.from("partner_initial_credentials").update({ password_hash: previousCredentialHash }).eq("user_id", userId);
        else await service.from("partner_initial_credentials").delete().eq("user_id", userId);
      }
      return json({ error: "Le compte a été remis dans son état précédent : Supabase Auth a refusé la mise à jour." }, 500);
    }

    return json({ ok: true, action: "updated", user_id: userId, login_name: profile.login_name, initial_password: initialPassword, must_change_password: resetPassword });
  }

  return json({ error: "Action inconnue." }, 400);
});
