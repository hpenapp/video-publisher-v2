/**
 * Aviso de Windows sin dependencias: PowerShell 5.1 con `Windows.UI.Notifications` y, si falla, un
 * globo de `NotifyIcon`. El guion es fijo (`-EncodedCommand`); el texto viaja por la entrada estándar
 * como JSON en base64, así que nunca se interpola en una línea de comandos ni en el guion. Además
 * el texto se asigna con `CreateTextNode`/`BalloonTipText`, que no interpretan marcas.
 */
import { execFile } from "node:child_process";
import path from "node:path";
import type { Notificador } from "../puertos/notificador.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";

const MAXIMO_TITULO = 60;
const MAXIMO_TEXTO = 200;
const TIEMPO_MAXIMO_MS = 20_000;

/** Identificador de aplicación de Windows PowerShell: así el sistema acepta el toast sin registrar nada. */
const APP_ID = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

export const GUION_AVISO = `
$ErrorActionPreference = 'Stop'
$entrada = [Console]::In.ReadToEnd().Trim()
$datos = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($entrada)) | ConvertFrom-Json
try {
  [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
  [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
  $xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent('ToastText02')
  $textos = $xml.GetElementsByTagName('text')
  [void]$textos.Item(0).AppendChild($xml.CreateTextNode([string]$datos.titulo))
  [void]$textos.Item(1).AppendChild($xml.CreateTextNode([string]$datos.texto))
  $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${APP_ID}').Show($toast)
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $icono = New-Object System.Windows.Forms.NotifyIcon
  $icono.Icon = [System.Drawing.SystemIcons]::Information
  $icono.Visible = $true
  $icono.BalloonTipTitle = [string]$datos.titulo
  $icono.BalloonTipText = [string]$datos.texto
  $icono.ShowBalloonTip(8000)
  Start-Sleep -Seconds 9
  $icono.Dispose()
}
`;

/** Lo que se ejecuta: archivo, argumentos fijos y entrada estándar. */
export interface Ejecucion {
  archivo: string;
  argumentos: string[];
  entrada: string;
}

export type Ejecutor = (ejecucion: Ejecucion) => Promise<void>;

/** Texto recortado y sin secretos ni rutas. */
export function limpiarAviso(
  aviso: { titulo: string; texto: string },
  entorno: Record<string, string | undefined>,
): { titulo: string; texto: string } {
  const limpio = (texto: string, maximo: number) =>
    sinRutas(ocultar(texto, entorno)).replace(/\s+/g, " ").trim().slice(0, maximo);
  return { titulo: limpio(aviso.titulo, MAXIMO_TITULO), texto: limpio(aviso.texto, MAXIMO_TEXTO) };
}

/**
 * Ruta absoluta de PowerShell 5.1 (`%SystemRoot%\\System32\\WindowsPowerShell\\v1.0`), para no depender
 * del PATH: un `powershell.exe` colado antes en el PATH no se ejecutaría con nuestro texto.
 */
export function rutaPowerShell(entorno: Record<string, string | undefined>): string {
  const raiz = entorno.SystemRoot || entorno.windir || "C:\\Windows";
  return path.win32.join(raiz, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

/** Sin shell: `execFile` con argumentos fijos; el texto solo entra por stdin. */
export const ejecutarPowerShell: Ejecutor = ({ archivo, argumentos, entrada }) =>
  new Promise((resolver, rechazar) => {
    const proceso = execFile(
      archivo,
      argumentos,
      { windowsHide: true, timeout: TIEMPO_MAXIMO_MS },
      (error) =>
        error ? rechazar(new Error("No se pudo mostrar el aviso de Windows.")) : resolver(),
    );
    proceso.stdin?.on("error", () => {});
    proceso.stdin?.end(entrada);
  });

export function crearNotificadorWindows(deps: {
  entorno: Record<string, string | undefined>;
  ejecutar?: Ejecutor;
}): Notificador {
  const { entorno, ejecutar = ejecutarPowerShell } = deps;
  const guion = Buffer.from(GUION_AVISO, "utf16le").toString("base64");
  return {
    async avisar(aviso) {
      const limpio = limpiarAviso(aviso, entorno);
      await ejecutar({
        archivo: rutaPowerShell(entorno),
        argumentos: [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-EncodedCommand",
          guion,
        ],
        entrada: Buffer.from(JSON.stringify(limpio), "utf8").toString("base64"),
      });
    },
  };
}
