/**
 * Código ou PIN para a pessoa ler em voz alta ou repassar. O leitor de tela lê dígito por
 * dígito ("0 0 6 6"), e não como número ("sessenta e seis"); na tela, os dígitos ficam juntos.
 */
export const Digits = ({ value, className }: { value: string; className?: string }) => (
  <span className={className}>
    <span aria-hidden="true">{value}</span>
    <span className="sr-only">{value.split("").join(" ")}</span>
  </span>
);
