import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Contador } from "../../src/web/estudio/Contador.tsx";

describe("Contador", () => {
  it("cuenta puntos de código: un emoji simple vale 1", () => {
    render(<Contador red="youtube" campo="titulo" valor="🦁" />);
    expect(screen.getByText(/1 \/ 100 caracteres/)).toBeInTheDocument();
  });

  it("un emoji compuesto (familia) vale 5 puntos de código, no 1 ni 8", () => {
    render(<Contador red="instagram" campo="texto" valor="👨‍👩‍👧" />);
    expect(screen.getByText(/5 \/ 2,200 caracteres/)).toBeInTheDocument();
  });

  it("TikTok cuenta unidades UTF-16: el mismo emoji simple vale 2", () => {
    render(<Contador red="tiktok" campo="texto" valor="🦁" />);
    expect(screen.getByText(/2 \/ 2,200 unidades UTF-16/)).toBeInTheDocument();
  });

  it("YouTube mide el texto en bytes cuando es el límite más ajustado", () => {
    render(<Contador red="youtube" campo="texto" valor={"🦁".repeat(1000)} />);
    expect(screen.getByText(/4,000 \/ 5,000 bytes/)).toBeInTheDocument();
  });

  it("al exceder avisa con icono y texto, no solo con color", () => {
    const { container } = render(<Contador red="youtube" campo="titulo" valor={"a".repeat(103)} />);
    expect(screen.getByText(/excede por 3/)).toBeInTheDocument();
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(container.firstElementChild).toHaveAttribute("data-excede", "true");
  });

  it("en el límite exacto no excede", () => {
    const { container } = render(<Contador red="youtube" campo="titulo" valor={"a".repeat(100)} />);
    expect(container.firstElementChild).toHaveAttribute("data-excede", "false");
    expect(screen.queryByText(/excede/)).not.toBeInTheDocument();
  });
});
