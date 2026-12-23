"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CollectionFields, moveUp } from "@/components/admin/home/collection-fields";
import { SceneFields } from "@/components/admin/home/scene-fields";
import { useAuth } from "@/components/auth/auth-provider";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Loading, Notice, PageHead } from "@/components/ui/states";
import {
  ChosenProduct,
  HomeCollectionContent,
  HomeContent,
  HomeEditorData,
  MOST_COLLECTIONS,
  MOST_STALLS,
  discardHomeDraft,
  findHomeProblem,
  getHomeEditor,
  saveHomeDraft,
  uploadHomePhoto
} from "@/lib/admin-home";
import { formatDate, messageFrom } from "@/lib/format";

/** Collections have no address until they are saved, so each one gets a key for as long as the editor is open. */
type Form = Omit<HomeContent, "collections"> & { collections: (HomeCollectionContent & { key: string })[] };

const stallNames = ["First stall", "Second stall", "Third stall"];

export function HomeEditor() {
  const router = useRouter();
  const token = useAuth().accessToken ?? "";
  const [saved, setSaved] = useState<HomeEditorData | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [products, setProducts] = useState(new Map<string, ChosenProduct>());
  const [photos, setPhotos] = useState<HomeEditorData["photos"]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const hasUnsaved = Boolean(form && saved && JSON.stringify(toContent(form)) !== JSON.stringify(saved.content));

  /** Fills the form, unless it has changed since `sent` was saved. */
  const show = useCallback((data: HomeEditorData, sent?: Form) => {
    const fresh = { ...data.content, collections: data.content.collections.map((collection) => ({ ...collection, key: crypto.randomUUID() })) };

    setSaved(data);
    setPhotos(data.photos);
    setProducts((current) => new Map([...current, ...data.products.map((product) => [product.id, product] as const)]));
    setForm((current) => (sent && current !== sent ? current : fresh));
  }, []);

  const load = useCallback(async () => {
    setError("");

    try {
      show(await getHomeEditor(token));
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t load the home page. Please try again."));
    }
  }, [show, token]);

  useEffect(() => {
    void load();
  }, [load]);

  useLeaveWarning(hasUnsaved);

  /** Starts from the latest form, because an upload can finish after other changes. */
  function change(next: (current: Form) => Partial<Form>) {
    setDone("");
    setError("");
    setForm((current) => current && { ...current, ...next(current) });
  }

  /** Runs one request at a time, and says what went wrong. */
  async function run(work: () => Promise<void>, problem: string) {
    setIsBusy(true);
    setError("");
    setDone("");

    try {
      await work();
    } catch (caught) {
      setError(messageFrom(caught, problem));
    } finally {
      setIsBusy(false);
    }
  }

  function save(thenPreview: boolean) {
    if (!form || !saved) {
      return;
    }

    const content = toContent(form);
    const missing = findHomeProblem(content);

    if (missing) {
      setDone("");
      setError(missing);
      return;
    }

    void run(async () => {
      if (hasUnsaved) {
        show(await saveHomeDraft(token, saved.revision, content), form);
      }

      if (thenPreview) {
        router.push("/dashboard/admin/home/preview");
      } else {
        setDone("Saved. Shoppers won’t see it until you publish.");
      }
    }, "We couldn’t save the home page. Please try again.");
  }

  async function upload(file: File) {
    const data = await readFile(file);
    const photo = await uploadHomePhoto(token, data);
    setPhotos((current) => [photo, ...current]);

    return photo;
  }

  const addProduct = (product: ChosenProduct) => setProducts((current) => new Map(current).set(product.id, product));

  if (!form || !saved) {
    return (
      <>
        <PageHead title="Home page" />
        {error ? (
          <Notice className="mt-6">
            {error}{" "}
            <button className="link" onClick={() => void load()} type="button">
              Try again
            </button>
          </Notice>
        ) : (
          <Loading>Loading the home page...</Loading>
        )}
      </>
    );
  }

  const { collections, scene, storeIds } = form;

  return (
    <>
      <PageHead title="Home page">
        <p>
          Choose what shoppers see first. Nothing changes in the shop until you publish.{" "}
          {saved.publishedAt ? `You last published on ${formatDate(saved.publishedAt)}.` : "You haven’t published anything yet, so the shop shows its usual page."}
        </p>
      </PageHead>
      {saved.hasDraft ? (
        <Notice className="mt-6" tone="good">
          You have changes that shoppers can’t see yet.{" "}
          <button className="link" disabled={isBusy} onClick={() => setIsDiscarding(true)} type="button">
            Throw them away
          </button>
        </Notice>
      ) : null}

      <section className="mt-10">
        <h2 className="text-3xl">Main photo</h2>
        <SceneFields onAddProduct={addProduct} onChange={(next) => change((current) => ({ scene: { ...current.scene, ...next } }))} onUpload={upload} photos={photos} products={products} scene={scene} />
      </section>

      <section className="mt-14 border-t border-line pt-10">
        <h2 className="text-3xl">Stalls</h2>
        <p className="mt-2 max-w-2xl text-muted">
          These appear as “This week’s stalls”. If you choose fewer than three, the newest stalls fill the gaps. If you choose none, the
          shop shows stalls that added something new. Stalls with three or more products look best.
        </p>
        <div className="mt-5 grid gap-5 sm:grid-cols-3">
          {stallNames.slice(0, Math.min(MOST_STALLS, storeIds.length + 1)).map((label, index) => (
            <Field key={label} label={label}>
              <select
                className="field"
                onChange={({ target: { value } }) =>
                  change(() => ({ storeIds: value ? Object.assign([...storeIds], { [index]: value }) : storeIds.filter((_, position) => position !== index) }))
                }
                value={storeIds[index] ?? ""}
              >
                <option value="">No choice</option>
                {storeIds[index] && !saved.stalls.some(({ id }) => id === storeIds[index]) ? (
                  <option value={storeIds[index]}>A stall with nothing on sale</option>
                ) : null}
                {saved.stalls.map(({ id, name }) => (
                  <option disabled={storeIds.includes(id) && storeIds[index] !== id} key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          ))}
        </div>
      </section>

      <section className="mt-14 border-t border-line pt-10">
        <h2 className="text-3xl">Collections</h2>
        <p className="mt-2 max-w-2xl text-muted">
          Your own lists, such as gifts or things for the garden. Each one gets its own page. Until you add one, the shop shows “Good
          gifts under $50”.
        </p>
        <ul className="mt-6">
          {collections.map(({ key, ...collection }, index) => (
            <CollectionFields
              collection={collection}
              key={key}
              onAddProduct={addProduct}
              onChange={(next) =>
                change((current) => ({ collections: current.collections.map((other) => (other.key === key ? { ...other, ...next } : other)) }))
              }
              onMoveUp={index ? () => change(() => ({ collections: moveUp(collections, index) })) : undefined}
              onRemove={() => change(() => ({ collections: collections.filter((other) => other.key !== key) }))}
              onUpload={upload}
              photos={photos}
              products={products}
            />
          ))}
        </ul>
        {collections.length < MOST_COLLECTIONS ? (
          <button
            className="btn btn-outline btn-small"
            onClick={() =>
              change(() => ({ collections: [...collections, { key: crypto.randomUUID(), photoId: null, photoAlt: "", title: "", text: "", productIds: [] }] }))
            }
            type="button"
          >
            Add a collection
          </button>
        ) : (
          <p className="text-sm text-muted">Four is the most the home page can show.</p>
        )}
      </section>

      {/* Stays on screen, because the page is long. */}
      <div className="sticky bottom-0 z-10 -mx-4 -mb-16 mt-14 border-t border-line bg-paper px-4 py-3.5 sm:-mx-6 sm:px-6 lg:-mx-11 lg:px-11">
        {error ? (
          <Notice className="mb-3.5">{error}</Notice>
        ) : null}
        {done ? (
          <Notice className="mb-3.5" tone="good">
            {done}
          </Notice>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <button className="btn" disabled={isBusy} onClick={() => save(true)} type="button">
            {isBusy ? "One moment..." : "Preview"}
          </button>
          <button className="btn btn-outline" disabled={isBusy || !hasUnsaved} onClick={() => save(false)} type="button">
            Save for later
          </button>
          <p className="text-sm text-muted">{hasUnsaved ? "You have unsaved changes." : "Everything is saved."}</p>
        </div>
      </div>

      {isDiscarding ? (
        <Dialog onClose={() => setIsDiscarding(false)} title="Throw away your changes?">
          <p className="mt-3">
            The editor goes back to what shoppers see now{hasUnsaved ? ", and you lose what you haven’t saved too" : ""}. You can’t undo this.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-6">
            <button
              className="btn"
              onClick={() => {
                setIsDiscarding(false);
                void run(async () => {
                  show(await discardHomeDraft(token, saved.revision));
                  setDone("Your changes are gone. This is what shoppers see now.");
                }, "We couldn’t throw your changes away. Please try again.");
              }}
              type="button"
            >
              Throw them away
            </button>
            <button className="link" onClick={() => setIsDiscarding(false)} type="button">
              Keep them
            </button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

function toContent({ collections, ...form }: Form): HomeContent {
  return { ...form, collections: collections.map(({ key: _, ...collection }) => collection) };
}

/** Asks before someone closes the page, or follows a link, with changes that aren't saved. */
function useLeaveWarning(isActive: boolean) {
  useEffect(() => {
    if (!isActive) {
      return;
    }

    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]:not([href^='#'])") : null;

      if (link && !window.confirm("Leave without saving your changes?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener("beforeunload", onLeave);
    document.addEventListener("click", onClick, true);

    return () => {
      window.removeEventListener("beforeunload", onLeave);
      document.removeEventListener("click", onClick, true);
    };
  }, [isActive]);
}

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("We couldn’t read that photo. Try another one."));
    reader.readAsDataURL(file);
  });
}
