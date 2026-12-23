"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Empty, Loading, Notice, PageHead } from "@/components/ui/states";
import {
  AdminCategory,
  CategoryPayload,
  createAdminCategory,
  getAdminCategories,
  setAdminCategoryActive,
  updateAdminCategory
} from "@/lib/admin-categories";
import { messageFrom, plural } from "@/lib/format";

type CategoryFormState = {
  id?: string;
  name: string;
  slug: string;
  parentId: string;
  description: string;
  isActive: boolean;
};

const blankForm: CategoryFormState = { name: "", slug: "", parentId: "", description: "", isActive: true };

export function CategoryManager() {
  const { accessToken } = useAuth();
  const [categories, setCategories] = useState<AdminCategory[] | null>(null);
  const [form, setForm] = useState<CategoryFormState | null>(null);
  const [showsHidden, setShowsHidden] = useState(true);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const load = useCallback(async () => {
    if (!accessToken) {
      return;
    }

    setError("");

    try {
      setCategories(await getAdminCategories(accessToken, true));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load the categories. Please try again."));
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(values: CategoryFormState) {
    if (!accessToken) {
      return;
    }

    const payload: CategoryPayload = {
      name: values.name.trim(),
      slug: values.slug.trim() || undefined,
      parentId: values.parentId || null,
      description: values.description.trim() || null,
      isActive: values.isActive
    };

    await (values.id ? updateAdminCategory(accessToken, values.id, payload) : createAdminCategory(accessToken, payload));
    setForm(null);
    setDone(`${payload.name} is saved.`);
    await load();
  }

  async function toggleActive(category: AdminCategory) {
    if (!accessToken) {
      return;
    }

    setBusyId(category.id);
    setError("");
    setDone("");

    try {
      await setAdminCategoryActive(accessToken, category.id, !category.isActive);
      setDone(category.isActive ? `${category.name} is hidden from the shop.` : `${category.name} is showing in the shop.`);
      await load();
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t change that category. Please try again."));
    } finally {
      setBusyId(null);
    }
  }

  const shown = categories ? inOrder(categories).filter((category) => (showsHidden || category.isActive) && matches(category, search)) : [];

  return (
    <>
      <PageHead
        actions={
          <button
            className="btn btn-small"
            onClick={() => {
              setDone("");
              setForm(blankForm);
            }}
            type="button"
          >
            Add a category
          </button>
        }
        title="Categories"
      />
      {error ? (
        <Notice className="mt-6">
          {error}{" "}
          <button className="link" onClick={() => void load()} type="button">
            Try again
          </button>
        </Notice>
      ) : null}
      {done ? (
        <Notice className="mt-6" tone="good">
          {done}
        </Notice>
      ) : null}

      {categories ? (
        <>
          <div className="mt-6 flex flex-wrap items-end gap-x-7 gap-y-3">
            <Field className="w-full sm:w-72" label="Find a category">
              <input className="field h-11" onChange={(event) => setSearch(event.target.value)} type="search" value={search} />
            </Field>
            <label className="flex h-11 items-center gap-2.5">
              <input checked={showsHidden} className="tick" onChange={(event) => setShowsHidden(event.target.checked)} type="checkbox" />
              Show hidden ones
            </label>
          </div>
          {shown.length ? (
            <ul className="mt-6 border-b border-line">
              {shown.map((category) => (
                <li
                  className={`grid gap-x-6 gap-y-2 border-t border-line py-3.5 md:grid-cols-[minmax(0,1fr)_170px_90px_130px] md:items-center ${category.parentId ? "pl-6" : ""}`}
                  key={category.id}
                >
                  <div className="min-w-0">
                    <h2 className={`break-words font-sans text-base tracking-normal ${category.parentId ? "font-normal" : "font-semibold"}`}>{category.name}</h2>
                    <p className="truncate text-sm text-muted">
                      {category.parent ? `In ${category.parent.name}. ` : ""}
                      {category.description}
                    </p>
                  </div>
                  <p className="text-sm text-muted">
                    {plural(category._count.products, "product")}
                    {category._count.children ? `, ${plural(category._count.children, "group")}` : ""}
                  </p>
                  <p className="inline-flex items-center gap-2 font-semibold">
                    <span aria-hidden="true" className={`h-2 w-2 rounded-full ${category.isActive ? "bg-green" : "bg-edge"}`} />
                    {category.isActive ? "Showing" : "Hidden"}
                  </p>
                  <div className="flex gap-5 md:justify-end">
                    <button
                      aria-label={`Edit ${category.name}`}
                      className="link py-1.5 text-sm"
                      onClick={() => {
                        setDone("");
                        setForm({
                          id: category.id,
                          name: category.name,
                          slug: category.slug,
                          parentId: category.parentId ?? "",
                          description: category.description ?? "",
                          isActive: category.isActive
                        });
                      }}
                      type="button"
                    >
                      Edit
                    </button>
                    <button
                      aria-label={`${category.isActive ? "Hide" : "Show"} ${category.name}`}
                      className="link py-1.5 text-sm"
                      disabled={busyId === category.id}
                      onClick={() => void toggleActive(category)}
                      type="button"
                    >
                      {category.isActive ? "Hide" : "Show"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-6">
              <Empty title={categories.length ? "No categories like that" : "No categories yet"}>
                {categories.length ? "Try another word, or show the hidden ones." : "Stalls need one before they can add products."}
              </Empty>
            </div>
          )}
        </>
      ) : error ? null : (
        <Loading>Loading categories...</Loading>
      )}

      {form ? <CategoryDialog categories={categories ?? []} onClose={() => setForm(null)} onSave={save} start={form} /> : null}
    </>
  );
}

function CategoryDialog({
  categories,
  onClose,
  onSave,
  start
}: {
  categories: AdminCategory[];
  onClose: () => void;
  onSave: (values: CategoryFormState) => Promise<void>;
  start: CategoryFormState;
}) {
  const [form, setForm] = useState(start);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const field = (name: "name" | "slug" | "parentId" | "description") => ({
    className: "field",
    onChange: (event: { target: { value: string } }) => setForm((current) => ({ ...current, [name]: event.target.value })),
    value: form[name]
  });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (form.name.trim().length < 2) {
      setError("Use at least 2 characters for the name.");
      return;
    }

    setIsSaving(true);
    setError("");

    try {
      await onSave(form);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t save the category. Please try again."));
      setIsSaving(false);
    }
  }

  return (
    <Dialog onClose={onClose} title={start.id ? `Edit ${start.name}` : "Add a category"}>
      <form className="mt-5 grid gap-5" onSubmit={handleSubmit}>
        <Field label="Name">
          <input {...field("name")} />
        </Field>
        <Field hint="The last part of its web address. Leave it empty and we’ll make one." label="Address (optional)">
          <input {...field("slug")} />
        </Field>
        <Field label="Inside">
          <select {...field("parentId")}>
            <option value="">Nothing, it’s a main category</option>
            {categories
              .filter(({ id }) => id !== form.id)
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.parent ? `${category.parent.name}, ${category.name}` : category.name}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Description (optional)">
          <textarea {...field("description")} rows={3} />
        </Field>
        <label className="flex w-fit items-center gap-2.5">
          <input
            checked={form.isActive}
            className="tick"
            onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))}
            type="checkbox"
          />
          Show it in the shop
        </label>
        {error ? <Notice>{error}</Notice> : null}
        <div className="flex flex-wrap items-center gap-6">
          <button className="btn" disabled={isSaving} type="submit">
            {isSaving ? "Saving..." : "Save category"}
          </button>
          <button className="link" disabled={isSaving} onClick={onClose} type="button">
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Each main category, followed by what’s inside it. */
function inOrder(categories: AdminCategory[]) {
  const ids = new Set(categories.map(({ id }) => id));
  const under = (parentId: string | null): AdminCategory[] =>
    categories
      .filter((category) => (parentId === null ? !category.parentId || !ids.has(category.parentId) : category.parentId === parentId))
      .flatMap((category) => [category, ...under(category.id)]);

  return under(null);
}

function matches(category: AdminCategory, search: string) {
  const words = [category.name, category.slug, category.description, category.parent?.name].join(" ").toLowerCase();

  return words.includes(search.trim().toLowerCase());
}
