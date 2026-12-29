/**
 * Los comentarios son contenido de terceros. React ya escapa el texto, pero aquí además se quitan los
 * caracteres de control y los que invierten el sentido de la lectura, y se acota la longitud. Nunca se
 * usa `dangerouslySetInnerHTML` con estos textos.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: justamente se eliminan.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;

export const MAXIMO_COMENTARIO_VISIBLE = 2000;

export function textoSeguro(texto: string): string {
  const limpio = texto.replace(CONTROL, "");
  return limpio.length > MAXIMO_COMENTARIO_VISIBLE
    ? `${limpio.slice(0, MAXIMO_COMENTARIO_VISIBLE)}…`
    : limpio;
}
