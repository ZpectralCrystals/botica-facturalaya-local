import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { AppError, choice, db, hasUsers, id, object, publicUser, resolveBranchId, resolveWarehouseId, text, transaction } from "./store";
import type { AccessArea, SessionInfo, SessionUser, UserRole } from "../domain";
import { ACCESS_AREAS, ACTION_PERMISSION_OPTIONS } from "../access-control";

const sessionSeconds = 60 * 60 * 12;
export const cookieName = "botica_session";
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
function passwordHash(password: string) { const salt = randomBytes(16).toString("hex"); return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`; }
function restaurantPinHash(pin: string) { const salt = randomBytes(16).toString("hex"); return `${salt}:${scryptSync(pin, salt, 64).toString("hex")}`; }
function workshopPinHash(pin: string) { const salt = randomBytes(16).toString("hex"); return `${salt}:${scryptSync(pin, salt, 64).toString("hex")}`; }
function checkPassword(password: string, stored: string) {
  const [salt, digest] = stored.split(":");
  const expected = Buffer.from(digest, "hex");
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function checkRestaurantPin(pin: string, stored: string) {
  const [salt, digest] = stored.split(":");
  if (!salt || !digest) return false;
  const expected = Buffer.from(digest, "hex"), actual = scryptSync(pin, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function checkWorkshopPin(pin: string, stored: string) {
  const [salt, digest] = stored.split(":");
  if (!salt || !digest) return false;
  const expected = Buffer.from(digest, "hex"), actual = scryptSync(pin, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function credentials(value: unknown) {
  const input = object(value);
  const email = text(input.email, "Correo", true, 250).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError("Ingresa un correo electrónico válido.");
  // Passwords deliberately retain leading/trailing whitespace.
  if (typeof input.password !== "string" || input.password.length < 8 || input.password.length > 200) throw new AppError("La contraseña debe tener entre 8 y 200 caracteres.");
  return { input, email, password: input.password };
}
function issueSession(user: SessionUser) {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  db().prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
  db().prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").run(tokenHash(token), user.id, now + sessionSeconds * 1000);
  return { user, token };
}
export function setupAccount(value: unknown) {
  const { input, email, password } = credentials(value);
  const name = text(input.name, "Nombre", true, 100);
  const hash = passwordHash(password);
  return transaction(() => {
    if (hasUsers()) throw new AppError("El administrador ya está configurado. Inicia sesión.", 409);
    const id = Number(db().prepare("INSERT INTO users(name,email,password_hash,role,permissions) VALUES(?,?,?,'admin','[]')").run(name, email, hash).lastInsertRowid);
    return issueSession({ id, name, email, role: "admin", permissions: [], readOnlyPermissions: [], branchId: "main", warehouseIds: [] });
  });
}
export function login(value: unknown) {
  const { email, password } = credentials(value);
  const now = Date.now();
  const attempt = db().prepare("SELECT failures,expires_at FROM login_attempts WHERE email=?").get(email);
  if (attempt && Number(attempt.failures) >= 10 && Number(attempt.expires_at) > now) throw new AppError("Demasiados intentos. Espera 15 minutos antes de volver a intentar.", 429);
  const row = db().prepare("SELECT id,name,email,password_hash,role,permissions,read_only_permissions,blocked_actions,active,branch_id,warehouse_ids FROM users WHERE email=?").get(email) as Record<string, unknown> | undefined;
  // Use equal-cost hashing for unknown accounts to reduce account enumeration.
  const hash = row ? String(row.password_hash) : `00000000000000000000000000000000:${"0".repeat(128)}`;
  if (!checkPassword(password, hash) || !row || Number(row.active) !== 1) {
    db().prepare("INSERT INTO login_attempts(email,failures,expires_at) VALUES(?,1,?) ON CONFLICT(email) DO UPDATE SET failures=CASE WHEN expires_at<? THEN 1 ELSE failures+1 END, expires_at=?").run(email, now + 900_000, now, now + 900_000);
    throw new AppError("Correo o contraseña incorrectos.", 401);
  }
  db().prepare("DELETE FROM login_attempts WHERE email=?").run(email);
  return issueSession(publicUser(row));
}
export function tokenFromRequest(request: Request): string | null {
  const cookies = request.headers.get("cookie") || "";
  const match = cookies.match(/(?:^|;\s*)botica_session=([a-f0-9]{64})(?:;|$)/);
  return match?.[1] || null;
}
export function sessionForToken(token: string | null): SessionUser | null {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = db().prepare("SELECT u.id,u.name,u.email,u.role,u.permissions,u.read_only_permissions,u.blocked_actions,u.branch_id,u.warehouse_ids FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1").get(tokenHash(token), Date.now()) as Record<string, unknown> | undefined;
  return row ? publicUser(row) : null;
}
export function getSession(request: Request): SessionInfo { return { needsSetup: !hasUsers(), user: sessionForToken(tokenFromRequest(request)) }; }
export function requireUser(request: Request) { const user = sessionForToken(tokenFromRequest(request)); if (!user) throw new AppError("Tu sesión terminó. Inicia sesión nuevamente.", 401); return user; }
export function logout(request: Request) { const token = tokenFromRequest(request); if (token) db().prepare("DELETE FROM sessions WHERE token_hash=?").run(tokenHash(token)); }
export function sessionCookie(request: Request, token: string, clear = false) {
  const secure = new URL(request.url).protocol === "https:";
  return `${cookieName}=${clear ? "" : token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${clear ? 0 : sessionSeconds}${secure ? "; Secure" : ""}`;
}

function requireAdmin(user: SessionUser) {
  if (user.role !== "admin") throw new AppError("Solo un administrador puede gestionar usuarios.", 403);
}

function permissionList(value: unknown, role: UserRole): AccessArea[] {
  if (role === "admin") return [];
  if (!Array.isArray(value)) throw new AppError("Selecciona los módulos permitidos para este colaborador.");
  const allowed = new Set(ACCESS_AREAS.map(area => area.key));
  const permissions = [...new Set(value.filter((item): item is AccessArea => typeof item === "string" && allowed.has(item as AccessArea)))];
  if (!permissions.length) throw new AppError("Asigna al menos un módulo al colaborador.");
  return permissions;
}

function blockedActionList(value: unknown, role: UserRole, permissions: AccessArea[]): string[] {
  if (role === "admin") return [];
  if (!Array.isArray(value)) throw new AppError("Los permisos por acción no son válidos.");
  const all = new Set(Object.values(ACTION_PERMISSION_OPTIONS).flatMap(options => options.map(option => option.key)));
  const assigned = new Set(permissions.flatMap(area => ACTION_PERMISSION_OPTIONS[area].map(option => option.key)));
  const blocked = [...new Set(value.filter((item): item is string => typeof item === "string"))];
  if (blocked.length !== value.length || blocked.some(key => !all.has(key))) throw new AppError("Hay una acción bloqueada que no está reconocida.");
  if (blocked.some(key => !assigned.has(key))) throw new AppError("Solo puedes limitar acciones de módulos asignados.");
  return blocked;
}

export function listManagedUsers(actor: SessionUser) {
  requireAdmin(actor);
  return db().prepare("SELECT id,name,email,role,permissions,read_only_permissions,blocked_actions,active,code,phone,created_at,branch_id,warehouse_ids,restaurant_pin_hash,workshop_pin_hash FROM users ORDER BY id").all().map(row => {
    const value = row as Record<string, unknown>;
    return { ...publicUser(value), active: Number(value.active) === 1, code: String(value.code || ""), phone: String(value.phone || ""), createdAt: String(value.created_at || ""), restaurantPinConfigured: typeof value.restaurant_pin_hash === "string" && value.restaurant_pin_hash.length > 0, workshopPinConfigured: typeof value.workshop_pin_hash === "string" && value.workshop_pin_hash.length > 0 };
  });
}

export function listWorkshopTechnicianCandidates(actor: SessionUser, requestedBranchId: unknown) {
  requireAdmin(actor);
  const branchId = resolveBranchId(requestedBranchId);
  return listManagedUsers(actor)
    .filter(user => user.role === "collaborator" && user.branchId === branchId)
    .map(user => ({
      id: user.id,
      name: user.name,
      code: user.code,
      active: user.active,
      eligible: user.active && user.permissions.includes("workshop") && !(user.readOnlyPermissions || []).includes("workshop"),
      pinConfigured: user.workshopPinConfigured,
    }));
}

const restaurantPinPermissionKeys = new Set([
  "tables:openTable", "orders:save", "orders:cancel", "orders:cancelOrderItem",
  "orders:addDeliveryItems", "orders:transition", "orders:transitionOrderItem",
]);

function restaurantPinPermissionKey(value: unknown) {
  if (typeof value !== "string" || !restaurantPinPermissionKeys.has(value)) throw new AppError("La acción de Restaurante no es válida.", 400);
  return value;
}

export function listRestaurantStaff(actor: SessionUser, requestedBranchId: unknown, requestedPermissionKey: unknown) {
  if (actor.role === "collaborator" && !actor.permissions.includes("restaurant")) throw new AppError("No tienes acceso al restaurante.", 403);
  const permissionKey = restaurantPinPermissionKey(requestedPermissionKey);
  const branchId = actor.role === "admin" ? resolveBranchId(requestedBranchId) : actor.branchId;
  return (db().prepare("SELECT id,name,code,branch_id,permissions,read_only_permissions,blocked_actions,restaurant_pin_hash,active,role FROM users WHERE active=1 AND role='collaborator' ORDER BY name COLLATE NOCASE").all() as Record<string, unknown>[])
    .filter(value => {
      let permissions: unknown = [], readOnly: unknown = [], blocked: unknown = [];
      try { permissions = JSON.parse(String(value.permissions)); } catch { permissions = []; }
      try { readOnly = JSON.parse(String(value.read_only_permissions)); } catch { readOnly = null; }
      try { blocked = JSON.parse(String(value.blocked_actions)); } catch { blocked = null; }
      return String(value.branch_id || "main") === branchId && Array.isArray(permissions) && permissions.includes("restaurant") && Array.isArray(readOnly) && !readOnly.includes("restaurant") && Array.isArray(blocked) && !blocked.includes(permissionKey) && typeof value.restaurant_pin_hash === "string" && value.restaurant_pin_hash.length > 0;
    })
    .map(value => ({ id: Number(value.id), name: String(value.name), code: String(value.code || "") }));
}

export function listWorkshopStaff(actor: SessionUser, requestedBranchId: unknown, technicianUserIds: number[], permissionKey: string) {
  if (actor.role === "collaborator" && !actor.permissions.includes("workshop")) throw new AppError("No tienes acceso al taller.", 403);
  if (permissionKey !== "workshop:save" && permissionKey !== "workshop:transition" && permissionKey !== "workshop:resolveWarrantyClaim") throw new AppError("La acción de Taller no es válida.", 400);
  const branchId = actor.role === "admin" ? resolveBranchId(requestedBranchId) : actor.branchId;
  const allowedIds = new Set(technicianUserIds);
  return (db().prepare("SELECT id,name,code,branch_id,permissions,read_only_permissions,blocked_actions,workshop_pin_hash,active,role FROM users WHERE active=1 AND role='collaborator' ORDER BY name COLLATE NOCASE").all() as Record<string, unknown>[])
    .filter(value => {
      let permissions: unknown = [], readOnly: unknown = [], blocked: unknown = [];
      try { permissions = JSON.parse(String(value.permissions)); } catch { permissions = []; }
      try { readOnly = JSON.parse(String(value.read_only_permissions)); } catch { readOnly = null; }
      try { blocked = JSON.parse(String(value.blocked_actions)); } catch { blocked = null; }
      return allowedIds.has(Number(value.id)) && String(value.branch_id || "main") === branchId && Array.isArray(permissions) && permissions.includes("workshop") && Array.isArray(readOnly) && !readOnly.includes("workshop") && Array.isArray(blocked) && !blocked.includes(permissionKey) && typeof value.workshop_pin_hash === "string" && value.workshop_pin_hash.length > 0;
    })
    .map(value => ({ id: Number(value.id), name: String(value.name), code: String(value.code || "") }));
}

export function verifyWorkshopStaffPin(actor: SessionUser, staffValue: unknown, pinValue: unknown, branchValue: unknown, permissionKey: string, technicianUserIds: number[]) {
  if (actor.role === "collaborator" && !actor.permissions.includes("workshop")) throw new AppError("No tienes acceso al taller.", 403);
  const branchId = actor.role === "admin" ? resolveBranchId(branchValue) : actor.branchId;
  const staffId = id(staffValue), pin = typeof pinValue === "string" ? pinValue : "";
  const genericError = () => new AppError("Técnico o PIN incorrecto.", 401);
  if (!/^\d{4,6}$/.test(pin)) throw genericError();
  const row = db().prepare("SELECT id,name,code,branch_id,permissions,read_only_permissions,blocked_actions,workshop_pin_hash,active,role FROM users WHERE id=?").get(staffId) as Record<string, unknown> | undefined;
  const attempts = db().prepare("SELECT failures,locked_until FROM workshop_pin_attempts WHERE user_id=?").get(staffId) as Record<string, unknown> | undefined;
  let permissions: unknown = [], readOnly: unknown = [], blocked: unknown = [];
  try { permissions = JSON.parse(String(row?.permissions || "[]")); } catch { permissions = []; }
  try { readOnly = JSON.parse(String(row?.read_only_permissions || "[]")); } catch { readOnly = null; }
  try { blocked = JSON.parse(String(row?.blocked_actions || "[]")); } catch { blocked = null; }
  const eligible = row && Number(row.active) === 1 && row.role === "collaborator" && String(row.branch_id || "main") === branchId && technicianUserIds.includes(staffId) && Array.isArray(permissions) && permissions.includes("workshop") && Array.isArray(readOnly) && !readOnly.includes("workshop") && Array.isArray(blocked) && !blocked.includes(permissionKey) && typeof row.workshop_pin_hash === "string";
  if (eligible && attempts && Number(attempts.locked_until) > Date.now()) throw new AppError("Demasiados PIN incorrectos. Espera 5 minutos o define un PIN nuevo.", 429);
  const digest = eligible ? String(row.workshop_pin_hash) : `00000000000000000000000000000000:${"0".repeat(128)}`;
  if (!checkWorkshopPin(pin, digest) || !eligible) {
    if (eligible) {
      let alreadyLocked = false;
      transaction(() => {
        const latest = db().prepare("SELECT failures,locked_until FROM workshop_pin_attempts WHERE user_id=?").get(staffId) as Record<string, unknown> | undefined;
        const now = Date.now();
        if (latest && Number(latest.locked_until) > now) { alreadyLocked = true; return; }
        const lockExpired = Number(latest?.locked_until || 0) > 0 && Number(latest?.locked_until) <= now;
        const failures = (latest && !lockExpired ? Number(latest.failures) : 0) + 1;
        db().prepare("INSERT INTO workshop_pin_attempts(user_id,failures,locked_until) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET failures=excluded.failures,locked_until=excluded.locked_until").run(staffId, failures, failures >= 5 ? now + 300_000 : 0);
      });
      if (alreadyLocked) throw new AppError("Demasiados PIN incorrectos. Espera 5 minutos o define un PIN nuevo.", 429);
    }
    throw genericError();
  }
  db().prepare("DELETE FROM workshop_pin_attempts WHERE user_id=?").run(staffId);
  if (!Array.isArray(readOnly) || !Array.isArray(blocked) || readOnly.includes("workshop") || blocked.includes(permissionKey)) throw new AppError("Ese técnico no tiene permiso para esta acción.", 403);
  return { id: Number(row.id), name: String(row.name), code: String(row.code || "") };
}

export function verifyRestaurantStaffPin(actor: SessionUser, staffValue: unknown, pinValue: unknown, branchValue: unknown, permissionKey: string) {
  if (actor.role === "collaborator" && !actor.permissions.includes("restaurant")) throw new AppError("No tienes acceso al restaurante.", 403);
  const permittedAction = restaurantPinPermissionKey(permissionKey);
  const branchId = actor.role === "admin" ? resolveBranchId(branchValue) : actor.branchId;
  const staffId = id(staffValue);
  const pin = typeof pinValue === "string" ? pinValue : "";
  const genericError = () => new AppError("Colaborador o PIN incorrecto.", 401);
  if (!/^\d{4,8}$/.test(pin)) throw genericError();
  const row = db().prepare("SELECT id,name,code,branch_id,permissions,read_only_permissions,blocked_actions,restaurant_pin_hash,active,role FROM users WHERE id=?").get(staffId) as Record<string, unknown> | undefined;
  const attempts = db().prepare("SELECT failures,locked_until FROM restaurant_pin_attempts WHERE user_id=?").get(staffId) as Record<string, unknown> | undefined;
  let permissions: unknown = [], readOnly: unknown = [], blocked: unknown = [];
  try { permissions = JSON.parse(String(row?.permissions || "[]")); } catch { permissions = []; }
  try { readOnly = JSON.parse(String(row?.read_only_permissions || "[]")); } catch { readOnly = null; }
  try { blocked = JSON.parse(String(row?.blocked_actions || "[]")); } catch { blocked = null; }
  const eligible = row && Number(row.active) === 1 && row.role === "collaborator" && String(row.branch_id || "main") === branchId && Array.isArray(permissions) && permissions.includes("restaurant") && Array.isArray(readOnly) && !readOnly.includes("restaurant") && Array.isArray(blocked) && !blocked.includes(permittedAction) && typeof row.restaurant_pin_hash === "string";
  if (eligible && attempts && Number(attempts.locked_until) > Date.now()) throw new AppError("Demasiados PIN incorrectos. Espera 15 minutos.", 429);
  const digest = eligible ? String(row.restaurant_pin_hash) : `00000000000000000000000000000000:${"0".repeat(128)}`;
  if (!checkRestaurantPin(pin, digest) || !eligible) {
    if (eligible) {
      let alreadyLocked = false;
      transaction(() => {
        const latest = db().prepare("SELECT failures,locked_until FROM restaurant_pin_attempts WHERE user_id=?").get(staffId) as Record<string, unknown> | undefined;
        const now = Date.now();
        if (latest && Number(latest.locked_until) > now) { alreadyLocked = true; return; }
        const lockExpired = Number(latest?.locked_until || 0) > 0 && Number(latest?.locked_until) <= now;
        const failures = (latest && !lockExpired ? Number(latest.failures) : 0) + 1;
        db().prepare("INSERT INTO restaurant_pin_attempts(user_id,failures,locked_until) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET failures=excluded.failures,locked_until=excluded.locked_until").run(staffId, failures, failures >= 5 ? now + 900_000 : 0);
      });
      if (alreadyLocked) throw new AppError("Demasiados PIN incorrectos. Espera 15 minutos.", 429);
    }
    throw genericError();
  }
  db().prepare("DELETE FROM restaurant_pin_attempts WHERE user_id=?").run(staffId);
  return { id: Number(row.id), name: String(row.name), code: String(row.code || "") };
}

export function listManagedUserHistory(actor: SessionUser) {
  requireAdmin(actor);
  return db().prepare("SELECT a.id,a.action,a.details,a.created_at,u.name AS actor_name,t.name AS target_name FROM user_audit a JOIN users u ON u.id=a.actor_id JOIN users t ON t.id=a.target_user_id ORDER BY a.id DESC LIMIT 500").all().map(row => {
    const value = row as Record<string, unknown>;
    let details: unknown = {};
    try { details = JSON.parse(String(value.details)); } catch { details = {}; }
    return { id: Number(value.id), action: String(value.action), details, actor: String(value.actor_name), target: String(value.target_name), createdAt: String(value.created_at) };
  });
}

export function saveManagedUser(value: unknown, actor: SessionUser) {
  requireAdmin(actor);
  const input = object(value);
  const userId = input.id === undefined || input.id === null || input.id === "" ? null : id(input.id);
  const name = text(input.name, "Nombre", true, 150);
  const email = text(input.email, "Correo", true, 250).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError("Ingresa un correo electrónico válido.");
  const role = choice<UserRole>(input.role, ["admin", "collaborator"], "Rol");
  const permissions = permissionList(input.permissions, role);
  const allowed = new Set(ACCESS_AREAS.map(area => area.key));
  const readOnlyRaw = input.readOnlyPermissions ?? [];
  if (role === "collaborator" && !Array.isArray(readOnlyRaw)) throw new AppError("Los permisos de solo lectura no son válidos.");
  const readOnlyPermissions = role === "collaborator" && Array.isArray(readOnlyRaw)
    ? [...new Set(readOnlyRaw.filter((item): item is AccessArea => typeof item === "string" && allowed.has(item as AccessArea)))]
    : [];
  if (Array.isArray(readOnlyRaw) && role === "collaborator" && readOnlyPermissions.length !== readOnlyRaw.length) throw new AppError("Hay un módulo de solo lectura que no está reconocido.");
  if (readOnlyPermissions.some(area => !permissions.includes(area))) throw new AppError("Solo puedes marcar como lectura módulos que también asignaste.");
  const blockedActions = blockedActionList(input.blockedActions ?? [], role, permissions);
  const branchId = role === "collaborator" ? resolveBranchId(input.branchId) : "main";
  const rawWarehouseIds = role === "collaborator" ? input.warehouseIds ?? [resolveWarehouseId(undefined, branchId)] : [];
  if (!Array.isArray(rawWarehouseIds) || rawWarehouseIds.length > 100) throw new AppError("Selecciona almacenes válidos para el colaborador.");
  const warehouseIds = [...new Set(rawWarehouseIds.map(value => resolveWarehouseId(value, branchId)))];
  if (role === "collaborator" && !warehouseIds.length) throw new AppError("Asigna al menos un almacén al colaborador.");
  const code = text(input.code, "Código de usuario", false, 40);
  const phone = text(input.phone, "Celular", false, 30);
  const restaurantPin = input.restaurantPin === undefined || input.restaurantPin === null ? "" : input.restaurantPin;
  if (typeof restaurantPin !== "string" || (restaurantPin !== "" && !/^\d{4,8}$/.test(restaurantPin))) throw new AppError("El PIN de restaurante debe tener entre 4 y 8 dígitos.");
  if (restaurantPin && (role !== "collaborator" || !permissions.includes("restaurant"))) throw new AppError("Asigna el módulo Restaurante al colaborador antes de configurar su PIN.");
  if (restaurantPin && readOnlyPermissions.includes("restaurant")) throw new AppError("El PIN requiere acceso de edición al módulo Restaurante.");
  const clearRestaurantPin = (input.removeRestaurantPin === true && !restaurantPin) || role !== "collaborator" || !permissions.includes("restaurant") || readOnlyPermissions.includes("restaurant");
  const pinHash = restaurantPin ? restaurantPinHash(restaurantPin) : null;
  const workshopPin = input.workshopPin === undefined || input.workshopPin === null ? "" : input.workshopPin;
  if (typeof workshopPin !== "string" || (workshopPin !== "" && !/^\d{4,6}$/.test(workshopPin))) throw new AppError("El PIN de Taller debe tener entre 4 y 6 dígitos.");
  if (workshopPin && (role !== "collaborator" || !permissions.includes("workshop"))) throw new AppError("Asigna el módulo Taller al colaborador antes de configurar su PIN.");
  if (workshopPin && readOnlyPermissions.includes("workshop")) throw new AppError("El PIN requiere acceso de edición al módulo Taller.");
  if (workshopPin && !userId) throw new AppError("Crea el colaborador, asígnalo como técnico en Taller y luego configura su PIN.");
  const clearWorkshopPin = (input.removeWorkshopPin === true && !workshopPin) || role !== "collaborator" || !permissions.includes("workshop") || readOnlyPermissions.includes("workshop");
  const workshopHash = workshopPin ? workshopPinHash(workshopPin) : null;
  const password = input.password;
  if (password !== undefined && password !== "" && (typeof password !== "string" || password.length < 8 || password.length > 200)) throw new AppError("La contraseña debe tener entre 8 y 200 caracteres.");
  if (!userId && (typeof password !== "string" || password.length < 8)) throw new AppError("La contraseña inicial debe tener al menos 8 caracteres.");
  const hash = typeof password === "string" && password ? passwordHash(password) : null;
  return transaction(() => {
    if (userId) {
      const current = db().prepare("SELECT id,role,restaurant_pin_hash,workshop_pin_hash FROM users WHERE id=?").get(userId) as Record<string, unknown> | undefined;
      if (!current) throw new AppError("Usuario no encontrado.", 404);
      if (workshopPin) {
        const assigned = (db().prepare("SELECT data FROM module_records WHERE module='workshop-settings' AND status!='archived'").all() as Record<string, unknown>[]).some(row => {
          let data: unknown;
          try { data = JSON.parse(String(row.data)); } catch { return false; }
          if (!data || typeof data !== "object" || Array.isArray(data)) return false;
          const settings = data as Record<string, unknown>;
          return String(settings.branchId || "main") === branchId && Array.isArray(settings.technicianUserIds) && settings.technicianUserIds.includes(userId);
        });
        if (!assigned) throw new AppError("Asígnalo como técnico desde Configuración del Taller antes de definir su PIN.", 409);
      }
      if (userId === actor.id && role !== "admin") throw new AppError("No puedes quitarte el rol de administrador.", 409);
      if (String(current.role) === "admin" && role !== "admin") {
        const otherAdmins = Number(db().prepare("SELECT COUNT(*) AS count FROM users WHERE active=1 AND role='admin' AND id<>?").get(userId)!.count);
        if (!otherAdmins) throw new AppError("Debe quedar al menos un administrador activo.", 409);
      }
      if (userId === actor.id && hash) throw new AppError("Para cambiar tu contraseña, usa la opción de seguridad de tu cuenta.", 409);
      db().prepare("UPDATE users SET name=?,email=?,role=?,permissions=?,read_only_permissions=?,blocked_actions=?,code=?,phone=?,branch_id=?,warehouse_ids=?,password_hash=COALESCE(?,password_hash),restaurant_pin_hash=CASE WHEN ?=1 THEN NULL WHEN ? IS NOT NULL THEN ? ELSE restaurant_pin_hash END,workshop_pin_hash=CASE WHEN ?=1 THEN NULL WHEN ? IS NOT NULL THEN ? ELSE workshop_pin_hash END WHERE id=?").run(name, email, role, JSON.stringify(permissions), JSON.stringify(readOnlyPermissions), JSON.stringify(blockedActions), code, phone, branchId, JSON.stringify(warehouseIds), hash, clearRestaurantPin ? 1 : 0, pinHash, pinHash, clearWorkshopPin ? 1 : 0, workshopHash, workshopHash, userId);
      if (clearWorkshopPin || workshopHash) db().prepare("DELETE FROM workshop_pin_attempts WHERE user_id=?").run(userId);
      if (hash) db().prepare("DELETE FROM sessions WHERE user_id=?").run(userId);
      const details = { name, email, role, permissions, readOnlyPermissions, blockedActions, code, phone, branchId, warehouseIds, passwordReset: !!hash, restaurantPinConfigured: !clearRestaurantPin && (Boolean(pinHash) || Boolean(current.restaurant_pin_hash)), workshopPinConfigured: !clearWorkshopPin && (Boolean(workshopHash) || Boolean(current.workshop_pin_hash)) };
      db().prepare("INSERT INTO user_audit(actor_id,target_user_id,action,details,created_at) VALUES(?,?,?,?,?)").run(actor.id, userId, "Actualizó usuario", JSON.stringify(details), new Date().toISOString());
      return { saved: true };
    }
    const newId = Number(db().prepare("INSERT INTO users(name,email,password_hash,restaurant_pin_hash,role,permissions,read_only_permissions,blocked_actions,active,code,phone,created_at,branch_id,warehouse_ids) VALUES(?,?,?,?,?,?,?,?,1,?,?,?,?,?)").run(name, email, hash, clearRestaurantPin ? null : pinHash, role, JSON.stringify(permissions), JSON.stringify(readOnlyPermissions), JSON.stringify(blockedActions), code, phone, new Date().toISOString(), branchId, JSON.stringify(warehouseIds)).lastInsertRowid);
    db().prepare("INSERT INTO user_audit(actor_id,target_user_id,action,details,created_at) VALUES(?,?,?,?,?)").run(actor.id, newId, "Creó usuario", JSON.stringify({ name, email, role, permissions, readOnlyPermissions, blockedActions, code, phone, branchId, warehouseIds, restaurantPinConfigured: !clearRestaurantPin && Boolean(pinHash) }), new Date().toISOString());
    return { saved: true };
  });
}

export function setManagedUserActive(value: unknown, actor: SessionUser) {
  requireAdmin(actor);
  const input = object(value), userId = id(input.id), active = input.active === true;
  if (userId === actor.id && !active) throw new AppError("No puedes desactivar tu propia cuenta.", 409);
  return transaction(() => {
    const current = db().prepare("SELECT id,role,active FROM users WHERE id=?").get(userId) as Record<string, unknown> | undefined;
    if (!current) throw new AppError("Usuario no encontrado.", 404);
    if (!active && Number(current.active) === 1 && current.role === "admin") {
      const otherAdmins = Number(db().prepare("SELECT COUNT(*) AS count FROM users WHERE active=1 AND role='admin' AND id<>?").get(userId)!.count);
      if (!otherAdmins) throw new AppError("Debe quedar al menos un administrador activo.", 409);
    }
    db().prepare("UPDATE users SET active=? WHERE id=?").run(active ? 1 : 0, userId);
    if (!active) db().prepare("DELETE FROM sessions WHERE user_id=?").run(userId);
    db().prepare("INSERT INTO user_audit(actor_id,target_user_id,action,details,created_at) VALUES(?,?,?,?,?)").run(actor.id, userId, active ? "Reactivó acceso" : "Desactivó acceso", JSON.stringify({ active }), new Date().toISOString());
    return { saved: true };
  });
}
