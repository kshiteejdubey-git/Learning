import fs from "node:fs/promises";
import path from "node:path";
import { authenticate } from "../shopify.server";
import {
  DEFAULT_PRODUCT_ID,
  createReview,
  listProductReviews,
  saveUploadedMediaFiles,
  seedSampleReviews,
} from "../lib/reviews.server";

const MIME_MAP = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
};

async function servePublicMedia(mediaPath, request) {
  const normalized = path.posix.normalize(mediaPath).replace(/^\/+/, "");
  if (
    !normalized.startsWith("uploads/reviews/") &&
    !normalized.startsWith("sample-media/")
  ) {
    return new Response("Forbidden", { status: 403 });
  }
  const absPath = path.resolve(process.cwd(), "public", normalized);
  try {
    const stat = await fs.stat(absPath);
    const totalSize = stat.size;
    const ext = path.extname(absPath).toLowerCase();
    const contentType = MIME_MAP[ext] || "application/octet-stream";
    const rangeHeader = request.headers.get("range");

    if (rangeHeader) {
      const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
      if (match) {
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2]
          ? Math.min(Number(match[2]), totalSize - 1)
          : Math.min(start + 1024 * 1024 - 1, totalSize - 1);
        const chunkSize = end - start + 1;
        const fh = await fs.open(absPath, "r");
        const buf = Buffer.alloc(chunkSize);
        await fh.read(buf, 0, chunkSize, start);
        await fh.close();

        return new Response(buf, {
          status: 206,
          headers: {
            "Content-Range": `bytes ${start}-${end}/${totalSize}`,
            "Accept-Ranges": "bytes",
            "Content-Length": String(chunkSize),
            "Content-Type": contentType,
            "Cache-Control": "public, max-age=86400",
            "Access-Control-Allow-Origin": "*",
          },
        });
      }
    }

    const data = await fs.readFile(absPath);
    return new Response(data, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(totalSize),
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=86400",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS,
    },
  });
}

async function resolveShopFromRequest(request, fallbackShop) {
  const url = new URL(request.url);
  if (url.searchParams.has("signature")) {
    try {
      const { session } = await authenticate.public.appProxy(request);
      if (session?.shop) return session.shop;
    } catch {
      // Fall back to query param when not routed via signed App Proxy
    }
  }
  return (
    url.searchParams.get("shop") ||
    fallbackShop ||
    "demo-store.myshopify.com"
  );
}

export const loader = async ({ request }) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const mediaParam = url.searchParams.get("media");
  if (mediaParam) {
    return servePublicMedia(mediaParam, request);
  }

  const shop = await resolveShopFromRequest(request);
  const productId = url.searchParams.get("productId") || DEFAULT_PRODUCT_ID;
  const rating = url.searchParams.get("rating");
  const sort = url.searchParams.get("sort") || "recent";
  const offset = Number(url.searchParams.get("offset") || 0);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 5)));

  if (productId === DEFAULT_PRODUCT_ID) {
    await seedSampleReviews(shop, DEFAULT_PRODUCT_ID);
  }

  const data = await listProductReviews({
    shop,
    productId,
    rating: rating ? Number(rating) : null,
    sort,
    offset,
    limit,
  });

  return jsonResponse({ shop, productId, ...data });
};

export const action = async ({ request }) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const contentType = request.headers.get("content-type") || "";
    let payload = {};
    let uploadedFiles = [];

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      payload = {
        shop: formData.get("shop"),
        productId: formData.get("productId"),
        productTitle: formData.get("productTitle"),
        productHandle: formData.get("productHandle"),
        authorName: formData.get("authorName"),
        authorEmail: formData.get("authorEmail"),
        rating: formData.get("rating"),
        title: formData.get("title"),
        body: formData.get("body"),
        recommends: formData.get("recommends") !== "false",
      };
      uploadedFiles = formData.getAll("media").filter((item) => item && typeof item !== "string");
    } else {
      payload = await request.json();
    }

    const shop = await resolveShopFromRequest(request, payload.shop);
    const productId = payload.productId || DEFAULT_PRODUCT_ID;

    if (!payload.authorName || !String(payload.authorName).trim()) {
      return jsonResponse({ error: "Name is required." }, 400);
    }
    if (!payload.body || !String(payload.body).trim()) {
      return jsonResponse({ error: "Review text is required." }, 400);
    }

    const mediaItems = await saveUploadedMediaFiles(uploadedFiles);

    const review = await createReview({
      shop,
      productId,
      productTitle: payload.productTitle,
      productHandle: payload.productHandle,
      authorName: payload.authorName,
      authorEmail: payload.authorEmail,
      rating: Number(payload.rating) || 5,
      title: payload.title,
      body: payload.body,
      recommends: payload.recommends !== false,
      mediaItems,
    });

    const updated = await listProductReviews({
      shop,
      productId,
      offset: 0,
      limit: 5,
    });

    return jsonResponse({ review, ...updated }, 201);
  } catch (error) {
    return jsonResponse(
      { error: error instanceof Error ? error.message : "Failed to submit review" },
      400,
    );
  }
};

