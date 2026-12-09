import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/PageParts";

/**
 * Datos del responsable de Manantial para los textos legales (/privacidad y
 * /terminos). ⚠️ Rellenar antes de publicar en la App Store: mientras tengan
 * «[COMPLETAR: …]» las páginas lo muestran tal cual.
 */
export const LEGAL = {
  /** Persona o entidad responsable de la app y de los datos. */
  owner: "[COMPLETAR: nombre del responsable]",
  /** Correo donde se atienden dudas, denuncias y solicitudes de datos. */
  email: "[COMPLETAR: email de contacto]",
  /** País cuya ley rige los términos y donde reside el responsable. */
  country: "[COMPLETAR: país]",
  /** Fecha de la última revisión de los textos. */
  updated: "9 de diciembre de 2026",
} as const;

const isPlaceholder = (s: string) => s.startsWith("[COMPLETAR");

/** Enlace de correo (o el marcador, sin enlace, mientras no se rellene). */
export function ContactEmail() {
  if (isPlaceholder(LEGAL.email)) return <Placeholder>{LEGAL.email}</Placeholder>;
  return (
    <a href={`mailto:${LEGAL.email}`} className="text-primary font-medium">
      {LEGAL.email}
    </a>
  );
}

export function Placeholder({ children }: { children: ReactNode }) {
  return <mark className="rounded px-1 bg-warning/15 text-warning font-semibold">{children}</mark>;
}

/** Texto del responsable/país: resalta el marcador si sigue sin rellenar. */
export function LegalValue({ value }: { value: string }) {
  return isPlaceholder(value) ? <Placeholder>{value}</Placeholder> : <>{value}</>;
}

/** Plantilla de /privacidad y /terminos: misma cabecera que las secciones y
 *  una columna de lectura cómoda, con un índice de apartados. */
export function LegalPage({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <AppShell>
      <PageHeader eyebrow="Manantial" title={title} subtitle={subtitle} />
      <article className="px-6 pb-28 text-body-sm text-foreground/85 leading-relaxed space-y-7">
        <p className="text-caption text-muted-foreground">Última revisión: {LEGAL.updated}</p>
        {children}
        <nav className="pt-2 flex flex-wrap gap-x-4 gap-y-2 text-footnote font-semibold text-primary">
          <Link to="/privacidad">Política de privacidad</Link>
          <Link to="/terminos">Términos de uso</Link>
          <Link to="/perfil">Volver al Perfil</Link>
        </nav>
      </article>
    </AppShell>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h2 className="text-headline font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function LegalList({ children }: { children: ReactNode }) {
  return <ul className="list-disc pl-5 space-y-1.5 marker:text-muted-foreground/60">{children}</ul>;
}

/** «Al continuar aceptas…»: debajo de los botones de acceso y registro. */
export function LegalConsent({ className = "" }: { className?: string }) {
  return (
    <p className={`text-center text-caption text-muted-foreground text-balance ${className}`}>
      Al continuar aceptas los{" "}
      <Link to="/terminos" className="font-semibold text-foreground/80 underline">
        Términos de uso
      </Link>{" "}
      y la{" "}
      <Link to="/privacidad" className="font-semibold text-foreground/80 underline">
        Política de privacidad
      </Link>
      .
    </p>
  );
}
