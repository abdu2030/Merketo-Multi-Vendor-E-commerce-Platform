import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { HomePage, Prisma } from "@prisma/client";
import { AuditLogsService } from "../audit-logs/audit-logs.service";
import { CloudinaryService } from "../cloudinary/cloudinary.service";
import { PrismaService } from "../prisma/prisma.service";
import { ProductsService } from "../products/products.service";
import { HomeContentDto } from "./dto/home-content.dto";
import { listPhotoIds, listProductIds, readContent, toHomeContent, usualHome } from "./home-content";
import { HomePageService } from "./home-page.service";

const HOME_ID = "home";
const MOST_PHOTOS = 30;
const photoSelect = { id: true, url: true, width: true, height: true } as const;

@Injectable()
export class AdminHomePageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly homePage: HomePageService,
    private readonly products: ProductsService,
    private readonly cloudinary: CloudinaryService,
    private readonly auditLogs: AuditLogsService
  ) {}

  /** Everything the editor needs, including the photos and products that are chosen already. */
  async getEditor() {
    const page = await this.readPage();
    const content = readContent(page.draft) ?? readContent(page.published) ?? usualHome;
    const [photos, products, stalls] = await Promise.all([
      this.prisma.sitePhoto.findMany({ orderBy: { createdAt: "desc" }, take: MOST_PHOTOS, select: photoSelect }),
      this.prisma.product.findMany({
        where: { id: { in: listProductIds(content) } },
        select: { id: true, title: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } }
      }),
      this.products.listStalls()
    ]);
    const onSale = new Set((await this.products.getManyById(products.map(({ id }) => id))).map(({ id }) => id));
    // An older photo may still be in use.
    const missing = listPhotoIds(content).filter((id) => !photos.some((photo) => photo.id === id));

    return {
      content,
      revision: page.revision,
      hasDraft: page.draft !== null,
      publishedAt: page.publishedAt,
      photos: missing.length ? [...photos, ...(await this.prisma.sitePhoto.findMany({ where: { id: { in: missing } }, select: photoSelect }))] : photos,
      products: products.map(({ id, images, title }) => ({ id, title, imageUrl: images[0]?.url ?? null, isOnSale: onSale.has(id) })),
      stalls
    };
  }

  async getPreview() {
    const page = await this.readPage();

    return {
      home: await this.homePage.fill(readContent(page.draft) ?? readContent(page.published) ?? usualHome),
      revision: page.revision,
      hasDraft: page.draft !== null
    };
  }

  async getCollectionPreview(slug: string) {
    const page = await this.readPage();

    return this.homePage.fillCollection(readContent(page.draft) ?? readContent(page.published), slug);
  }

  async saveDraft(dto: HomeContentDto, revision: number) {
    const draft = toHomeContent(dto);
    const photoIds = listPhotoIds(draft);

    if ((await this.prisma.sitePhoto.count({ where: { id: { in: photoIds } } })) !== photoIds.length) {
      throw new BadRequestException("One of the photos is gone. Please choose another one.");
    }

    await this.change(revision, { draft });

    return this.getEditor();
  }

  async publish(revision: number, adminUserId: string) {
    const page = await this.readPage();
    const draft = readContent(page.draft);

    if (!draft) {
      throw new ConflictException("There are no changes to publish.");
    }

    await this.prisma.$transaction(async (tx) => {
      // The revision is checked again here, so this can only publish the draft that was just read.
      await this.change(revision, { published: draft, draft: Prisma.DbNull, publishedAt: new Date() }, tx);
      await this.auditLogs.create({
        actorUserId: adminUserId,
        action: "HOME_PAGE_PUBLISHED",
        entity: "HomePage",
        entityId: HOME_ID,
        metadata: { before: page.published, after: draft }
      }, tx);
    });

    return this.getEditor();
  }

  /** Goes back to what shoppers see now. */
  async discardDraft(revision: number) {
    await this.change(revision, { draft: Prisma.DbNull });

    return this.getEditor();
  }

  async addPhoto(file: string, adminUserId: string) {
    const { height, publicId, url, width } = await this.cloudinary.uploadImage(file, "home");

    if (!width || !height) {
      throw new BadRequestException("We couldn't read the size of that photo. Please try another one.");
    }

    const photo = await this.prisma.sitePhoto.create({ data: { url, publicId, width, height }, select: photoSelect });

    await this.auditLogs.create({ actorUserId: adminUserId, action: "SITE_PHOTO_UPLOADED", entity: "SitePhoto", entityId: photo.id, metadata: { publicId, url } });

    return photo;
  }

  private readPage(): Promise<HomePage> {
    return this.prisma.homePage.findUniqueOrThrow({ where: { id: HOME_ID } });
  }

  private async change(revision: number, data: Prisma.HomePageUpdateManyMutationInput, client: Prisma.TransactionClient = this.prisma) {
    const { count } = await client.homePage.updateMany({ where: { id: HOME_ID, revision }, data: { ...data, revision: { increment: 1 } } });

    if (!count) {
      throw new ConflictException("Someone else changed the home page while you were working. Load it again to see their changes.");
    }
  }
}
