"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { MenuItemForm, type MenuItemFields } from "@/components/manager/menu-item-form";
import { MenuPhoto } from "@/components/ui/menu-photo";
import { BADGE, BUTTON, CARD, EMPTY, INPUT, LABEL } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { afterRender } from "@/lib/focus";
import { STATION_LABEL } from "@/lib/labels";
import { MENU_LIMITS, type MenuChange } from "@/lib/menu-editor";
import { formatCents } from "@/lib/money";
import type { MenuCategory, MenuItem } from "@/types/domain";
import type { Menu } from "@/types/store";

type Props = {
  menu: Menu;
  busy: string | null;
  run: (key: string, path: string, body?: unknown) => Promise<boolean>;
};

/** O que está aberto: um formulário ou a confirmação de uma exclusão. */
type Open =
  | { kind: "new_item"; categoryId: string }
  | { kind: "edit_item"; itemId: string }
  | { kind: "rename"; categoryId: string }
  | { kind: "delete"; id: string }
  | null;

/**
 * Cardápio para o gerente: categorias e itens, com criar, editar, ordenar e excluir.
 * Cada botão manda uma mudança só; o cardápio na tela vem sempre do servidor.
 */
export const MenuEditor = ({ menu, busy, run }: Props) => {
  const [open, setOpenState] = useState<Open>(null);
  const container = useRef<HTMLDivElement>(null);
  const categories = [...menu.categories].sort((a, b) => a.position - b.position);

  /** Um botão do editor pelo `data-*` (ex.: `data-edit="<id>"`). */
  const control = (attribute: string, id: string) =>
    container.current?.querySelector<HTMLElement>(`[data-${attribute}="${CSS.escape(id)}"]`);

  /**
   * Abre ou fecha um formulário. Ao fechar, o foco volta para o botão que o abriu (o formulário
   * some e o foco cairia no `<body>`); ao abrir, o próprio formulário leva o foco ao primeiro campo.
   */
  const setOpen = (next: Open) => {
    const previous = open;
    setOpenState(next);
    if (next !== null || previous === null) return;
    const trigger =
      previous.kind === "edit_item"
        ? () => control("edit", previous.itemId)
        : previous.kind === "rename"
          ? () => control("rename", previous.categoryId)
          : previous.kind === "new_item"
            ? () => control("new-item", previous.categoryId)
            : () => control("delete", previous.id);
    afterRender(() => trigger()?.focus());
  };

  const change = (key: string, body: MenuChange) => {
    const result = run(key, "/api/staff/menu", body);
    if (body.type === "move_item" || body.type === "move_category") {
      // a linha muda de lugar e o navegador tira o foco dela: o foco volta para a mesma seta,
      // ou para a outra, se a linha chegou à ponta da lista
      const kind = body.type === "move_item" ? "move" : "move-category";
      const other = body.direction === "up" ? "down" : "up";
      void result.then(() =>
        afterRender(() => {
          const same = control(kind, `${body.direction}:${body.id}`);
          const target = same?.getAttribute("aria-disabled") === "true" ? control(kind, `${other}:${body.id}`) : same;
          target?.focus();
        }),
      );
    }
    return result;
  };

  return (
    <div ref={container} className="flex flex-col gap-6">
      <p className="text-muted">
        As mudanças aparecem na hora para os clientes. Pedidos já feitos guardam o nome e o preço do momento.
      </p>
      {categories.map((category, index) => (
        <CategorySection
          key={category.id}
          category={category}
          categories={categories}
          items={menu.items.filter((item) => item.categoryId === category.id)}
          first={index === 0}
          last={index === categories.length - 1}
          open={open}
          setOpen={setOpen}
          busy={busy}
          change={change}
        />
      ))}
      {categories.length < MENU_LIMITS.categories && <NewCategoryForm busy={busy === "nova-categoria"} change={change} />}
    </div>
  );
};

type SectionProps = {
  category: MenuCategory;
  categories: MenuCategory[];
  items: MenuItem[];
  first: boolean;
  last: boolean;
  open: Open;
  setOpen: (open: Open) => void;
  busy: string | null;
  change: (key: string, body: MenuChange) => Promise<boolean>;
};

const CategorySection = ({ category, categories, items, first, last, open, setOpen, busy, change }: SectionProps) => {
  const headingId = `categoria-${category.id}`;
  const renaming = open?.kind === "rename" && open.categoryId === category.id;
  const deleting = open?.kind === "delete" && open.id === category.id;
  const adding = open?.kind === "new_item" && open.categoryId === category.id;
  const saveItem = (key: string, fields: MenuItemFields, id?: string) =>
    change(key, { type: "save_item", ...(id && { id }), ...fields });

  return (
    <section aria-labelledby={headingId} className={cn(CARD, "flex flex-col gap-4 p-4")}>
      {renaming ? (
        <RenameForm
          category={category}
          busy={busy === category.id}
          onSubmit={async (name) => {
            if (await change(category.id, { type: "save_category", id: category.id, name })) setOpen(null);
          }}
          onCancel={() => setOpen(null)}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id={headingId} className="text-xl font-bold">
            {category.name}
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON.small}
              data-move-category={`up:${category.id}`}
              aria-disabled={first || busy === category.id}
              onClick={() => !first && void change(category.id, { type: "move_category", id: category.id, direction: "up" })}
              aria-label={`Subir a categoria ${category.name}`}
            >
              ↑
            </button>
            <button
              type="button"
              className={BUTTON.small}
              data-move-category={`down:${category.id}`}
              aria-disabled={last || busy === category.id}
              onClick={() => !last && void change(category.id, { type: "move_category", id: category.id, direction: "down" })}
              aria-label={`Descer a categoria ${category.name}`}
            >
              ↓
            </button>
            <button
              type="button"
              className={BUTTON.smallGhost}
              data-rename={category.id}
              onClick={() => setOpen({ kind: "rename", categoryId: category.id })}
              aria-label={`Renomear a categoria ${category.name}`}
            >
              Renomear
            </button>
            {items.length === 0 && (
              <DeleteButton
                id={category.id}
                label={`a categoria ${category.name}`}
                confirming={deleting}
                busy={busy === category.id}
                onAsk={() => setOpen({ kind: "delete", id: category.id })}
                onCancel={() => setOpen(null)}
                onConfirm={() =>
                  void change(category.id, { type: "delete_category", id: category.id }).then((ok) => ok && setOpen(null))
                }
              />
            )}
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <p className={EMPTY}>Nenhum item nesta categoria.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border" aria-label={`Itens de ${category.name}`}>
          {items.map((item, index) =>
            open?.kind === "edit_item" && open.itemId === item.id ? (
              <li key={item.id} className="py-3">
                <MenuItemForm
                  categories={categories}
                  item={item}
                  categoryId={category.id}
                  busy={busy === item.id}
                  onSubmit={(fields) => saveItem(item.id, fields, item.id)}
                  onCancel={() => setOpen(null)}
                />
              </li>
            ) : (
              <li key={item.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="flex min-w-0 items-center gap-3 sm:flex-1">
                  <MenuPhoto
                    src={item.photoUrl}
                    alt={item.name}
                    sizes="64px"
                    className={cn("size-16 rounded-2xl", !item.available && "opacity-50 grayscale")}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {item.name}
                      {!item.available && <span className={cn(BADGE.neutral, "ml-2")}>esgotado</span>}
                    </p>
                    <p className="text-sm text-muted">
                      {formatCents(item.priceCents)} · {STATION_LABEL[item.station]}
                    </p>
                    {item.description && <p className="line-clamp-2 text-sm text-muted">{item.description}</p>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={BUTTON.small}
                    data-move={`up:${item.id}`}
                    aria-disabled={index === 0 || busy === item.id}
                    onClick={() => index > 0 && void change(item.id, { type: "move_item", id: item.id, direction: "up" })}
                    aria-label={`Subir ${item.name}`}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className={BUTTON.small}
                    data-move={`down:${item.id}`}
                    aria-disabled={index === items.length - 1 || busy === item.id}
                    onClick={() =>
                      index < items.length - 1 && void change(item.id, { type: "move_item", id: item.id, direction: "down" })
                    }
                    aria-label={`Descer ${item.name}`}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className={BUTTON.smallGhost}
                    data-edit={item.id}
                    onClick={() => setOpen({ kind: "edit_item", itemId: item.id })}
                    aria-label={`Editar ${item.name}`}
                  >
                    Editar
                  </button>
                  <DeleteButton
                    id={item.id}
                    label={item.name}
                    confirming={open?.kind === "delete" && open.id === item.id}
                    busy={busy === item.id}
                    onAsk={() => setOpen({ kind: "delete", id: item.id })}
                    onCancel={() => setOpen(null)}
                    onConfirm={() =>
                      void change(item.id, { type: "delete_item", id: item.id }).then((ok) => ok && setOpen(null))
                    }
                  />
                </div>
              </li>
            ),
          )}
        </ul>
      )}

      {adding ? (
        <MenuItemForm
          categories={categories}
          categoryId={category.id}
          busy={busy === `novo-${category.id}`}
          onSubmit={(fields) => saveItem(`novo-${category.id}`, fields)}
          onCancel={() => setOpen(null)}
        />
      ) : (
        <button
          type="button"
          className={cn(BUTTON.secondary, "self-start")}
          data-new-item={category.id}
          onClick={() => setOpen({ kind: "new_item", categoryId: category.id })}
          aria-label={`Novo item em ${category.name}`}
        >
          + Novo item
        </button>
      )}
    </section>
  );
};

type DeleteProps = {
  /** Id do item ou da categoria (para o foco voltar ao "Excluir" depois de cancelar). */
  id: string;
  label: string;
  confirming: boolean;
  busy: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
};

/** Excluir em dois passos: o primeiro clique só pergunta. */
const DeleteButton = ({ id, label, confirming, busy, onAsk, onCancel, onConfirm }: DeleteProps) =>
  confirming ? (
    <>
      <button
        type="button"
        className={BUTTON.smallDanger}
        aria-disabled={busy}
        onClick={() => !busy && onConfirm()}
        aria-label={`Confirmar exclusão de ${label}`}
      >
        Confirmar exclusão
      </button>
      <button type="button" className={BUTTON.smallGhost} onClick={onCancel}>
        Cancelar
      </button>
    </>
  ) : (
    <button type="button" className={BUTTON.smallGhost} data-delete={id} onClick={onAsk} aria-label={`Excluir ${label}`}>
      Excluir
    </button>
  );

const RenameForm = ({
  category,
  busy,
  onSubmit,
  onCancel,
}: {
  category: MenuCategory;
  busy: boolean;
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
}) => {
  const [name, setName] = useState(category.name);
  const input = useRef<HTMLInputElement>(null);
  // abre no lugar do título: o foco entra no campo
  useEffect(() => {
    input.current?.focus();
  }, []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    void onSubmit(name.trim());
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-end" aria-label={`Renomear ${category.name}`}>
      <label className="flex flex-1 flex-col gap-1">
        <span className={LABEL}>Nome da categoria</span>
        <input
          ref={input}
          className={INPUT}
          required
          maxLength={MENU_LIMITS.categoryName}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button type="submit" className={BUTTON.primary} aria-disabled={busy || !name.trim()}>
        Salvar
      </button>
      <button type="button" className={BUTTON.ghost} onClick={onCancel}>
        Cancelar
      </button>
    </form>
  );
};

const NewCategoryForm = ({
  busy,
  change,
}: {
  busy: boolean;
  change: (key: string, body: MenuChange) => Promise<boolean>;
}) => {
  const [name, setName] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    if (await change("nova-categoria", { type: "save_category", name: name.trim() })) setName("");
  };
  return (
    <form
      onSubmit={submit}
      className={cn(CARD, "flex flex-col gap-2 p-4 sm:flex-row sm:items-end")}
      aria-label="Nova categoria"
    >
      <label className="flex flex-1 flex-col gap-1">
        <span className={LABEL}>Nova categoria</span>
        <input
          className={INPUT}
          required
          maxLength={MENU_LIMITS.categoryName}
          placeholder="Ex.: Petiscos"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button type="submit" className={BUTTON.primary} aria-disabled={busy || !name.trim()}>
        Criar categoria
      </button>
    </form>
  );
};
