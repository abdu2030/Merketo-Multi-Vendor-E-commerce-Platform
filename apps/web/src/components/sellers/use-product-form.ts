import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useLeaveWarning } from "@/components/ui/use-leave-warning";
import { ApiError } from "@/lib/api";
import { messageFrom, problemsFrom } from "@/lib/format";
import { shrinkPhoto } from "@/lib/photo-file";
import { describeNewStock, findProblems, isDraft, listChanges, mergeSaved, MOST_PHOTOS, ProductForm, toForm } from "@/lib/product-form";
import { getSellerProduct, ProductStatus, SellerProductChanges, SellerProductDetail, updateSellerProduct, uploadSellerProductImage, whileSaving } from "@/lib/seller-products";

const PAUSE_MS = 1200;

type State = {
  form: ProductForm;
  /** The form when it was last saved. */
  kept: ProductForm;
  /** The form that the server said no to. It isn't sent again until the seller has seen why. */
  refused?: ProductForm;
  saved: SellerProductDetail;
};

/**
 * A product as it is being typed. A draft saves itself after every pause, and also when the seller leaves the page.
 * Something that is on sale, or waits for an administrator, is only saved when the seller asks for it.
 */
export function useProductForm(product: SellerProductDetail) {
  const { accessToken } = useAuth();
  const [state, setState] = useState<State>(() => {
    const form = toForm(product);
    return { form, kept: form, saved: product };
  });
  const [first] = useState(state.form);
  const [problem, setProblem] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  // A save can outlive the page, and typing goes on while it runs. So the newest state can't only live in the page.
  const newest = useRef(state);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const isPaused = useRef(false);

  const put = useCallback((change: Partial<State>) => {
    newest.current = { ...newest.current, ...change };
    setState(newest.current);
  }, []);

  const edit = useCallback(
    (change: Partial<ProductForm> | ((form: ProductForm) => Partial<ProductForm>)) => {
      const { form } = newest.current;
      put({ form: { ...form, ...(typeof change === "function" ? change(form) : change) } });
    },
    [put]
  );

  /** Saves what has changed, after any save that is still running. Null when something went wrong. */
  const save = useCallback(
    ({ isAutomatic = false, status }: { isAutomatic?: boolean; status?: ProductStatus } = {}) => {
      const token = accessToken ?? "";

      /** The server's answer can hold news from another device, or a sale. */
      const accept = (answer: SellerProductDetail, sent: ProductForm) => {
        const { form, saved } = newest.current;
        const merged = mergeSaved(form, sent, saved, answer);
        put({ form: merged, saved: answer });
        return form === sent ? merged : sent;
      };

      const send = async (changes: SellerProductChanges) => {
        const { form, saved } = newest.current;
        const answer = await updateSellerProduct(saved.id, { ...changes, statusSeen: saved.status }, token);
        // Only the product's own page tells why it was turned down.
        return accept({ ...answer, turnedDownBecause: saved.turnedDownBecause }, form);
      };

      const sendPhotos = async () => {
        for (const { file, key } of newest.current.form.photos.filter(({ id, problem: why }) => !id && !why)) {
          const { form, saved } = newest.current;
          const editPhoto = (update: { id?: string; problem?: string }) => edit(({ photos }) => ({ photos: photos.map((photo) => (photo.key === key ? { ...photo, ...update } : photo)) }));

          if (!file || !form.photos.some((photo) => photo.key === key)) {
            continue;
          }

          if (saved.images.length >= MOST_PHOTOS) {
            // Make room first. One has to stay while it is on sale.
            const removed = saved.images.filter(({ id }) => !form.photos.some((photo) => photo.id === id));
            await send({ removedPhotoIds: removed.slice(0, MOST_PHOTOS - 1).map(({ id }) => id) });
          }

          try {
            const { image, status: now } = await uploadSellerProductImage(saved.id, { file: await shrinkPhoto(file), statusSeen: newest.current.saved.status }, token);
            put({ saved: { ...newest.current.saved, images: [...newest.current.saved.images, image], status: now } });
            editPhoto({ id: image.id });
          } catch (caught) {
            if (caught instanceof ApiError && caught.status === 409) {
              throw caught;
            }

            editPhoto({ problem: messageFrom(caught, "We couldn’t add this photo.") });
          }
        }
      };

      const run = async () => {
        if (isAutomatic && (isPaused.current || !isDraft(newest.current.saved.status))) {
          return newest.current.saved;
        }

        setIsSaving(true);
        setProblem("");

        try {
          await sendPhotos();
          const { form, saved } = newest.current;
          const isMissingPhoto = form.photos.some(({ problem: why }) => why);
          const changes: SellerProductChanges = listChanges(form, saved);

          if (status && !(isMissingPhoto && status === "PENDING_REVIEW")) {
            changes.status = status;
          }

          put({ kept: Object.keys(changes).length ? await send(changes) : form });

          if (isMissingPhoto) {
            setProblem("Some photos couldn’t be added. Try them again, or remove them.");
            return null;
          }

          return newest.current.saved;
        } catch (caught) {
          const { form, saved } = newest.current;
          // It may have been refused because of how the product is now, so show that.
          const now = caught instanceof ApiError && caught.status < 500 ? await getSellerProduct(saved.id, token).catch(() => null) : null;

          if (now) {
            accept(now, form);
          }

          if (caught instanceof ApiError && caught.status < 500) {
            put({ refused: newest.current.form });
          }

          setProblem(problemsFrom(caught, "We couldn’t save this. Please try again.") + (now ? describeNewStock(saved, now) : ""));

          return null;
        } finally {
          setIsSaving(false);
        }
      };

      const saving = queue.current.then(run);
      queue.current = saving;

      return whileSaving(saving);
    },
    [accessToken, edit, put]
  );

  const { form, kept, refused, saved } = state;
  const isChanged = form !== kept;
  const savesItself = isDraft(saved.status);
  const hasUnsavable = form !== first && (Object.values(findProblems(form)).some(Boolean) || form.photos.some(({ problem: why }) => why));
  // Photos take a while, and one that can't be added has to be shown to someone.
  const isSafeToLeave = savesItself && !hasUnsavable && !problem && form.photos.every(({ id }) => id);

  useEffect(() => {
    if (savesItself && isChanged && form !== refused) {
      const timer = setTimeout(() => void save({ isAutomatic: true }), PAUSE_MS);
      return () => clearTimeout(timer);
    }
  }, [form, isChanged, refused, save, savesItself]);

  useEffect(() => {
    const saveNow = () => {
      const { form: now, kept: last, refused: no } = newest.current;
      return now === last || now === no ? undefined : void save({ isAutomatic: true });
    };
    const onHide = () => (document.visibilityState === "hidden" ? saveNow() : undefined);
    document.addEventListener("visibilitychange", onHide);

    return () => {
      document.removeEventListener("visibilitychange", onHide);
      saveNow();
    };
  }, [save]);

  useLeaveWarning(isChanged || isSaving || hasUnsavable, { isLinkSafe: isSafeToLeave });

  return {
    edit,
    form,
    /** Something in the form can't be saved the way it is. */
    hasUnsavable,
    isChanged,
    isSaving,
    /** Waits for the last save, and lets nothing save itself until `resume`. */
    pause: () => {
      isPaused.current = true;
      return queue.current;
    },
    problem,
    resume: () => {
      isPaused.current = false;
      void save({ isAutomatic: true });
    },
    save,
    saved,
    setProblem
  };
}
