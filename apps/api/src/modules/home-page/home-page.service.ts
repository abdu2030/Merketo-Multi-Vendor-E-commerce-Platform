import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { ProductsService, buildOnSaleWhere } from "../products/products.service";
import { HomeContent, listPhotoIds, listProductIds, readContent } from "./home-content";

const HOME_ID = "home";
const MOST_IN_A_ROW = 4;
const STALLS_SHOWN = 3;

/** What shoppers see. Nothing here reads a draft, except for the preview that an admin asks for. */
@Injectable()
export class HomePageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService
  ) {}

  async getPublished() {
    const content = await this.readPublished();

    return content ? this.fill(content) : null;
  }

  async getCollection(slug: string) {
    return this.fillCollection(await this.readPublished(), slug);
  }

  /** Every product in one collection, for the collection's own page. */
  async fillCollection(content: HomeContent | null, slug: string) {
    const collection = content?.collections.find((other) => other.slug === slug);

    if (!content || !collection) {
      throw new NotFoundException("Collection was not found.");
    }

    const [products, photos] = await Promise.all([this.products.getManyById(collection.productIds), this.findPhotos(content)]);

    return { slug, title: collection.title, text: collection.text, photo: toPhoto(collection, photos), products };
  }

  /** Swaps ids for what they stand for today. Whatever has been hidden or deleted since, or can't be bought because its stall is on a break, is left out. */
  async fill(content: HomeContent) {
    const [products, stalls, photos] = await Promise.all([
      this.products.getManyById(listProductIds(content)),
      content.storeIds.length ? this.products.getStalls(content.storeIds, STALLS_SHOWN, buildOnSaleWhere()) : [],
      this.findPhotos(content)
    ]);
    const byId = new Map(products.map((product) => [product.id, product]));

    return {
      scene: {
        title: content.scene.title,
        text: content.scene.text,
        photo: toPhoto(content.scene, photos),
        tags: content.scene.tags.flatMap(({ productId, x, y }) => {
          const product = byId.get(productId);

          return product && product.stockQuantity > 0 ? [{ product, x, y }] : [];
        })
      },
      stalls,
      collections: content.collections
        .map((collection) => {
          const available = collection.productIds.flatMap((id) => byId.get(id) ?? []);

          return {
            slug: collection.slug,
            title: collection.title,
            text: collection.text,
            photo: toPhoto(collection, photos),
            products: available.slice(0, MOST_IN_A_ROW),
            total: available.length
          };
        })
        .filter(({ total }) => total > 0)
    };
  }

  private async readPublished() {
    const page = await this.prisma.homePage.findUnique({ where: { id: HOME_ID }, select: { published: true } });

    return page ? readContent(page.published) : null;
  }

  private async findPhotos(content: HomeContent) {
    const photos = await this.prisma.sitePhoto.findMany({ where: { id: { in: listPhotoIds(content) } } });

    return new Map(photos.map((photo) => [photo.id, photo]));
  }
}

function toPhoto(
  { photoAlt, photoId }: { photoAlt: string; photoId: string | null },
  photos: Map<string, { url: string; width: number; height: number }>
) {
  const photo = photoId ? photos.get(photoId) : undefined;

  return photo ? { url: photo.url, width: photo.width, height: photo.height, alt: photoAlt } : null;
}
