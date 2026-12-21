"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label } from "@/components/ui/input";
import {
  addBrand,
  deleteBrand,
  reorderBrands,
  updateBrand,
  type BrandFormState,
} from "../brands/actions";

export type DashboardBrand = {
  id: string;
  name: string;
  url: string | null;
  logoSrc: string | null;
};

const initialState: BrandFormState = {};

export function BrandsManager({ brands: initial }: { brands: DashboardBrand[] }) {
  const [brands, setBrands] = useState(initial);
  const [prevInitial, setPrevInitial] = useState(initial);
  const [, startTransition] = useTransition();

  // Resync local (drag) state when the server sends fresh data — same
  // "adjust state during render" approach as the links and social managers.
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    setBrands(initial);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setBrands((current) => {
      const oldIndex = current.findIndex((b) => b.id === active.id);
      const newIndex = current.findIndex((b) => b.id === over.id);
      const next = arrayMove(current, oldIndex, newIndex);
      startTransition(() => reorderBrands(next.map((b) => b.id)));
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <AddBrandForm />

      {brands.length === 0 ? (
        <p className="rounded-md border-2 border-dashed border-border-strong p-6 text-center text-sm text-ink-muted">
          No brands yet. Add the first one above and a Brand partners button
          appears on your page.
        </p>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
        >
          <SortableContext
            items={brands.map((b) => b.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="flex flex-col gap-3">
              {brands.map((brand) => (
                <SortableBrandRow key={brand.id} brand={brand} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}

function AddBrandForm() {
  const [state, formAction, pending] = useActionState(addBrand, initialState);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state.ok]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="flex flex-col gap-4 rounded-md border-hard bg-surface p-4 shadow-hard"
    >
      <h2 className="font-display text-xl">Add a brand</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="brand-name">Brand name</Label>
          <Input id="brand-name" name="name" required maxLength={60} />
        </div>
        <div>
          <Label htmlFor="brand-url">Link (optional)</Label>
          <Input id="brand-url" name="url" type="text" placeholder="brand.com" />
        </div>
      </div>
      <div>
        <Label htmlFor="brand-logo">Logo (optional)</Label>
        <input
          id="brand-logo"
          name="logo"
          type="file"
          accept="image/*"
          className="block w-full text-sm file:mr-3 file:rounded-md file:border-2 file:border-border-strong file:bg-surface-raised file:px-3 file:py-1.5 file:text-xs file:font-semibold file:uppercase"
        />
        <p className="mt-1 text-xs text-ink-muted">
          JPG, PNG, GIF or WebP, up to 8MB. A square or transparent PNG looks best.
        </p>
      </div>
      {state.error ? (
        <p role="alert" className="text-sm font-semibold text-danger">
          {state.error}
        </p>
      ) : null}
      {state.ok ? <Badge className="self-start">Added</Badge> : null}
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Adding…" : "Add brand"}
      </Button>
    </form>
  );
}

function SortableBrandRow({ brand }: { brand: DashboardBrand }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: brand.id });
  const [editing, setEditing] = useState(false);
  const [removing, startRemove] = useTransition();

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : 1,
        zIndex: isDragging ? 10 : undefined,
      }}
      className="flex flex-col gap-3 rounded-md border-hard bg-surface-raised p-3"
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={`Drag ${brand.name} to reorder`}
          className="cursor-grab touch-none px-1 text-lg text-ink-muted active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          ⠿
        </button>
        <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-md border-2 border-border-strong bg-surface text-lg font-bold">
          {brand.logoSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brand.logoSrc} alt="" className="h-full w-full object-contain" />
          ) : (
            <span aria-hidden>{brand.name.charAt(0).toUpperCase()}</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{brand.name}</p>
          {brand.url ? (
            <p className="truncate text-xs text-ink-muted">{brand.url}</p>
          ) : null}
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
        >
          {editing ? "Close" : "Edit"}
        </Button>
        <Button
          type="button"
          variant="danger"
          size="sm"
          disabled={removing}
          onClick={() => {
            if (confirm(`Remove ${brand.name}?`)) {
              startRemove(() => deleteBrand(brand.id));
            }
          }}
        >
          Remove
        </Button>
      </div>
      {editing ? <EditBrandForm brand={brand} onDone={() => setEditing(false)} /> : null}
    </li>
  );
}

function EditBrandForm({
  brand,
  onDone,
}: {
  brand: DashboardBrand;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(
    updateBrand.bind(null, brand.id),
    initialState,
  );

  useEffect(() => {
    if (state.ok) onDone();
  }, [state.ok, onDone]);

  const id = `edit-${brand.id}`;
  return (
    <form action={formAction} className="flex flex-col gap-3 border-t-2 border-border-strong pt-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${id}-name`}>Brand name</Label>
          <Input id={`${id}-name`} name="name" required maxLength={60} defaultValue={brand.name} />
        </div>
        <div>
          <Label htmlFor={`${id}-url`}>Link (optional)</Label>
          <Input id={`${id}-url`} name="url" type="text" defaultValue={brand.url ?? ""} />
        </div>
      </div>
      <div>
        <Label htmlFor={`${id}-logo`}>{brand.logoSrc ? "Replace logo" : "Logo"}</Label>
        <input
          id={`${id}-logo`}
          name="logo"
          type="file"
          accept="image/*"
          className="block w-full text-sm file:mr-3 file:rounded-md file:border-2 file:border-border-strong file:bg-surface file:px-3 file:py-1.5 file:text-xs file:font-semibold file:uppercase"
        />
      </div>
      {brand.logoSrc ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="removeLogo" />
          Remove the current logo
        </label>
      ) : null}
      {state.error ? (
        <p role="alert" className="text-sm font-semibold text-danger">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="sm" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
