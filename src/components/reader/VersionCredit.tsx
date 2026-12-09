/**
 * Crédito de la versión al pie del capítulo (los términos de API.Bible lo exigen junto al texto, y las
 * licencias CC piden atribución). Una línea corta a la vista y, si la editorial manda un aviso más largo
 * (API.Bible: `Chapter.copyrightFull`), «Ver aviso completo» lo despliega ahí mismo, como en Sabidú.
 */
export function VersionCredit({ short, full }: { short: string; full?: string }) {
  const more = full && full !== short ? full : null;
  if (!more) {
    return <p className="mt-8 text-caption leading-relaxed text-muted-foreground/60">{short}</p>;
  }
  return (
    <details className="group mt-8 text-caption leading-relaxed text-muted-foreground/60">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        {short}{" "}
        <span className="font-semibold text-muted-foreground underline underline-offset-2 group-open:hidden">
          Ver aviso completo
        </span>
      </summary>
      <p className="mt-2">{more}</p>
    </details>
  );
}
