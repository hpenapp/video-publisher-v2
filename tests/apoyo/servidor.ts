/**
 * Precarga para probar `main.ts` en un proceso hijo, después de la guardia y de `cli.ts`.
 * Windows no entrega señales entre procesos: una línea por la entrada estándar emite `SIGINT`.
 */
const { PRUEBA_PUERTO, PRUEBA_CLAVE, PRUEBA_HOST, PRUEBA_HOSTS_PERMITIDOS } = process.env;

if (!PRUEBA_PUERTO) throw new Error("Precarga de pruebas: falta el puerto del servidor.");
process.env.VP_PUERTO = PRUEBA_PUERTO;
if (PRUEBA_CLAVE) process.env.VP_ACCESO_CLAVE = PRUEBA_CLAVE;
if (PRUEBA_HOST) process.env.VP_HOST = PRUEBA_HOST;
if (PRUEBA_HOSTS_PERMITIDOS) process.env.VP_HOSTS_PERMITIDOS = PRUEBA_HOSTS_PERMITIDOS;

process.stdin.once("data", () => {
  process.stdin.destroy();
  process.emit("SIGINT");
});
process.stdin.unref();
