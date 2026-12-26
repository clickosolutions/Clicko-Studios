import { ChevronLeft, ChevronRight } from 'lucide-react';

export function ListPagination({ label, page, pages, first, last, total, onPage, disabled = false }: {
  label: string; page: number; pages: number; first: number; last: number; total: number;
  onPage: (page: number) => void; disabled?: boolean;
}) {
  if (pages <= 1) return null;
  return <nav className="clicko-list-pagination" aria-label={`Paginação de ${label}`}>
    <span role="status" aria-live="polite">{first}–{last} de {total} {label}</span>
    <div>
      <button type="button" aria-label={`Página anterior de ${label}`} disabled={disabled || page === 1}
        onClick={() => onPage(page - 1)}><ChevronLeft size={16} aria-hidden="true"/><span>Anterior</span></button>
      <span aria-label={`Página ${page} de ${pages}`}>{page} / {pages}</span>
      <button type="button" aria-label={`Próxima página de ${label}`} disabled={disabled || page === pages}
        onClick={() => onPage(page + 1)}><span>Próxima</span><ChevronRight size={16} aria-hidden="true"/></button>
    </div>
  </nav>;
}
