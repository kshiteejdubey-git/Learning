import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import ReviewsWidget from "../components/ReviewsWidget";
import {
  DEFAULT_PRODUCT_ID,
  DEFAULT_PRODUCT_TITLE,
  listProductReviews,
  seedSampleReviews,
} from "../lib/reviews.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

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

export default function AdminWidgetPreview() {
  const { shop, productId, productTitle, initialData } = useLoaderData();

  return (
    <s-page heading="Storefront Widget Preview">
      <s-link slot="secondary-actions" href="/app">
        Back to Dashboard
      </s-link>
      <s-section>
        <div
          style={{
            background: "#ffffff",
            padding: "20px",
            borderRadius: "8px",
            border: "1px solid #e5e7eb",
          }}
        >
          <ReviewsWidget
            shop={shop}
            productId={productId}
            productTitle={productTitle}
            apiEndpoint="/api/reviews"
            initialData={initialData}
          />
        </div>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};

