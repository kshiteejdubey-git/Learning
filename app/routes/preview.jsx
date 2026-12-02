import { useLoaderData } from "react-router";
import ReviewsWidget from "../components/ReviewsWidget";
import {
  DEFAULT_PRODUCT_ID,
  DEFAULT_PRODUCT_TITLE,
  listProductReviews,
  seedSampleReviews,
} from "../lib/reviews.server";

export const loader = async () => {
  const shop = "demo-store.myshopify.com";
  await seedSampleReviews(shop, DEFAULT_PRODUCT_ID, DEFAULT_PRODUCT_TITLE);
  const initialData = await listProductReviews({
    shop,
    productId: DEFAULT_PRODUCT_ID,
    offset: 0,
    limit: 5,
  });

  return {
    shop,
    productId: DEFAULT_PRODUCT_ID,
    productTitle: DEFAULT_PRODUCT_TITLE,
    initialData,
  };
};

export default function StandalonePreview() {
  const { shop, productId, productTitle, initialData } = useLoaderData();

  return (
    <main style={{ padding: "32px 16px", background: "#ffffff", minHeight: "100vh" }}>
      <ReviewsWidget
        shop={shop}
        productId={productId}
        productTitle={productTitle}
        apiEndpoint="/api/reviews"
        initialData={initialData}
      />
    </main>
  );
}

