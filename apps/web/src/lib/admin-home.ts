import { apiRequest } from "./api";
import type { Collection, Home } from "./home-page";

export type HomeTag = { productId: string; x: number; y: number };

export type HomeScene = { photoId: string | null; photoAlt: string; title: string; text: string; tags: HomeTag[] };

export type HomeCollectionContent = {
  /** Its web address. A new collection gets one when it is saved. */
  slug?: string;
  photoId: string | null;
  photoAlt: string;
  title: string;
  text: string;
  productIds: string[];
};

export type HomeContent = { scene: HomeScene; storeIds: string[]; collections: HomeCollectionContent[] };

export type UploadedPhoto = { id: string; url: string; width: number; height: number };

export type ChosenProduct = { id: string; title: string; imageUrl: string | null; isOnSale: boolean };

export type HomeEditorData = {
  content: HomeContent;
  /** Sent back with every change, so that two people can't overwrite each other. */
  revision: number;
  hasDraft: boolean;
  publishedAt: string | null;
  photos: UploadedPhoto[];
  products: ChosenProduct[];
  stalls: { id: string; name: string; slug: string }[];
};

export const MOST_TAGS = 4;
export const MOST_STALLS = 3;
export const MOST_COLLECTIONS = 4;
export const MOST_IN_COLLECTION = 24;
export const MOST_PHOTO_BYTES = 5 * 1024 * 1024;

export function getHomeEditor(token: string) {
  return apiRequest<HomeEditorData>("/admin/home", { token });
}

export function saveHomeDraft(token: string, revision: number, content: HomeContent) {
  return apiRequest<HomeEditorData>("/admin/home/draft", { method: "PUT", token, body: JSON.stringify({ revision, content }) });
}

export function discardHomeDraft(token: string, revision: number) {
  return apiRequest<HomeEditorData>("/admin/home/draft/discard", { method: "POST", token, body: JSON.stringify({ revision }) });
}

export function publishHome(token: string, revision: number) {
  return apiRequest<HomeEditorData>("/admin/home/publish", { method: "POST", token, body: JSON.stringify({ revision }) });
}

export function getHomePreview(token: string) {
  return apiRequest<{ home: Home; revision: number; hasDraft: boolean }>("/admin/home/preview", { token });
}

export function getCollectionPreview(token: string, slug: string) {
  return apiRequest<Collection>(`/admin/home/preview/collections/${encodeURIComponent(slug)}`, { token });
}

export function uploadHomePhoto(token: string, file: string) {
  return apiRequest<UploadedPhoto>("/admin/home/photos", { method: "POST", token, body: JSON.stringify({ file }) });
}

/** Says what still has to be filled in before this can be saved. */
export function findHomeProblem({ collections, scene }: HomeContent) {
  if (scene.photoId && scene.photoAlt.trim().length < 3) {
    return "Say what the main photo shows, for people who can’t see it.";
  }

  for (const { photoAlt, photoId, productIds, title } of collections) {
    const name = title.trim();

    if (name.length < 2) {
      return "Give every collection a title.";
    }

    if (!productIds.length) {
      return `Add at least one product to “${name}”.`;
    }

    if (photoId && photoAlt.trim().length < 3) {
      return `Say what the photo of “${name}” shows, for people who can’t see it.`;
    }
  }

  return "";
}
