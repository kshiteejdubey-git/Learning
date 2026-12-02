import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import prisma from "../db.server";

const UPLOAD_DIR = path.resolve(process.cwd(), "public", "uploads", "reviews");
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB
const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50MB

export const DEFAULT_PRODUCT_ID = "demo-versace-eros";
export const DEFAULT_PRODUCT_TITLE = "Versace Eros Cologne Eau De Toilette For Men";

/**
 * Computes rating distribution, average rating, and recommendation stats for a product.
 */
export async function getProductReviewStats(shop, productId) {
  const reviews = await prisma.review.findMany({
    where: {
      shop,
      productId,
      status: "published",
    },
    select: {
      rating: true,
      recommends: true,
    },
  });

  const breakdown = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let ratingSum = 0;
  let recommendCount = 0;

  for (const r of reviews) {
    const star = Math.min(5, Math.max(1, r.rating));
    breakdown[star] += 1;
    ratingSum += star;
    if (r.recommends) recommendCount += 1;
  }

  const totalCount = reviews.length;
  const averageRating =
    totalCount > 0 ? Math.round((ratingSum / totalCount) * 10) / 10 : 0;
  const recommendPercentage =
    totalCount > 0 ? Math.round((recommendCount / totalCount) * 100) : 0;

  return {
    totalCount,
    averageRating,
    recommendCount,
    recommendPercentage,
    breakdown,
  };
}

/**
 * Lists published reviews for a product with filtering, sorting, pagination, and media gallery.
 */
export async function listProductReviews({
  shop,
  productId,
  rating = null,
  sort = "recent",
  offset = 0,
  limit = 5,
}) {
  const stats = await getProductReviewStats(shop, productId);

  const where = {
    shop,
    productId,
    status: "published",
    ...(rating ? { rating: Number(rating) } : {}),
  };

  let orderBy = [{ createdAt: "desc" }];
  if (sort === "highest") {
    orderBy = [{ rating: "desc" }, { createdAt: "desc" }];
  } else if (sort === "lowest") {
    orderBy = [{ rating: "asc" }, { createdAt: "desc" }];
  } else if (sort === "media") {
    orderBy = [{ media: { _count: "desc" } }, { createdAt: "desc" }];
  }

  const [reviews, totalFiltered, allMediaRows] = await Promise.all([
    prisma.review.findMany({
      where,
      include: {
        media: {
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy,
      skip: Number(offset) || 0,
      take: Number(limit) || 12,
    }),
    prisma.review.count({ where }),
    prisma.reviewMedia.findMany({
      where: {
        review: {
          shop,
          productId,
          status: "published",
        },
      },
      include: {
        review: {
          select: {
            id: true,
            authorName: true,
            rating: true,
            title: true,
            body: true,
            recommends: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return {
    stats,
    reviews,
    totalFiltered,
    mediaGallery: allMediaRows,
  };
}

/**
 * Persists uploaded File objects (images or videos) to public/uploads/reviews
 * and returns metadata objects ready for Prisma nested create.
 */
export async function saveUploadedMediaFiles(files) {
  if (!files || files.length === 0) return [];

  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  const validFiles = files.filter(
    (file) => file && typeof file.arrayBuffer === "function" && file.size > 0,
  );

  return Promise.all(
    validFiles.map(async (file) => {
      const mimeType = file.type || "";
      const isImage = mimeType.startsWith("image/");
      const isVideo = mimeType.startsWith("video/");

      if (!isImage && !isVideo) {
        throw new Error(`Unsupported file type: ${mimeType || file.name}`);
      }

      const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      if (file.size > maxBytes) {
        throw new Error(
          `File "${file.name}" exceeds the ${isVideo ? "50MB" : "10MB"} limit.`,
        );
      }

      const ext =
        path.extname(file.name || "").toLowerCase() ||
        (isVideo ? ".mp4" : ".jpg");
      const safeName = `${crypto.randomUUID()}${ext.replace(/[^a-z0-9.]/g, "")}`;
      const destPath = path.join(UPLOAD_DIR, safeName);

      const buffer = Buffer.from(await file.arrayBuffer());
      await fs.writeFile(destPath, buffer);

      return {
        type: isVideo ? "video" : "image",
        url: `/uploads/reviews/${safeName}`,
        mimeType,
        fileName: file.name || safeName,
      };
    }),
  );
}

/**
 * Creates a new review with optional media attachments.
 */
export async function createReview({
  shop,
  productId,
  productTitle,
  productHandle,
  authorName,
  authorEmail,
  rating,
  title,
  body,
  recommends = true,
  verified = false,
  status = "published",
  mediaItems = [],
}) {
  const parsedRating = Math.min(5, Math.max(1, Number(rating) || 5));

  return prisma.review.create({
    data: {
      shop,
      productId: String(productId),
      productTitle: productTitle || null,
      productHandle: productHandle || null,
      authorName: String(authorName).trim(),
      authorEmail: authorEmail ? String(authorEmail).trim() : null,
      rating: parsedRating,
      title: title ? String(title).trim() : null,
      body: String(body).trim(),
      recommends: Boolean(recommends),
      verified: Boolean(verified),
      status,
      media:
        mediaItems.length > 0
          ? {
              create: mediaItems.map((item) => ({
                type: item.type,
                url: item.url,
                mimeType: item.mimeType || null,
                fileName: item.fileName || null,
              })),
            }
          : undefined,
    },
    include: {
      media: true,
    },
  });
}

/**
 * Seeds sample reviews (matching the 4.5 / 19-review distribution + photo/video media)
 * if the shop + productId currently has zero reviews.
 */
export async function seedSampleReviews(
  shop,
  productId = DEFAULT_PRODUCT_ID,
  productTitle = DEFAULT_PRODUCT_TITLE,
) {
  const existingCount = await prisma.review.count({
    where: { shop, productId },
  });

  if (existingCount > 0) {
    return { seeded: false, count: existingCount };
  }

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  const sampleData = [
    {
      authorName: "Emmanuel",
      rating: 5,
      body: "it was affordable and worth the price",
      recommends: true,
      verified: true,
      daysAgo: 30,
      media: [
        {
          type: "image",
          url: "/sample-media/bottle-1.svg",
          mimeType: "image/svg+xml",
          fileName: "bottle-front.svg",
        },
        {
          type: "video",
          url: "/sample-media/unboxing-demo.svg",
          mimeType: "image/svg+xml",
          fileName: "unboxing-preview.svg",
        },
      ],
    },
    {
      authorName: "Jaynine",
      rating: 5,
      body: "bought it for my son and it smells amazing the smell lingers and it's not overpowering.",
      recommends: true,
      verified: true,
      daysAgo: 90,
      media: [
        {
          type: "image",
          url: "/sample-media/bottle-2.svg",
          mimeType: "image/svg+xml",
          fileName: "gift-box.svg",
        },
      ],
    },
    {
      authorName: "Valued Customer",
      rating: 5,
      body: "this is my son's go to!",
      recommends: true,
      verified: false,
      daysAgo: 120,
      media: [
        {
          type: "image",
          url: "/sample-media/bottle-3.svg",
          mimeType: "image/svg+xml",
          fileName: "vanity-shelf.svg",
        },
      ],
    },
    {
      authorName: "Valued Customer",
      rating: 5,
      body: "been using this cologne for several years. my wife loves it. ❤️💙",
      recommends: true,
      verified: true,
      daysAgo: 180,
      media: [
        {
          type: "image",
          url: "/sample-media/bottle-4.svg",
          mimeType: "image/svg+xml",
          fileName: "collection.svg",
        },
      ],
    },
    {
      authorName: "David Johnson II",
      rating: 5,
      body: "awesome smell, a definite favorite",
      recommends: true,
      verified: true,
      daysAgo: 185,
      media: [],
    },
    {
      authorName: "Curry",
      rating: 5,
      body: "smells wonderful",
      recommends: true,
      verified: false,
      daysAgo: 190,
      media: [
        {
          type: "video",
          url: "/sample-media/spray-test.svg",
          mimeType: "image/svg+xml",
          fileName: "spray-test.svg",
        },
      ],
    },
    {
      authorName: "Dejay Crutcher",
      rating: 3,
      body: "i bought this for a friend so they love it amazing smell and fresh act but it is so overpriced. then what it should've been",
      recommends: false,
      verified: true,
      daysAgo: 240,
      media: [],
    },
    {
      authorName: "Kenneth B.",
      rating: 5,
      body: "makes a great gift! | perfect for this time of year! a great stocking stuffer at christmas time!",
      recommends: true,
      verified: true,
      daysAgo: 330,
      media: [
        {
          type: "image",
          url: "/sample-media/bottle-2.svg",
          mimeType: "image/svg+xml",
          fileName: "holiday-gift.svg",
        },
      ],
    },
    {
      authorName: "MD 08",
      rating: 5,
      body: "great selection | smells great, i bought it for my husband and son. the scent is not too strong, it's just right!",
      recommends: true,
      verified: true,
      daysAgo: 365 * 4,
      media: [],
    },
    {
      authorName: "Amanda B",
      rating: 3,
      body: "it is a good smell, but it doesn't last long which i hate.",
      recommends: false,
      verified: true,
      daysAgo: 365 * 6,
      media: [],
    },
    {
      authorName: "Valued Customer",
      rating: 5,
      body: "good good",
      recommends: true,
      verified: false,
      daysAgo: 365 * 6 + 10,
      media: [],
    },
    {
      authorName: "Alex Gonzalez",
      rating: 5,
      body: "great smell",
      recommends: true,
      verified: true,
      daysAgo: 365 * 7,
      media: [],
    },
    {
      authorName: "Marcus T.",
      rating: 5,
      body: "Fast shipping and authentic packaging. Long lasting fresh woody notes.",
      recommends: true,
      verified: true,
      daysAgo: 365 * 7 + 15,
      media: [],
    },
    {
      authorName: "Sofia R.",
      rating: 5,
      body: "Bought as an anniversary gift and he wears it every single day.",
      recommends: true,
      verified: true,
      daysAgo: 365 * 7 + 30,
      media: [],
    },
    {
      authorName: "Liam K.",
      rating: 5,
      body: "Classic scent, always gets compliments when I walk into a room.",
      recommends: true,
      verified: false,
      daysAgo: 365 * 7 + 45,
      media: [],
    },
    {
      authorName: "Noah P.",
      rating: 3,
      body: "Nice bottle and scent, wish the projection lasted a couple hours longer.",
      recommends: false,
      verified: true,
      daysAgo: 365 * 7 + 60,
      media: [],
    },
    {
      authorName: "Chris W.",
      rating: 5,
      body: "100% genuine and great value compared to department stores.",
      recommends: true,
      verified: true,
      daysAgo: 365 * 7 + 75,
      media: [],
    },
    {
      authorName: "Tyler M.",
      rating: 5,
      body: "My signature fragrance. Will definitely reorder.",
      recommends: true,
      verified: true,
      daysAgo: 365 * 7 + 90,
      media: [],
    },
    {
      authorName: "Jordan H.",
      rating: 1,
      body: "Box arrived slightly dented during transit, though the bottle itself was intact.",
      recommends: false,
      verified: true,
      daysAgo: 365 * 7 + 105,
      media: [],
    },
  ];

  for (const item of sampleData) {
    const createdAt = new Date(now - item.daysAgo * day);
    await prisma.review.create({
      data: {
        shop,
        productId,
        productTitle,
        productHandle: "versace-eros-cologne-eau-de-toilette-for-men",
        authorName: item.authorName,
        rating: item.rating,
        body: item.body,
        recommends: item.recommends,
        verified: item.verified,
        status: "published",
        createdAt,
        media:
          item.media.length > 0
            ? {
                create: item.media,
              }
            : undefined,
      },
    });
  }

  return { seeded: true, count: sampleData.length };
}

