import { randomBytes, scryptSync } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { StringDecoder } from "node:string_decoder";
import { DatabaseSync } from "node:sqlite";

function readSecret(prompt) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    throw new Error("Ejecuta este comando desde una terminal interactiva para ocultar la contraseña.");
  }

  return new Promise((resolveSecret, rejectSecret) => {
    const input = process.stdin;
    const decoder = new StringDecoder("utf8");
    let value = "";
    let finished = false;

    function finish(error) {
      if (finished) return;
      finished = true;
      input.removeListener("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      if (error) rejectSecret(error);
      else resolveSecret(value);
    }

    function onData(buffer) {
      for (const character of decoder.write(buffer)) {
        if (character === "\u0003") return finish(new Error("Operación cancelada."));
        if (character === "\r" || character === "\n") return finish();
        if (character === "\u007f" || character === "\b") {
          if (value.length) {
            value = Array.from(value).slice(0, -1).join("");
            process.stdout.write("\b \b");
          }
          continue;
        }
        if (character >= " ") {
          value += character;
          process.stdout.write("•");
        }
      }
    }

    process.stdout.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

const dbPath = process.env.BOTICA_DB_PATH || resolve(process.cwd(), ".data/botica.sqlite");
if (!existsSync(dbPath)) {
  console.error(`No existe la base local: ${dbPath}`);
  process.exitCode = 1;
} else {
  const database = new DatabaseSync(dbPath);
  try {
    const readline = createInterface({ input: process.stdin, output: process.stdout });
    const email = (await readline.question("Correo del administrador local: ")).trim().toLowerCase();
    readline.close();

    const admin = database.prepare("SELECT id,email FROM users WHERE email=? COLLATE NOCASE AND role='admin'").get(email);
    if (!admin) throw new Error("No hay un administrador local con ese correo.");

    const password = await readSecret("Nueva contraseña (8–200 caracteres): ");
    const confirmation = await readSecret("Repite la contraseña: ");
    if (password.length < 8 || password.length > 200) throw new Error("La contraseña debe tener entre 8 y 200 caracteres.");
    if (password !== confirmation) throw new Error("Las contraseñas no coinciden.");

    const salt = randomBytes(16).toString("hex");
    const hash = `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
    database.exec("BEGIN IMMEDIATE");
    try {
      const updated = database.prepare("UPDATE users SET password_hash=? WHERE id=? AND role='admin'").run(hash, Number(admin.id));
      if (updated.changes !== 1) throw new Error("La cuenta de administrador cambió durante el restablecimiento.");
      database.prepare("DELETE FROM sessions WHERE user_id=?").run(Number(admin.id));
      database.prepare("DELETE FROM login_attempts WHERE email=? COLLATE NOCASE").run(String(admin.email));
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }

    console.log("Contraseña local actualizada. Las sesiones anteriores del administrador se cerraron.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "No se pudo actualizar la contraseña.");
    process.exitCode = 1;
  } finally {
    database.close();
  }
}
