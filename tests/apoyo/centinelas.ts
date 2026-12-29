/**
 * Precarga (`node --import`) de la auditoría de secretos: tras la guardia, que borra las
 * credenciales reales, deja en el entorno del hijo credenciales **inventadas** (centinelas) que
 * la prueba busca después en respuestas, logs, base y compilado. `PRUEBA_CENTINELAS` es un JSON
 * `{NOMBRE: valor}`.
 */
const crudo = process.env.PRUEBA_CENTINELAS;
if (!crudo) throw new Error("Precarga de pruebas: faltan los centinelas.");
for (const [nombre, valor] of Object.entries(JSON.parse(crudo) as Record<string, string>)) {
  process.env[nombre] = valor;
}
delete process.env.PRUEBA_CENTINELAS;
