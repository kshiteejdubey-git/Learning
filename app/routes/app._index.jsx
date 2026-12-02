import { useState } from "react";
import { useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  DEFAULT_PRODUCT_ID,
  DEFAULT_PRODUCT_TITLE,
  seedSampleReviews,
} from "../lib/reviews.server";

export const loader = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get("status") || "all";
  const ratingFilter = url.searchParams.get("rating") || "all";

  const where = {
    shop,
    ...(statusFilter !== "all" ? { status: statusFilter } : {}),
    ...(ratingFilter !== "all" ? { rating: Number(ratingFilter) } : {}),
  };

  let storeProducts = [];
  try {
    const prodRes = await admin.graphql(
      `#graphql
        query getStoreProducts {
          products(first: 25) {
            edges {
              node {
                id
                title
              }
            }
          }
        }`,
    );
    const prodJson = await prodRes.json();
    storeProducts = (prodJson?.data?.products?.edges || []).map(({ node }) => ({
      id: node.id.split("/").pop(),
      title: node.title,
    }));
  } catch {
    storeProducts = [];
  }

  const [reviews, allReviews, mediaCount] = await Promise.all([
    prisma.review.findMany({
      where,
      include: { media: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.review.findMany({
      where: { shop },
      select: { rating: true, recommends: true, status: true },
    }),
    prisma.reviewMedia.count({
      where: { review: { shop } },
    }),
  ]);

  const totalReviews = allReviews.length;
  const publishedReviews = allReviews.filter((r) => r.status === "published");
  const avgRating =
    publishedReviews.length > 0
      ? (
          publishedReviews.reduce((sum, r) => sum + r.rating, 0) /
          publishedReviews.length
        ).toFixed(1)
      : "0.0";
  const recommendPct =
    publishedReviews.length > 0
      ? Math.round(
          (publishedReviews.filter((r) => r.recommends).length /
            publishedReviews.length) *
            100,
        )
      : 0;

  return {
    shop,
    reviews,
    storeProducts,
    defaultProductId: DEFAULT_PRODUCT_ID,
    defaultProductTitle: DEFAULT_PRODUCT_TITLE,
    stats: {
      totalReviews,
      publishedCount: publishedReviews.length,
      avgRating,
      recommendPct,
      mediaCount,
    },
    filters: { statusFilter, ratingFilter },
  };
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = formData.get("intent");

  if (intent === "seed") {
    const targetProductId =
      String(formData.get("productId") || "").trim() || DEFAULT_PRODUCT_ID;
    const targetProductTitle =
      String(formData.get("productTitle") || "").trim() || DEFAULT_PRODUCT_TITLE;
    const result = await seedSampleReviews(
      shop,
      targetProductId,
      targetProductTitle,
    );
    return { ok: true, intent, ...result };
  }

  if (intent === "seed-all") {
    const rawProducts = String(formData.get("products") || "[]");
    const products = JSON.parse(rawProducts);
    for (const p of products) {
      if (p?.id) {
        await seedSampleReviews(shop, String(p.id), p.title || DEFAULT_PRODUCT_TITLE);
      }
    }
    await seedSampleReviews(shop, DEFAULT_PRODUCT_ID, DEFAULT_PRODUCT_TITLE);
    return { ok: true, intent };
  }

  const reviewId = String(formData.get("reviewId") || "");
  if (!reviewId) {
    return { ok: false, error: "Missing reviewId" };
  }

  if (intent === "status") {
    const nextStatus = String(formData.get("status") || "published");
    await prisma.review.updateMany({
      where: { id: reviewId, shop },
      data: { status: nextStatus },
    });
    return { ok: true, intent };
  }

  if (intent === "delete") {
    await prisma.review.deleteMany({
      where: { id: reviewId, shop },
    });
    return { ok: true, intent };
  }

  return { ok: false, error: "Unknown intent" };
};

export default function ReviewsDashboard() {
  const {
    shop,
    reviews,
    storeProducts,
    defaultProductId,
    defaultProductTitle,
    stats,
  } = useLoaderData();
  const fetcher = useFetcher();
  const [statusFilter, setStatusFilter] = useState("all");
  const [ratingFilter, setRatingFilter] = useState("all");
  const [seedProductId, setSeedProductId] = useState(
    storeProducts?.[0]?.id || defaultProductId,
  );

  const isBusy = fetcher.state !== "idle";

  const visibleReviews = reviews.filter((r) => {
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (ratingFilter !== "all" && r.rating !== Number(ratingFilter)) return false;
    return true;
  });

  const handleSeed = () => {
    const selected = storeProducts?.find((p) => p.id === seedProductId);
    fetcher.submit(
      {
        intent: "seed",
        productId: seedProductId,
        productTitle: selected?.title || defaultProductTitle,
      },
      { method: "post" },
    );
  };

  const handleSeedAll = () => {
    fetcher.submit(
      {
        intent: "seed-all",
        products: JSON.stringify(storeProducts || []),
      },
      { method: "post" },
    );
  };

  const handleStatusChange = (reviewId, status) => {
    fetcher.submit({ intent: "status", reviewId, status }, { method: "post" });
  };

  const handleDelete = (reviewId) => {
    fetcher.submit({ intent: "delete", reviewId }, { method: "post" });
  };

  return (
    <s-page heading="Trustpilot Reviews & Media">
      <s-button
        slot="primary-action"
        variant="primary"
        onClick={handleSeed}
        disabled={isBusy}
      >
        {isBusy ? "Working..." : "Seed Sample Reviews"}
      </s-button>
      <s-button
        slot="secondary-actions"
        onClick={handleSeedAll}
        disabled={isBusy}
      >
        Seed All Store Products
      </s-button>
      <s-link slot="secondary-actions" href="/app/preview">
        Preview Storefront Widget
      </s-link>

      <s-section>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "12px",
          }}
        >
          <div style={cardStyle}>
            <div style={cardLabelStyle}>Overall Rating</div>
            <div style={cardValueStyle}>{stats.avgRating} ★</div>
            <div style={cardSubStyle}>{stats.publishedCount} published</div>
          </div>
          <div style={cardStyle}>
            <div style={cardLabelStyle}>Total Reviews</div>
            <div style={cardValueStyle}>{stats.totalReviews}</div>
            <div style={cardSubStyle}>Shop: {shop}</div>
          </div>
          <div style={cardStyle}>
            <div style={cardLabelStyle}>Recommend Rate</div>
            <div style={cardValueStyle}>{stats.recommendPct}%</div>
            <div style={cardSubStyle}>Verified & customer feedback</div>
          </div>
          <div style={cardStyle}>
            <div style={cardLabelStyle}>Photos & Videos</div>
            <div style={cardValueStyle}>{stats.mediaCount}</div>
            <div style={cardSubStyle}>Uploaded customer media</div>
          </div>
        </div>
      </s-section>

      <s-section heading="Manage Product Reviews">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "12px",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "16px",
          }}
        >
          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            <label style={selectLabelStyle}>
              Seed Product:
              <select
                value={seedProductId}
                onChange={(e) => setSeedProductId(e.target.value)}
                style={selectStyle}
              >
                {storeProducts?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
                <option value={defaultProductId}>
                  {defaultProductTitle} (Preview)
                </option>
              </select>
            </label>
            <label style={selectLabelStyle}>
              Status:
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                style={selectStyle}
              >
                <option value="all">All</option>
                <option value="published">Published</option>
                <option value="pending">Pending</option>
                <option value="hidden">Hidden</option>
              </select>
            </label>
            <label style={selectLabelStyle}>
              Rating:
              <select
                value={ratingFilter}
                onChange={(e) => setRatingFilter(e.target.value)}
                style={selectStyle}
              >
                <option value="all">All Stars</option>
                <option value="5">5 Stars</option>
                <option value="4">4 Stars</option>
                <option value="3">3 Stars</option>
                <option value="2">2 Stars</option>
                <option value="1">1 Star</option>
              </select>
            </label>
          </div>
          <div style={{ fontSize: "13px", color: "#6b7280" }}>
            Showing {visibleReviews.length} of {reviews.length} reviews
          </div>
        </div>

        {visibleReviews.length === 0 ? (
          <div
            style={{
              padding: "36px 20px",
              textAlign: "center",
              border: "1px dashed #d1d5db",
              borderRadius: "8px",
              color: "#4b5563",
            }}
          >
            <p style={{ margin: "0 0 12px", fontWeight: 500 }}>
              No reviews found yet.
            </p>
            <s-button variant="primary" onClick={handleSeed} disabled={isBusy}>
              Seed Sample Reviews
            </s-button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {visibleReviews.map((review) => (
              <div
                key={review.id}
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: "8px",
                  padding: "14px 16px",
                  background: "#ffffff",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "16px",
                  flexWrap: "wrap",
                }}
              >
                <div style={{ flex: "1 1 360px" }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      marginBottom: "6px",
                    }}
                  >
                    <strong style={{ fontSize: "14px" }}>
                      {review.authorName}
                    </strong>
                    <span style={{ color: "#2b7a8e", letterSpacing: "1px" }}>
                      {"★".repeat(review.rating)}
                      {"☆".repeat(5 - review.rating)}
                    </span>
                    <span
                      style={{
                        fontSize: "11px",
                        padding: "2px 8px",
                        borderRadius: "999px",
                        background:
                          review.status === "published"
                            ? "#dcfce7"
                            : review.status === "pending"
                              ? "#fef9c3"
                              : "#f3f4f6",
                        color:
                          review.status === "published"
                            ? "#166534"
                            : review.status === "pending"
                              ? "#854d0e"
                              : "#374151",
                        textTransform: "capitalize",
                      }}
                    >
                      {review.status}
                    </span>
                    {review.recommends && (
                      <span style={{ fontSize: "12px", color: "#6b7280" }}>
                        Recommends
                      </span>
                    )}
                  </div>
                  <p
                    style={{
                      margin: "0 0 8px",
                      fontSize: "13px",
                      color: "#1f2937",
                      lineHeight: 1.5,
                    }}
                  >
                    {review.body}
                  </p>
                  {review.media && review.media.length > 0 && (
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      {review.media.map((m) => (
                        <div
                          key={m.id}
                          style={{
                            width: "54px",
                            height: "54px",
                            borderRadius: "6px",
                            overflow: "hidden",
                            border: "1px solid #e5e7eb",
                            position: "relative",
                            background: "#f3f4f6",
                          }}
                        >
                          {m.type === "video" && !m.url.endsWith(".svg") ? (
                            <video
                              src={m.url}
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                              }}
                              muted
                            />
                          ) : (
                            <img
                              src={m.url}
                              alt={m.fileName || "Customer media"}
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                              }}
                            />
                          )}
                          {m.type === "video" && (
                            <span
                              style={{
                                position: "absolute",
                                inset: 0,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                background: "rgba(0,0,0,0.35)",
                                color: "#fff",
                                fontSize: "14px",
                              }}
                            >
                              ▶
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div
                  style={{
                    display: "flex",
                    gap: "8px",
                    alignItems: "flex-start",
                  }}
                >
                  {review.status !== "published" && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(review.id, "published")}
                      style={actionBtnStyle}
                    >
                      Publish
                    </button>
                  )}
                  {review.status !== "hidden" && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(review.id, "hidden")}
                      style={actionBtnStyle}
                    >
                      Hide
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDelete(review.id)}
                    style={{
                      ...actionBtnStyle,
                      color: "#b91c1c",
                      borderColor: "#fecaca",
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </s-section>
    </s-page>
  );
}

const cardStyle = {
  border: "1px solid #e5e7eb",
  borderRadius: "10px",
  padding: "14px 16px",
  background: "#ffffff",
};

const cardLabelStyle = {
  fontSize: "12px",
  color: "#6b7280",
  marginBottom: "4px",
};

const cardValueStyle = {
  fontSize: "24px",
  fontWeight: 700,
  color: "#111827",
};

const cardSubStyle = {
  fontSize: "12px",
  color: "#6b7280",
  marginTop: "2px",
};

const selectLabelStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  fontSize: "13px",
  color: "#374151",
};

const selectStyle = {
  padding: "6px 10px",
  borderRadius: "6px",
  border: "1px solid #d1d5db",
  background: "#ffffff",
  fontSize: "13px",
};

const actionBtnStyle = {
  padding: "6px 12px",
  borderRadius: "6px",
  border: "1px solid #d1d5db",
  background: "#ffffff",
  fontSize: "12px",
  cursor: "pointer",
};

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
