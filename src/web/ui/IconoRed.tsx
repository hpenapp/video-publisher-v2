import type { Red } from "../../compartido/redes.ts";
import { NOMBRES_RED } from "../../compartido/redes.ts";

interface Props {
  red: Red;
  tamano?: number;
  className?: string;
  /** Con título es una imagen con nombre; sin él, decorativo. */
  titulo?: boolean;
}

/** Logos simplificados y propios; usan `currentColor`. */
export function IconoRed({ red, tamano = 16, className, titulo = false }: Props) {
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: es decorativo (aria-hidden) o lleva su propio <title>
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      role={titulo ? "img" : undefined}
      aria-hidden={titulo ? undefined : true}
    >
      {titulo ? <title>{NOMBRES_RED[red]}</title> : null}
      {red === "youtube" ? (
        <>
          <path d="M22.5 7.2a2.6 2.6 0 0 0-1.8-1.8C19.1 5 12 5 12 5s-7.1 0-8.7.4A2.6 2.6 0 0 0 1.5 7.2C1 8.8 1 12 1 12s0 3.2.5 4.8a2.6 2.6 0 0 0 1.8 1.8C4.9 19 12 19 12 19s7.1 0 8.7-.4a2.6 2.6 0 0 0 1.8-1.8c.5-1.6.5-4.8.5-4.8s0-3.2-.5-4.8Z" />
          <path d="m10 15 5-3-5-3v6Z" fill="var(--superficie)" />
        </>
      ) : null}
      {red === "tiktok" ? (
        <path d="M16.6 3c.3 2.3 1.6 3.7 3.9 3.9v3.1a7 7 0 0 1-3.8-1.2v6.2a5.6 5.6 0 1 1-5.6-5.6c.3 0 .6 0 .9.1v3.2a2.5 2.5 0 1 0 1.6 2.3V3h3Z" />
      ) : null}
      {red === "instagram" ? (
        <path
          fillRule="evenodd"
          d="M7.5 2h9A5.5 5.5 0 0 1 22 7.5v9a5.5 5.5 0 0 1-5.5 5.5h-9A5.5 5.5 0 0 1 2 16.5v-9A5.5 5.5 0 0 1 7.5 2Zm0 2A3.5 3.5 0 0 0 4 7.5v9A3.5 3.5 0 0 0 7.5 20h9a3.5 3.5 0 0 0 3.5-3.5v-9A3.5 3.5 0 0 0 16.5 4h-9ZM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm5.3-3.1a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Z"
        />
      ) : null}
      {red === "facebook" ? (
        <path d="M12 2a10 10 0 0 0-1.6 19.9v-7H7.9V12h2.5V9.8c0-2.5 1.5-3.9 3.8-3.9 1.1 0 2.2.2 2.2.2v2.5h-1.3c-1.2 0-1.6.8-1.6 1.6V12h2.8l-.4 2.9h-2.3v7A10 10 0 0 0 12 2Z" />
      ) : null}
    </svg>
  );
}
